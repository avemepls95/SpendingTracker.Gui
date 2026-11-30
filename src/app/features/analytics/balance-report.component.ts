import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';

import { RouterLink } from '@angular/router';

import { SheetService } from '../../core/ui/sheet.service';
import { SpendingApiService } from '../../domain/api/spending-api.service';
import { BalanceAnalytics, BalanceAnalyticsRunway } from '../../domain/models/models';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { MONTHS_GENITIVE, MONTHS_SHORT } from '../../shared/util/date.util';
import { formatAmount, formatSignedAmount } from '../../shared/util/money.util';
import { plural } from '../../shared/util/plural.util';
import { BalanceLineComponent } from './balance-line.component';
import { BalanceMonthData, BalanceMonthSheet } from './balance-month.sheet';
import { MonthlyRange } from './monthly-report.component';

type Status = 'loading' | 'ready' | 'error';

/** Столбец диаграммы. */
interface NetColumn {
  readonly key: string;
  readonly label: string;

  /** Полное название месяца с годом - для шторки и для скринридера. */
  readonly fullLabel: string;

  /** Подпись года под первым месяцем года. */
  readonly yearLabel: string | null;

  readonly incomeAmount: number;
  readonly spendingAmount: number;
  readonly netAmount: number;

  /** Положение столбца в процентах высоты диаграммы, считая сверху. */
  readonly top: number;
  readonly height: number;
}

/** Заведомо ранняя граница «всего времени», сервер подрезает её по первой операции. */
const EARLIEST_MONTH = new Date(2000, 0, 1);

/** Высота диаграммы. Отдаётся стилям через --chart-height. */
const CHART_HEIGHT_PX = 168;

/** Высота подписи среднего. Отдаётся стилям через --average-label-height. */
const AVERAGE_LABEL_HEIGHT_PX = 16;

const MONTH_FULL_LABELS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

/** В плюс или в минус уходит месяц и на сколько хватит денег на счетах. */
@Component({
  selector: 'app-balance-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BalanceLineComponent, EmptyStateComponent, MoneyPipe, RouterLink],
  templateUrl: './balance-report.component.html',
  styleUrl: './balance-report.component.scss',
  host: {
    '[style.--chart-height.px]': 'chartHeight',
    '[style.--average-label-height.px]': 'averageLabelHeight',
  },
})
export class BalanceReportComponent {
  private readonly api = inject(SpendingApiService);
  private readonly sheets = inject(SheetService);

  readonly currencyId = input.required<string>();
  readonly currencyCode = input<string>('');

  protected readonly status = signal<Status>('loading');
  protected readonly range = signal<MonthlyRange>('year');
  protected readonly analytics = signal<BalanceAnalytics | null>(null);

  /** Отсекает ответ на устаревший запрос при быстрой смене периода. */
  private generation = 0;

  protected readonly chartHeight = CHART_HEIGHT_PX;
  protected readonly averageLabelHeight = AVERAGE_LABEL_HEIGHT_PX;

  protected readonly ranges: readonly { id: MonthlyRange; label: string }[] = [
    { id: 'year', label: '12 месяцев' },
    { id: 'twoYears', label: '24 месяца' },
    { id: 'all', label: 'Всё время' },
  ];

  /** Шкала диаграммы: самый большой плюс и самый большой минус ряда. */
  private readonly scale = computed(() => {
    const months = this.analytics()?.months ?? [];
    const plus = months.reduce((max, item) => Math.max(max, item.netAmount), 0);
    const minus = months.reduce((max, item) => Math.max(max, -item.netAmount), 0);

    return { plus, total: plus + minus };
  });

  /** Нулевая линия в процентах высоты, считая сверху. Ряд без плюсов прижимает её к верху. */
  protected readonly zeroTop = computed(() => {
    const { plus, total } = this.scale();

    return total > 0 ? (plus / total) * 100 : 100;
  });

  protected readonly columns = computed<readonly NetColumn[]>(() => {
    const data = this.analytics();
    if (!data) {
      return [];
    }

    const { total } = this.scale();
    const zeroTop = this.zeroTop();

    return data.months.map((item, index) => {
      const previous = data.months[index - 1];
      const height = total > 0 ? (Math.abs(item.netAmount) / total) * 100 : 0;

      return {
        key: `${item.year}-${item.month}`,
        label: MONTHS_SHORT[item.month - 1] ?? String(item.month),
        fullLabel: `${MONTH_FULL_LABELS[item.month - 1] ?? item.month} ${item.year}`,
        yearLabel: !previous || previous.year !== item.year ? String(item.year) : null,
        incomeAmount: item.incomeAmount,
        spendingAmount: item.spendingAmount,
        netAmount: item.netAmount,
        top: item.netAmount > 0 ? zeroTop - height : zeroTop,
        height,
      };
    });
  });

