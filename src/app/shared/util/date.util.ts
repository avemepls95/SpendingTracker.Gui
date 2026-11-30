/**
 * Работа с календарными датами.
 *
 * Трата привязана к дню, а не к моменту времени, и сервер отдаёт её дату
 * календарной строкой dd.MM.yyyy уже в поясе владельца. Разбор идёт по
 * календарной части строки, без `new Date(...)`: тот трактует ISO-момент по
 * поясу браузера и в поясах западнее Гринвича сдвигает дату на предыдущие
 * сутки. Формат yyyy-MM-dd тоже поддержан - его отдаёт `<input type="date">`.
 */

import { parseTime } from './time.util';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;
const DOT_DATE = /^(\d{2})\.(\d{2})\.(\d{4})/;
const DOT_DATE_EXACT = /^(\d{2})\.(\d{2})\.(\d{4})$/;
// Дату от времени отделяет пробел или «T»: разделитель зависит от того, чем
// сервер сериализовал момент, а не от его смысла.
const DATE_TIME = /^(\S+)[ T](\S+)$/;

/** Разбирает дату сервера в локальную полночь соответствующего дня. */
export function parseCalendarDate(value: string | Date | null | undefined): Date | null {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : startOfDay(value);
  }

  const iso = ISO_DATE.exec(value);
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }

  const dotted = DOT_DATE.exec(value);
  if (dotted) {
    return new Date(Number(dotted[3]), Number(dotted[2]) - 1, Number(dotted[1]));
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : startOfDay(parsed);
}

/**
 * Формат, который ожидает сервер: dd.MM.yyyy.
 *
 * Год дополняется до четырёх знаков: <input type="date"> отдаёт значение уже
 * с однозначного года, и сервер такую строку разобрать не может.
 */
export function formatApiDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');

  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${year}`;
}

/**
 * Строгий разбор той же строки dd.MM.yyyy, которую собирает formatApiDate.
 *
 * В отличие от parseCalendarDate отвергает несуществующие дни: конструктор
 * Date молча переносит 30.02 и 32.13 на соседний месяц, и набранная руками
 * дата прошла бы проверку. Поэтому разбор для полей ввода отдельный.
 */
export function parseApiDate(value: string): Date | null {
  const match = DOT_DATE_EXACT.exec(value.trim());
  if (!match) {
    return null;
  }

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(year, month - 1, day);

  return date.getDate() === day &&
    date.getMonth() === month - 1 &&
    date.getFullYear() === year
    ? date
    : null;
}

/** Формат значения `<input type="date">`: yyyy-MM-dd. */
export function formatInputDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Ключ дня для группировки списка. */
export function dayKey(date: Date): string {
  return formatInputDate(date);
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  const result = startOfDay(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function addMonths(date: Date, months: number): Date {
  const result = startOfDay(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

export function isSameDay(left: Date, right: Date): boolean {
  return dayKey(left) === dayKey(right);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export const MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

/**
 * Подпись дня для заголовка группы.
 *
 * «Сегодня» и «Вчера» читаются быстрее даты, а год показывается только когда
 * он отличается от текущего.
 */
export function formatDayLabel(date: Date, today = new Date()): string {
  if (isSameDay(date, today)) {
    return 'Сегодня';
  }

  if (isSameDay(date, addDays(today, -1))) {
    return 'Вчера';
  }

  const day = date.getDate();
  const month = MONTHS_GENITIVE[date.getMonth()];

  if (date.getFullYear() !== today.getFullYear()) {
    return `${day} ${month} ${date.getFullYear()}`;
  }

  return `${day} ${month}, ${WEEKDAYS_SHORT[date.getDay()]}`;
}

/**
 * Подпись момента: dd.MM.yyyy HH:mm.
 *
 * Момент приходит с сервера одной строкой, и её формат ничем не закреплён -
 * swagger у API нет, а время в ней встречается и с секундами, и без. Поэтому
 * дата и время разбираются теми же разборщиками, что и по отдельности, и
 * печатаются заново. Строка, которая целиком не разобралась, показывается как
 * есть: подпись останется непривычной, но не потеряет то, что пришло.
 */
export function formatDateTimeLabel(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  const trimmed = value.trim();
  const parts = DATE_TIME.exec(trimmed);
  if (!parts) {
    return trimmed;
  }

  const date = parseCalendarDate(parts[1]);
  const time = parseTime(parts[2]);

  return date && time ? `${formatApiDate(date)} ${time}` : trimmed;
}

/** Короткая подпись даты для строк без группировки: 28.08.26. */
export function formatShortDate(date: Date): string {
  const year = String(date.getFullYear()).slice(-2);
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${year}`;
}

/** Подпись момента: «сегодня в 14:30», «12 ноября в 14:30», год только не текущий. */
export function formatMomentLabel(date: Date, today = new Date()): string {
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (isSameDay(date, today)) {
    return `сегодня в ${time}`;
  }

  const year = date.getFullYear() !== today.getFullYear() ? ` ${date.getFullYear()}` : '';

  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}${year} в ${time}`;
}

export const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

/** Подпись месяца с годом: «янв 2026». */
export function formatShortMonthYear(date: Date): string {
  return `${MONTHS_SHORT[date.getMonth()]} ${date.getFullYear()}`;
}

/** Подпись дня: «12 ноября», год только не текущий. */
export function formatDayMonthLabel(date: Date, today = new Date()): string {
  const year = date.getFullYear() !== today.getFullYear() ? ` ${date.getFullYear()}` : '';

  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}${year}`;
}
