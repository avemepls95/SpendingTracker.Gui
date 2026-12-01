import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

import {
  BalanceAnalyticsLine,
  BalanceAnalyticsLinePoint,
  BalanceAnalyticsRunway,
} from '../../domain/models/models';
import { formatAmount, formatSignedAmount } from '../../shared/util/money.util';
import {
  MONTHS_SHORT,
  addDays,
  formatDayMonthLabel,
  formatShortMonthYear,
} from '../../shared/util/date.util';

/** Точка поверх диаграммы в процентах ширины и высоты. */
interface Marker {
  readonly key: string;
  readonly left: number;
  readonly top: number;
}

interface Forecast {
  readonly days: number;
  readonly amount: number;
  readonly reachesZero: boolean;
}

interface AmountTick {
  readonly key: string;
  readonly label: string;

  /** Положение в процентах высоты, считая сверху. */
  readonly top: number;
  readonly isZero: boolean;
}

interface MonthTick {
  readonly key: string;
  readonly label: string;

  /** Положение в процентах ширины. */
  readonly left: number;
}

interface Tooltip {
  readonly left: number;
  readonly top: number;
  readonly title: string;
  readonly amount: string;
  readonly align: 'start' | 'center' | 'end';

  /** Подсказка стоит внизу диаграммы, потому что точка в её верхней части. */
  readonly isBelow: boolean;
}

const DAYS_PER_MONTH = 365.25 / 12;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Координаты SVG. Линия тянется под карточку, толщину держит vector-effect. */
const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 100;

/** Высота диаграммы. Отдаётся стилям через --line-height. */
const LINE_HEIGHT_PX = 168;

/**
 * Прогноз рисуется не дальше длины истории, чтобы прошлое занимало хотя бы половину
 * ширины. Короткой истории прогноз всё равно получает месяц.
 */
const MIN_FORECAST_DAYS = 30;

/** Шкала сумм делится примерно на столько частей. */
const Y_DIVISIONS = 4;

/** Подписей месяцев не больше, чем помещается под узкой карточкой. */
const MAX_MONTH_LABELS = 5;

const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120];

/** Половина ширины подсказки. Ближе к краю диаграммы подсказку прижимают к этому краю. */
const TOOLTIP_HALF_WIDTH_PX = 80;

/** Доля высоты в процентах, которую сверху занимает подсказка. */
const TOOLTIP_COVER_SHARE = 40;

const compactFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

/** Деньги по дням от фиксаций, с пунктиром прогноза до нуля. */
@Component({
  selector: 'app-balance-line',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './balance-line.component.html',
  styleUrl: './balance-line.component.scss',
  host: {
    '[style.--line-height.px]': 'lineHeight',
  },
})
export class BalanceLineComponent {
  readonly line = input.required<BalanceAnalyticsLine>();
  readonly runway = input<BalanceAnalyticsRunway | null>(null);
  readonly monthlyChange = input<number | null>(null);
  readonly currencyCode = input<string>('');

  protected readonly lineHeight = LINE_HEIGHT_PX;
  protected readonly viewBox = `0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`;

  /** День под курсором или пальцем, считая от первой точки. */
  private readonly hoveredDay = signal<number | null>(null);

  /** Ширина диаграммы в пикселях на момент наведения. */
  private readonly plotWidth = signal(0);

  private readonly points = computed(() => this.line().points);

  private readonly forecast = computed<Forecast | null>(() => {
    const runway = this.runway();
    const change = this.monthlyChange();
    const points = this.points();
    if (!runway || change === null || change >= 0 || points.length === 0) {
      return null;
    }

    const limit = Math.max(points.length - 1, MIN_FORECAST_DAYS);
    const runOutDays = runway.months * DAYS_PER_MONTH;
    if (runOutDays <= limit) {
      return { days: runOutDays, amount: 0, reachesZero: true };
    }

    const current = points[points.length - 1].amount;

    return { days: limit, amount: current + (change * limit) / DAYS_PER_MONTH, reachesZero: false };
  });

  /**
   * Шкала по дням и суммам. Ноль входит в неё всегда, расстояние до него показывает
   * запас. Края шкалы совпадают с делениями оси сумм.
   */
  private readonly scale = computed(() => {
    const points = this.points();
    const forecast = this.forecast();
    const amounts = points.map((point) => point.amount);
    const lowest = Math.min(0, forecast?.amount ?? 0, ...amounts);
    const highest = Math.max(0, ...amounts);
    // Размах не меньше числа делений держит шаг целым и на линии из одних нулей.
    const step = niceStep(Math.max(highest - lowest, Y_DIVISIONS) / Y_DIVISIONS);
    const min = Math.floor(lowest / step) * step;
    const max = Math.max(Math.ceil(highest / step) * step, min + step);
    const totalDays = Math.max(points.length - 1 + (forecast?.days ?? 0), 1);

    return { min, max, step, span: max - min, totalDays };
  });