  /** Линия среднего в процентах высоты, считая сверху. */
  protected readonly averageTop = computed(() => {
    const { total } = this.scale();
    const average = this.analytics()?.averageNet ?? 0;

    return total > 0 ? this.zeroTop() - (average / total) * 100 : this.zeroTop();
  });

  /** Подпись уходит под линию, когда над ней до верха диаграммы она не помещается. */
  protected readonly isAverageLabelBelow = computed(
    () => (CHART_HEIGHT_PX * this.averageTop()) / 100 < AVERAGE_LABEL_HEIGHT_PX,
  );

  /** Средние по месяцам округляются до рубля. */
  protected readonly averageNet = computed(() => roundWhole(this.analytics()?.averageNet ?? 0));

  protected readonly averageIncome = computed(() =>
    roundWhole(this.analytics()?.averageIncome ?? 0),
  );

  protected readonly averageSpending = computed(() =>
    roundWhole(this.analytics()?.averageSpending ?? 0),
  );

  protected readonly averageNetText = computed(() => formatSignedAmount(this.averageNet()));

  protected readonly currentBalance = computed(() => {
    const balance = this.analytics()?.currentBalance;

    return balance === null || balance === undefined ? null : roundWhole(balance);
  });

  /** Темп по линии. При минусе это прогноз запаса, при плюсе прирост за месяц. */
  protected readonly paceText = computed(() => {
    const data = this.analytics();
    const change = roundWhole(data?.monthlyChange ?? 0);
    if (!data || change === 0) {
      return null;
    }

    const amount = `${formatAmount(Math.abs(change))} ${this.currencyCode()}`;
    if (data.runway) {
      return describeRunway(data.runway, amount);
    }

    return change > 0
      ? `Деньги прибавляются примерно на ${amount} в месяц`
      : `Деньги убывают примерно на ${amount} в месяц`;
  });

  protected readonly hasColumns = computed(() => this.columns().length > 0);

  protected readonly isEmpty = computed(
    () => this.status() === 'ready' && !this.hasColumns() && !this.analytics()?.line,
  );

  constructor() {
    effect(() => {
      this.load(this.currencyId(), this.range());
    });
  }

  protected selectRange(range: MonthlyRange): void {
    this.range.set(range);
  }

  protected columnLabel(column: NetColumn): string {
    return `${column.fullLabel}: ${formatSignedAmount(column.netAmount)} ${this.currencyCode()}`;
  }

  protected openMonth(column: NetColumn): void {
    this.sheets.openSheet<void, BalanceMonthData>(
      BalanceMonthSheet,
      {
        title: column.fullLabel,
        incomeAmount: column.incomeAmount,
        spendingAmount: column.spendingAmount,
        netAmount: column.netAmount,
        currencyCode: this.currencyCode(),
      },
      { ariaLabel: `Баланс за ${column.fullLabel}` },
    );
  }

  protected retry(): void {
    this.load(this.currencyId(), this.range());
  }

  private load(currencyId: string, range: MonthlyRange): void {
    this.status.set('loading');

    const generation = ++this.generation;
    const isStale = (): boolean => generation !== this.generation;
    const { from, to } = monthRange(range);

    this.api.getBalanceAnalytics(from, to, currencyId).subscribe({
      next: (analytics) => {
        if (isStale()) {
          return;
        }

        this.analytics.set(analytics);
        this.status.set('ready');
      },
      error: () => {
        if (!isStale()) {
          this.status.set('error');
        }
      },
    });
  }
}

/**
 * Границы ряда.
 *
 * Верхняя граница - текущий месяц, его отбрасывает сервер.
 */
function monthRange(range: MonthlyRange): { from: Date; to: Date } {
  const today = new Date();
  const to = new Date(today.getFullYear(), today.getMonth(), 1);

  switch (range) {
    case 'year':
      return { from: new Date(today.getFullYear(), today.getMonth() - 12, 1), to };

    case 'twoYears':
      return { from: new Date(today.getFullYear(), today.getMonth() - 24, 1), to };

    case 'all':
      return { from: EARLIEST_MONTH, to };
  }
}

/** Округляет до целого и превращает -0 от Math.round(-0.3) в обычный ноль. */
function roundWhole(amount: number): number {
  return Math.round(amount) || 0;
}

/** @param amount Темп за месяц без знака, с валютой. */
function describeRunway(runway: BalanceAnalyticsRunway, amount: string): string {
  const pace = `Если и дальше уходить в минус на ${amount} в месяц, денег хватит`;
  if (runway.months < 1) {
    return `${pace} меньше чем на месяц`;
  }

  const months = Math.floor(runway.months);
  const until = `${MONTHS_GENITIVE[runway.month - 1] ?? runway.month} ${runway.year}`;

  return `${pace} примерно на ${months} ${plural(months, ['месяц', 'месяца', 'месяцев'])}, до ${until}`;
}
