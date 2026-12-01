import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';

import { SheetService } from '../../core/ui/sheet.service';
import { ToastService } from '../../core/ui/toast.service';
import { SpendingApiService } from '../../domain/api/spending-api.service';
import {
  MonthlyAnalytics,
  MonthlyAnalyticsExtremum,
  MonthlyAnalyticsSummary,
  Tag,
} from '../../domain/models/models';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import {
  TagPickerData,
  TagPickerResult,
  TagPickerSheet,
} from '../../shared/ui/tag-picker.sheet';
import { MonthDetailsData, MonthDetailsSheet } from './month-details.sheet';

type Status = 'loading' | 'ready' | 'error';

/** Глубина ряда. */
export type MonthlyRange = 'year' | 'twoYears' | 'all';

/** Столбец диаграммы. */
export interface MonthColumn {
  readonly key: string;
  readonly year: number;
  readonly month: number;

  /** Короткая подпись под столбцом. */
  readonly label: string;

  /** Полное название месяца с годом - для шторки и для скринридера. */
  readonly fullLabel: string;

  /** Подпись года под первым месяцем года: иначе ось повторяет год в каждом столбце. */
  readonly yearLabel: string | null;

  readonly totalAmount: number;
  readonly regularAmount: number;
  readonly oneTimeAmount: number;

  /** Доли высоты столбца, в процентах от самого дорогого месяца ряда. */
  readonly regularHeight: number;
  readonly oneTimeHeight: number;
}

/** Ячейка таблицы агрегатов. */
export interface SummaryCell {
  readonly amount: number;

  /**
   * Месяц, которому принадлежит сумма. null у средних и медианы - они не
   * принадлежат месяцу, - и у крайних, когда ряд ровный: там минимум и
   * максимум указали бы на один и тот же месяц, и подпись только сбивала бы.
   */
  readonly month: string | null;
}

/** Строка таблицы агрегатов. */
export interface SummaryRow {
  readonly label: string;
  readonly total: SummaryCell;
  readonly regular: SummaryCell;
  readonly oneTime: SummaryCell;
}

/** Строка разбивки регулярного. */
export interface BreakdownRow {
  readonly key: string;
  readonly title: string;

  /** Название подставлено, потому что категории нет или она удалена. */
  readonly isUntitled: boolean;

  /** Среднее в месяц и сумма за последний месяц ряда, в целых. */
  readonly averageAmount: number;
  readonly lastMonthAmount: number;

  /** Длина полосы, в процентах от самого крупного среднего. */
  readonly width: number;
}

type TagFilterItem = Pick<Tag, 'id' | 'title'>;

/** Заведомо ранняя граница для «всего времени»: сервер подрежет её по первой трате. */
const EARLIEST_MONTH = new Date(2000, 0, 1);

/** Высота диаграммы. Отдаётся стилям через --chart-height. */
const CHART_HEIGHT_PX = 168;

/** Высота подписи медианы. Отдаётся стилям через --median-label-height. */
const MEDIAN_LABEL_HEIGHT_PX = 16;

const MONTH_LABELS = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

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

/**
 * Сколько уходит в месяц.
 *
 * Отдельно от страницы, потому что у разреза свой период - месяцами, а не
 * днями, - свой запрос и своя разметка; ветка внутри страницы сделала бы её
 * третьим экраном в одном файле.
 */
@Component({
  selector: 'app-monthly-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyStateComponent, IconComponent, MoneyPipe],
  templateUrl: './monthly-report.component.html',
  styleUrl: './monthly-report.component.scss',
  host: {
    '[style.--chart-height.px]': 'chartHeight',
    '[style.--median-label-height.px]': 'medianLabelHeight',
  },
})
export class MonthlyReportComponent {
  private readonly api = inject(SpendingApiService);
  private readonly sheets = inject(SheetService);
  private readonly toast = inject(ToastService);

  readonly currencyId = input.required<string>();
  readonly currencyCode = input<string>('');

  /** Общий со страницей фильтр: трата обязана нести все эти теги. */
  readonly tagIds = input<readonly string[]>([]);

  protected readonly status = signal<Status>('loading');
  protected readonly range = signal<MonthlyRange>('year');
  protected readonly analytics = signal<MonthlyAnalytics | null>(null);

  /**
   * Теги с признаком регулярности. Достаточно любого из них. Набор хранит
   * сервер, отчёт считает по нему сам.
   */
  protected readonly regularTags = signal<readonly TagFilterItem[]>([]);

  /** Растёт после каждого сохранённого изменения набора и перезапускает отчёт. */
  private readonly regularTagsRevision = signal(0);

  /** Отсекает ответ на устаревший запрос при быстрой смене периода. */
  private generation = 0;