  private x(dayIndex: number): number {
    return (dayIndex / this.scale().totalDays) * VIEW_WIDTH;
  }

  private y(amount: number): number {
    const { max, span } = this.scale();

    return ((max - amount) / span) * VIEW_HEIGHT;
  }

  /** Индекс первой точки, посчитанной вперёд от фиксации. */
  private readonly firstRecordedIndex = computed(() => {
    const first = this.line().firstSnapshotDate.getTime();
    const index = this.points().findIndex((point) => point.date.getTime() >= first);

    return index === -1 ? this.points().length : index;
  });

  protected readonly estimatePath = computed(() => {
    const split = this.firstRecordedIndex();

    return split > 0 ? this.path(this.points().slice(0, split + 1), 0) : null;
  });

  protected readonly recordedPath = computed(() => {
    const split = this.firstRecordedIndex();
    const points = this.points().slice(split);

    return points.length > 0 ? this.path(points, split) : null;
  });

  protected readonly forecastPath = computed(() => {
    const forecast = this.forecast();
    const points = this.points();
    if (!forecast) {
      return null;
    }

    const lastIndex = points.length - 1;
    const from = `${this.x(lastIndex).toFixed(2)} ${this.y(points[lastIndex].amount).toFixed(2)}`;
    const to = `${this.x(lastIndex + forecast.days).toFixed(2)} ${this.y(forecast.amount).toFixed(2)}`;

    return `M ${from} L ${to}`;
  });

  protected readonly amountTicks = computed<readonly AmountTick[]>(() => {
    const { min, max, step } = this.scale();
    const ticks: AmountTick[] = [];
    for (let value = min; value <= max + step / 2; value += step) {
      ticks.push({
        key: String(value),
        label: formatCompactAmount(value),
        top: (this.y(value) / VIEW_HEIGHT) * 100,
        isZero: Math.abs(value) < step / 2,
      });
    }

    return ticks;
  });

  /** Начала месяцев с шагом, при котором подписи не наезжают друг на друга. */
  protected readonly monthTicks = computed<readonly MonthTick[]>(() => {
    const points = this.points();
    const first = points[0];
    if (!first) {
      return [];
    }

    const end = addDays(first.date, Math.floor(points.length - 1 + (this.forecast()?.days ?? 0)));
    const starts: Date[] = [];
    for (
      let month = new Date(first.date.getFullYear(), first.date.getMonth() + (first.date.getDate() === 1 ? 0 : 1), 1);
      month <= end;
      month = new Date(month.getFullYear(), month.getMonth() + 1, 1)
    ) {
      starts.push(month);
    }

    const step =
      MONTH_STEPS.find((item) => Math.ceil(starts.length / item) <= MAX_MONTH_LABELS) ??
      MONTH_STEPS[MONTH_STEPS.length - 1];

    return starts
      .filter((month) => (month.getFullYear() * 12 + month.getMonth()) % step === 0)
      .map((month) => ({
        key: `${month.getFullYear()}-${month.getMonth()}`,
        label: step >= 12 || month.getMonth() === 0 ? String(month.getFullYear()) : MONTHS_SHORT[month.getMonth()],
        left: (this.x(daysBetween(first.date, month)) / VIEW_WIDTH) * 100,
      }));
  });

  protected readonly snapshotMarkers = computed<readonly Marker[]>(() => {
    const points = this.points();
    if (points.length === 0) {
      return [];
    }

    return this.line().snapshots.flatMap((snapshot, index) => {
      const dayIndex = daysBetween(points[0].date, snapshot.date);
      const point = points[dayIndex];

      return point ? [this.marker(`snapshot-${index}`, dayIndex, point.amount)] : [];
    });
  });

  protected readonly todayMarker = computed(() => {
    const points = this.points();
    const lastIndex = points.length - 1;

    return lastIndex >= 0 ? this.marker('today', lastIndex, points[lastIndex].amount) : null;
  });

  protected readonly zeroMarker = computed(() => {
    const forecast = this.forecast();

    return forecast?.reachesZero
      ? this.marker('zero', this.points().length - 1 + forecast.days, 0)
      : null;
  });

