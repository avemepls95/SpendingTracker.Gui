import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  BalanceAnalyticsLine,
  BalanceAnalyticsLinePoint,
  BalanceAnalyticsRunway,
} from '../../domain/models/models';
import { formatAmount, formatSignedAmount } from '../../shared/util/money.util';
import { formatDayMonthLabel, formatShortMonthYear } from '../../shared/util/date.util';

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
   * запас. Ряд из одних нулей кладёт ноль на нижний край.
   */
  private readonly scale = computed(() => {
    const points = this.points();
    const forecast = this.forecast();
    const amounts = points.map((point) => point.amount);
    const min = Math.min(0, forecast?.amount ?? 0, ...amounts);
    const highest = Math.max(0, ...amounts);
    const max = highest > min ? highest : min + 1;
    const totalDays = Math.max(points.length - 1 + (forecast?.days ?? 0), 1);

    return { min, span: max - min, max, totalDays };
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

  protected readonly zeroTop = computed(() => (this.y(0) / VIEW_HEIGHT) * 100);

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

  protected readonly startLabel = computed(() => {
    const first = this.points()[0];

    return first ? formatShortMonthYear(first.date) : '';
  });

  /** Правый край - конец прогноза, а без прогноза сегодняшний день. */
  protected readonly endLabel = computed(() => {
    const runway = this.runway();
    const forecast = this.forecast();
    if (!forecast || !runway) {
      return 'сегодня';
    }

    const last = this.points()[this.points().length - 1];
    const end = forecast.reachesZero
      ? new Date(runway.year, runway.month - 1, 1)
      : new Date(last.date.getTime() + forecast.days * DAY_MS);

    return formatShortMonthYear(end);
  });

  protected readonly hasEstimate = computed(() => this.estimatePath() !== null);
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
    const last = this.points().at(-1);
    const amount = last ? formatAmount(Math.round(last.amount)) : '0';

    return `Деньги по дням с ${this.startLabel()} по сегодня, сейчас ${amount} ${this.currencyCode()}`;
  });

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