  protected readonly chartHeight = CHART_HEIGHT_PX;
  protected readonly medianLabelHeight = MEDIAN_LABEL_HEIGHT_PX;

  protected readonly ranges: readonly { id: MonthlyRange; label: string }[] = [
    { id: 'year', label: '12 месяцев' },
    { id: 'twoYears', label: '24 месяца' },
    { id: 'all', label: 'Всё время' },
  ];

  protected readonly months = computed<readonly MonthColumn[]>(() => {
    const data = this.analytics();
    if (!data) {
      return [];
    }

    const scale = data.months.reduce((max, item) => Math.max(max, item.totalAmount), 0);

    return data.months.map((item, index) => {
      const previous = data.months[index - 1];

      return {
        key: `${item.year}-${item.month}`,
        year: item.year,
        month: item.month,
        label: MONTH_LABELS[item.month - 1] ?? String(item.month),
        fullLabel: `${MONTH_FULL_LABELS[item.month - 1] ?? item.month} ${item.year}`,
        yearLabel: !previous || previous.year !== item.year ? String(item.year) : null,
        totalAmount: item.totalAmount,
        regularAmount: item.regularAmount,
        oneTimeAmount: item.oneTimeAmount,
        regularHeight: heightOf(item.regularAmount, scale),
        oneTimeHeight: heightOf(item.oneTimeAmount, scale),
      };
    });
  });

  /** Высота линии медианы, в процентах от самого дорогого месяца. */
  protected readonly medianHeight = computed(() => {
    const data = this.analytics();
    if (!data) {
      return 0;
    }

    const scale = data.months.reduce((max, item) => Math.max(max, item.totalAmount), 0);

    return heightOf(data.total.median, scale);
  });

  /** Медиана для подписи у линии - без копеек. */
  protected readonly medianLabelAmount = computed(() =>
    Math.round(this.analytics()?.total.median ?? 0),
  );

  /** Подпись уходит под линию, когда над линией до верха диаграммы она не помещается. */
  protected readonly isMedianLabelBelow = computed(
    () => (CHART_HEIGHT_PX * (100 - this.medianHeight())) / 100 < MEDIAN_LABEL_HEIGHT_PX,
  );

  protected readonly summaryRows = computed<readonly SummaryRow[]>(() => {
    const data = this.analytics();
    if (!data) {
      return [];
    }

    return [
      {
        label: 'Среднее',
        total: { amount: data.total.average, month: null },
        regular: { amount: data.regular.average, month: null },
        oneTime: { amount: data.oneTime.average, month: null },
      },
      {
        label: 'Медиана',
        total: { amount: data.total.median, month: null },
        regular: { amount: data.regular.median, month: null },
        oneTime: { amount: data.oneTime.median, month: null },
      },
      {
        label: 'Минимум',
        total: extremum(data.total, 'min'),
        regular: extremum(data.regular, 'min'),
        oneTime: extremum(data.oneTime, 'min'),
      },
      {
        label: 'Максимум',
        total: extremum(data.total, 'max'),
        regular: extremum(data.regular, 'max'),
        oneTime: extremum(data.oneTime, 'max'),
      },
    ];
  });

  /** Доля регулярного в расходах за весь ряд, в процентах. */
  protected readonly regularShare = computed(() => {
    const data = this.analytics();
    if (!data) {
      return 0;
    }

    const total = data.total.average;

    return total > 0 ? Math.round((data.regular.average / total) * 100) : 0;
  });

  protected readonly breakdownRows = computed<readonly BreakdownRow[]>(() => {
    const data = this.analytics();
    if (!data) {
      return [];
    }

    // Суммы показываются в целых, поэтому видны только строки, у которых среднее
    // округляется хотя бы до единицы.
    const visible = data.regularBreakdown.filter((item) => Math.round(item.averageAmount) >= 1);
    const scale = visible.reduce((max, item) => Math.max(max, item.averageAmount), 0);

    return visible.map((item) => ({
      key: item.categoryId ?? 'uncategorized',
      title:
        item.categoryTitle ?? (item.categoryId ? 'Удалённая категория' : 'Без категории'),
      isUntitled: item.categoryTitle === null,
      averageAmount: Math.round(item.averageAmount),
      lastMonthAmount: Math.round(item.lastMonthAmount),
      width: scale > 0 ? Math.max(2, Math.round((item.averageAmount / scale) * 100)) : 0,
    }));
  });

  /** Заголовок столбца с суммами за последний месяц ряда. */
  protected readonly lastMonthLabel = computed(() => {
    const months = this.analytics()?.months ?? [];
    const last = months[months.length - 1];

    return last ? (MONTH_FULL_LABELS[last.month - 1] ?? String(last.month)) : '';
  });