  protected readonly tooltip = computed<Tooltip | null>(() => {
    const day = this.hoveredDay();
    const points = this.points();
    if (day === null || points.length === 0) {
      return null;
    }

    const lastIndex = points.length - 1;
    const forecast = this.forecast();
    const isForecast = day > lastIndex && forecast !== null;
    const index = isForecast ? Math.min(day, lastIndex + forecast.days) : Math.min(day, lastIndex);
    const amount = isForecast
      ? Math.max(points[lastIndex].amount + ((this.monthlyChange() ?? 0) * (index - lastIndex)) / DAYS_PER_MONTH, forecast.amount)
      : points[index].amount;
    const date = addDays(points[0].date, Math.round(index));
    const left = (this.x(index) / VIEW_WIDTH) * 100;
    const top = (this.y(amount) / VIEW_HEIGHT) * 100;
    const leftPx = (left / 100) * this.plotWidth();
    const rightPx = this.plotWidth() - leftPx;

    return {
      left,
      top,
      title: `${isForecast ? 'Прогноз на' : 'На конец'} ${formatDayMonthLabel(date)}`,
      amount: `${formatAmount(Math.round(amount) || 0)} ${this.currencyCode()}`,
      align: leftPx < TOOLTIP_HALF_WIDTH_PX ? 'start' : rightPx < TOOLTIP_HALF_WIDTH_PX ? 'end' : 'center',
      isBelow: top < TOOLTIP_COVER_SHARE,
    };
  });

  protected readonly hasEstimate = computed(() => this.estimatePath() !== null);
  protected readonly hasRecorded = computed(() => this.points().length - this.firstRecordedIndex() > 1);
  protected readonly hasForecast = computed(() => this.forecast() !== null);

  /** Итог последней фиксации в линии: сколько не попало в записи к её дню. */
  protected readonly lastSnapshotText = computed(() => {
    const snapshot = this.line()
      .snapshots.filter((item) => item.unrecordedAmount !== null)
      .at(-1);
    if (!snapshot || snapshot.unrecordedAmount === null) {
      return null;
    }

    const amount = Math.round(snapshot.unrecordedAmount) || 0;
    const day = formatDayMonthLabel(snapshot.date);

    return amount === 0
      ? `Фиксация ${day}: всё записано`
      : `Фиксация ${day}: не записано ${formatSignedAmount(amount)} ${this.currencyCode()}`;
  });

  protected readonly ariaLabel = computed(() => {
    const points = this.points();
    const last = points.at(-1);
    const start = points[0] ? formatShortMonthYear(points[0].date) : '';
    const amount = last ? formatAmount(Math.round(last.amount)) : '0';

    return `Деньги по дням с ${start} по сегодня, сейчас ${amount} ${this.currencyCode()}`;
  });

  protected track(event: PointerEvent, plot: HTMLElement): void {
    const rect = plot.getBoundingClientRect();
    if (rect.width === 0) {
      return;
    }

    const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
    this.plotWidth.set(rect.width);
    this.hoveredDay.set(Math.round(ratio * this.scale().totalDays));
  }

  /** Касание оставляет подсказку на месте, мышь убирает её при уходе с диаграммы. */
  protected leave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') {
      this.hoveredDay.set(null);
    }
  }

  /** Браузер забирает касание себе, когда палец начал прокрутку страницы. */
  protected cancel(): void {
    this.hoveredDay.set(null);
  }

  private path(points: readonly BalanceAnalyticsLinePoint[], firstIndex: number): string {
    return points
      .map((point, offset) => {
        const command = offset === 0 ? 'M' : 'L';

        return `${command} ${this.x(firstIndex + offset).toFixed(2)} ${this.y(point.amount).toFixed(2)}`;
      })
      .join(' ');
  }

  private marker(key: string, dayIndex: number, amount: number): Marker {
    return {
      key,
      left: (this.x(dayIndex) / VIEW_WIDTH) * 100,
      top: (this.y(amount) / VIEW_HEIGHT) * 100,
    };
  }
}

/** Дни между локальными полуночами; округление снимает час перевода часов. */
function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

/** Шаг шкалы: 1, 2, 2,5 или 5, умноженные на степень десяти. */
function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;

  return nice * power;
}

/** Подпись оси сумм: «1,5 млн», «800 тыс». */
function formatCompactAmount(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${compactFormatter.format(value / 1_000_000)} млн`;
  }

  if (abs >= 1_000) {
    return `${compactFormatter.format(value / 1_000)} тыс`;
  }

  return compactFormatter.format(value);
}
