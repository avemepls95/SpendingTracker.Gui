import { dayKey, formatDayLabel, parseCalendarDate } from './date.util';

/** Запись списка, которую можно разложить по дням. */
export interface DatedAmount {
  /** Календарный день: dd.MM.yyyy. */
  readonly date: string;
  readonly currencyId: string;
  readonly amount: number;
}

export interface CurrencyTotal {
  readonly currencyId: string;
  readonly amount: number;
}

export interface DayGroup<T extends DatedAmount> {
  readonly key: string;
  readonly label: string;
  readonly totals: readonly CurrencyTotal[];
  readonly items: readonly T[];
}

/** Записи, сгруппированные по дням, в порядке прихода от сервера. */
export function groupByDay<T extends DatedAmount>(items: readonly T[]): readonly DayGroup<T>[] {
  const groups = new Map<string, { label: string; items: T[] }>();

  for (const item of items) {
    const date = parseCalendarDate(item.date);
    // Записи с неразобранной датой собираются отдельно, а не выпадают из списка.
    const key = date ? dayKey(date) : 'unknown';
    const label = date ? formatDayLabel(date) : 'Без даты';

    const group = groups.get(key);
    if (group) {
      group.items.push(item);
    } else {
      groups.set(key, { label, items: [item] });
    }
  }

  return Array.from(groups, ([key, group]) => ({
    key,
    label: group.label,
    totals: sumByCurrency(group.items),
    items: group.items,
  }));
}

/**
 * Итоги дня по каждой валюте отдельно.
 *
 * Складывать рубли с шекелями нельзя, а записи в разных валютах в одном дне -
 * обычное дело.
 */
function sumByCurrency(items: readonly DatedAmount[]): readonly CurrencyTotal[] {
  const totals = new Map<string, number>();

  for (const item of items) {
    totals.set(item.currencyId, (totals.get(item.currencyId) ?? 0) + item.amount);
  }

  return Array.from(totals, ([currencyId, amount]) => ({ currencyId, amount })).sort(
    (left, right) => right.amount - left.amount,
  );
}