  protected readonly isEmpty = computed(
    () => this.status() === 'ready' && this.months().length === 0,
  );

  constructor() {
    effect(() => {
      const currencyId = this.currencyId();
      const range = this.range();
      const tagIds = this.tagIds();
      this.regularTagsRevision();

      this.load(currencyId, range, tagIds);
    });

    this.loadRegularTags();
  }

  protected selectRange(range: MonthlyRange): void {
    this.range.set(range);
  }

  protected openMonth(column: MonthColumn): void {
    const data = this.analytics();
    if (!data) {
      return;
    }

    this.sheets.openSheet<void, MonthDetailsData>(
      MonthDetailsSheet,
      {
        title: column.fullLabel,
        dateFrom: new Date(column.year, column.month - 1, 1),
        // Нулевой день следующего месяца - последний день текущего, включая
        // февраль високосного года.
        dateTo: new Date(column.year, column.month, 0),
        totalAmount: column.totalAmount,
        regularAmount: column.regularAmount,
        oneTimeAmount: column.oneTimeAmount,
        medianAmount: data.total.median,
        targetCurrencyId: this.currencyId(),
        currencyCode: this.currencyCode(),
        tagIds: this.tagIds(),
      },
      { ariaLabel: `Траты за ${column.fullLabel}` },
    );
  }

  protected addRegularTag(): void {
    this.sheets
      .openSheet<TagPickerResult, TagPickerData>(
        TagPickerSheet,
        { excludedIds: this.regularTags().map((tag) => tag.id), allowCreate: false },
        { ariaLabel: 'Тег регулярных трат' },
      )
      .closed.subscribe((result) => {
        // Новый тег здесь бесполезен: под ним ещё нет ни одной траты, а значит
        // и регулярным он ничего не сделает.
        if (result?.kind !== 'existing') {
          return;
        }

        this.setRegular(result.tag, true);
      });
  }

  protected removeRegularTag(tag: TagFilterItem): void {
    this.setRegular(tag, false);
  }

  protected retry(): void {
    this.load(this.currencyId(), this.range(), this.tagIds());
  }

  private loadRegularTags(): void {
    this.api.getTags().subscribe({
      next: (tags) => this.regularTags.set(tags.filter((tag) => tag.marksRegular)),
      error: () => this.toast.error('Не удалось загрузить теги регулярных трат'),
    });
  }

  /**
   * Чип меняется сразу, а отчёт перезагружается после ответа сервера. При
   * ошибке откатывается только этот тег, потому что за время запроса набор мог
   * поменяться ещё раз.
   */
  private setRegular(tag: TagFilterItem, isSet: boolean): void {
    const without = (items: readonly TagFilterItem[]): readonly TagFilterItem[] =>
      items.filter((item) => item.id !== tag.id);

    this.regularTags.update((current) => (isSet ? [...without(current), tag] : without(current)));

    this.api.setTagRegular(tag.id, isSet).subscribe({
      next: () => this.regularTagsRevision.update((value) => value + 1),
      error: () => {
        this.regularTags.update((current) => (isSet ? without(current) : [...without(current), tag]));
        this.toast.error('Не удалось сохранить изменения');
      },
    });
  }

  private load(currencyId: string, range: MonthlyRange, tagIds: readonly string[]): void {
    this.status.set('loading');

    const generation = ++this.generation;
    const isStale = (): boolean => generation !== this.generation;
    const { from, to } = monthRange(range);

    this.api
      .getMonthlyAnalytics(from, to, currencyId, tagIds)
      .subscribe({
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
 * Верхняя - текущий месяц, хотя в ряд он не войдёт: его выкидывает сервер, и
 * повторять это правило здесь значит завести второе место, где оно живёт.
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

function heightOf(amount: number, scale: number): number {
  return scale > 0 ? Math.max(0, (amount / scale) * 100) : 0;
}

/**
 * Крайний месяц разреза.
 *
 * Сумма остаётся всегда, а подпись месяца пропадает на ровном ряде: там
 * минимум и максимум приходятся на один и тот же месяц - сервер из равных
 * берёт самый ранний, - и две одинаковые подписи выглядели бы как ошибка.
 */
function extremum(summary: MonthlyAnalyticsSummary, kind: 'min' | 'max'): SummaryCell {
  const { min, max } = summary;
  const value = kind === 'min' ? min : max;
  if (!value) {
    return { amount: 0, month: null };
  }

  const isFlat = min !== null && max !== null && min.amount === max.amount;

  return { amount: value.amount, month: isFlat ? null : monthLabel(value) };
}

function monthLabel(value: MonthlyAnalyticsExtremum): string {
  return `${MONTH_LABELS[value.month - 1] ?? value.month} ${value.year}`;
}
