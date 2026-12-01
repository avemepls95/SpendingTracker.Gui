import {
  AccountListItemDto,
  AccountsSummaryDto,
  BalanceAnalyticsDto,
  BalanceAnalyticsLineDto,
  CategoryAnalyticsDto,
  CategoryAnalyticsItemDto,
  CategoryDto,
  CurrencyDto,
  IncomeDto,
  MarkupDto,
  MarkupOperationResultDto,
  MarkupsPageDto,
  MonthlyAnalyticsCategoryItemDto,
  MonthlyAnalyticsDto,
  MonthlyAnalyticsExtremumDto,
  MonthlyAnalyticsMonthDto,
  MonthlyAnalyticsSummaryDto,
  ScheduleSpendingDto,
  SpendingDto,
  SpendingsPageDto,
  SpendingScheduleDetailsDto,
  SpendingScheduleDto,
  TagAnalyticsDto,
  TagAnalyticsItemDto,
  TagDto,
  TagGroupDto,
} from '../dto/api.dto';
import {
  ACCOUNT_TYPES,
  AccountListItem,
  AccountType,
  AccountsSummary,
  BalanceAnalytics,
  BalanceAnalyticsLine,
  Category,
  CategoryAnalytics,
  CategoryAnalyticsItem,
  Currency,
  INTERVAL_UNITS,
  Income,
  IntervalUnit,
  MARKUP_VERDICTS,
  MarkupEntry,
  MarkupOperationResult,
  MarkupVerdict,
  MarkupsPage,
  MonthlyAnalytics,
  MonthlyAnalyticsCategoryItem,
  MonthlyAnalyticsExtremum,
  MonthlyAnalyticsMonth,
  MonthlyAnalyticsSummary,
  RECURRENCE_KINDS,
  RecurrenceKind,
  SPENDING_CATEGORY_SOURCES,
  ScheduleSpending,
  Spending,
  SpendingCategorySource,
  SpendingSchedule,
  SpendingScheduleDetails,
  SpendingsPageResult,
  Tag,
  TagAnalytics,
  TagAnalyticsItem,
  TagGroupInfo,
} from '../models/models';
import { parseCalendarDate } from '../../shared/util/date.util';

export function toCurrency(dto: CurrencyDto): Currency {
  return {
    id: dto.id,
    code: dto.code,
    title: dto.title,
    flagEmojiCode: dto.flagEmojiCode,
  };
}

export function toTagGroupInfo(dto: TagGroupDto): TagGroupInfo {
  return {
    title: dto.title,
    tagCount: dto.tagCount ?? 0,
  };
}

export function toTag(dto: TagDto): Tag {
  return {
    id: dto.id,
    title: dto.title,
    group: dto.group ?? null,
    // Умолчание «не переносить» повторяет серверное: цена ошибки несимметрична -
    // не перенесённый тег человек навесит руками и увидит, а перенесённый зря
    // молча исказит аналитику по тегам.
    spreadsByDescription: dto.spreadsByDescription === true,
    currencyIds: dto.currencyIds ?? [],
    systemKind: dto.systemKind === 'Regular' ? 'Regular' : null,
    parentId: dto.parentId ?? null,
  };
}

/**
 * Приводит категорию.
 *
 * Сервер настроен не сериализовать null, поэтому `parentId` у корневых
 * категорий в ответе просто отсутствует - это не признак ошибки.
 */
export function toCategory(dto: CategoryDto): Category {
  return {
    id: dto.id,
    title: dto.title,
    createDate: dto.createDate ?? null,
    parentId: dto.parentId ?? null,
    tags: (dto.tags ?? []).map(toTag),
  };
}

export function toSpending(dto: SpendingDto): Spending {
  return {
    id: dto.id,
    amount: dto.amount,
    currencyId: dto.currencyId,
    date: dto.date,
    createDate: dto.createDate,
    description: dto.description,
    category: dto.category ? toCategory(dto.category) : null,
    tags: (dto.tags ?? []).map(toTag),
    excludedCurrencyTagIds: dto.excludedCurrencyTagIds ?? [],
    scheduleId: dto.scheduleId ?? null,
    categorySource: toCategorySource(dto.categorySource),
  };
}

export function toIncome(dto: IncomeDto): Income {
  return {
    id: dto.id,
    amount: dto.amount,
    currencyId: dto.currencyId,
    date: dto.date,
    description: dto.description,
  };
}

/**
 * Приводит страницу трат.
 *
 * Пустое тело не должно ронять список: до смены контракта сервер отдавал
 * массив, и старый образ Web API под новым фронтом ответил бы именно так.
 */
export function toSpendingsPage(dto: SpendingsPageDto): SpendingsPageResult {
  return {
    items: (dto?.items ?? []).map(toSpending),
    withoutCategoryCount: dto?.withoutCategoryCount ?? 0,
  };
}

function toMarkupEntry(dto: MarkupDto): MarkupEntry {
  return {
    id: dto.id,
    normalizedDescription: dto.normalizedDescription,
    category: dto.category ? toCategory(dto.category) : null,
    tags: (dto.tags ?? []).map(toTag),
    verdict: toMarkupVerdict(dto.verdict),
  };
}

export function toMarkupsPage(dto: MarkupsPageDto): MarkupsPage {
  return {
    items: (dto?.items ?? []).map(toMarkupEntry),
    totalCount: dto?.totalCount ?? 0,
  };
}

/**
 * Приводит итог операции над словарной записью.
 *
 * wasApplied по умолчанию false: неразобранный ответ безопаснее показать как
 * «уже обработано», чем отрапортовать об изменении, которого не было.
 */
export function toMarkupOperationResult(
  dto: MarkupOperationResultDto,
): MarkupOperationResult {
  return {
    wasApplied: dto?.wasApplied === true,
    affectedSpendings: dto?.affectedSpendings ?? 0,
  };
}

/**
 * Сервер шлёт перечисления строками. Незнакомое значение приводится к null:
 * значок источника - подсказка, и неизвестный источник лучше не рисовать
 * вовсе, чем выдать чужую догадку за проверенную разметку.
 */
function toCategorySource(
  value: string | null | undefined,
): SpendingCategorySource | null {
  return SPENDING_CATEGORY_SOURCES.find((item) => item === value) ?? null;
}

/**
 * Незнакомый вердикт приводится к «решения нет»: это единственное состояние,
 * которое ничего не обещает пользователю - ни назначенной категории, ни
 * запрета на обращение к модели.
 */
function toMarkupVerdict(value: string | null | undefined): MarkupVerdict {
  return MARKUP_VERDICTS.find((item) => item === value) ?? 'None';
}

export function toSpendingSchedule(dto: SpendingScheduleDto): SpendingSchedule {
  return {
    id: dto.id,
    description: dto.description,
    amount: dto.amount,
    currencyId: dto.currencyId,
    category: dto.category ? toCategory(dto.category) : null,
    tags: (dto.tags ?? []).map(toTag),
    isActive: dto.isActive,
    recurrenceKind: toRecurrenceKind(dto.recurrenceKind),
    intervalUnit: toIntervalUnit(dto.intervalUnit),
    intervalValue: dto.intervalValue,
    startDate: dto.startDate,
    startTime: dto.startTime,
    endDate: dto.endDate ?? null,
    nextOccurrenceDate: dto.nextOccurrenceDate ?? null,
    lastOccurrenceDate: dto.lastOccurrenceDate ?? null,
  };
}

export function toSpendingScheduleDetails(
  dto: SpendingScheduleDetailsDto,
): SpendingScheduleDetails {
  return {
    ...toSpendingSchedule(dto),
    createdSpendingsCount: dto.createdSpendingsCount,
    createdSpendings: (dto.createdSpendings ?? []).map(toScheduleSpending),
  };
}

function toScheduleSpending(dto: ScheduleSpendingDto): ScheduleSpending {
  return {
    id: dto.id,
    date: dto.date,
    amount: dto.amount,
    currencyId: dto.currencyId,
  };
}

/**
 * Сервер шлёт перечисления строками, и у обоих есть значение None. Незнакомое
 * значение приводится к интервальному правилу: оно показывается как «периодичность
 * не задана», а не роняет список.
 */
function toRecurrenceKind(value: string): RecurrenceKind {
  return RECURRENCE_KINDS.find((item) => item === value) ?? 'Interval';
}

function toIntervalUnit(value: string | null | undefined): IntervalUnit | null {
  const unit = INTERVAL_UNITS.find((item) => item === value);

  return unit ?? null;
}

export function toAccountListItem(dto: AccountListItemDto): AccountListItem {
  return {
    id: dto.id,
    name: dto.name,
    type: toAccountType(dto.type),
    originalCurrencyId: dto.originalCurrencyId,
    originalCurrencyAmount: dto.originalCurrencyAmount,
    targetCurrencyAmount: dto.targetCurrencyAmount,
  };
}

export function toAccountsSummary(dto: AccountsSummaryDto): AccountsSummary {
  return {
    totalAmount: dto.totalAmount,
    accounts: (dto.accounts ?? []).map(toAccountListItem),
    lastSnapshotDate: dto.lastSnapshotDate ? new Date(dto.lastSnapshotDate) : null,
  };
}

/**
 * Приводит ответ аналитики по категориям.
 *
 * Список категорий сервер может прислать под одним из трёх имён - контракт
 * недоступен, а в прежнем коде ответ приводился к типу голым `as`, поэтому
 * расхождение имени поля выглядело как «детализации просто нет».
 */
export function toCategoryAnalytics(dto: CategoryAnalyticsDto): CategoryAnalytics {
  const roots = dto.categoryInfos ?? dto.categories ?? dto.childs ?? [];

  return {
    totalAmount: dto.totalAmount ?? 0,
    categories: roots.map(toCategoryAnalyticsItem),
  };
}

export function toTagAnalytics(dto: TagAnalyticsDto): TagAnalytics {
  return {
    totalAmount: dto.totalAmount ?? 0,
    untaggedAmount: dto.untaggedAmount ?? 0,
    tags: (dto.tagInfos ?? []).map(toTagAnalyticsItem),
  };
}

function toTagAnalyticsItem(dto: TagAnalyticsItemDto): TagAnalyticsItem {
  return {
    tagId: dto.tagId,
    tagTitle: dto.tagTitle,
    group: dto.group ?? null,
    amount: dto.amount ?? 0,
  };
}

export function toMonthlyAnalytics(dto: MonthlyAnalyticsDto): MonthlyAnalytics {
  return {
    months: (dto.months ?? []).map(toMonthlyAnalyticsMonth),
    total: toMonthlyAnalyticsSummary(dto.total),
    regular: toMonthlyAnalyticsSummary(dto.regular),
    oneTime: toMonthlyAnalyticsSummary(dto.oneTime),
    regularBreakdown: (dto.regularBreakdown ?? []).map(toMonthlyAnalyticsCategoryItem),
  };
}

export function toBalanceAnalytics(dto: BalanceAnalyticsDto): BalanceAnalytics {
  return {
    months: (dto.months ?? []).map((month) => ({
      year: month.year,
      month: month.month,
      incomeAmount: month.incomeAmount,
      spendingAmount: month.spendingAmount,
      netAmount: month.netAmount,
    })),
    averageIncome: dto.averageIncome,
    averageSpending: dto.averageSpending,
    averageNet: dto.averageNet,
    line: dto.line ? toBalanceAnalyticsLine(dto.line) : null,
    currentBalance: dto.currentBalance ?? null,
    monthlyChange: dto.monthlyChange ?? null,
    runway: dto.runway
      ? { months: dto.runway.months, year: dto.runway.year, month: dto.runway.month }
      : null,
  };
}

/** Дни линии приходят календарными строками и разбираются без сдвига по поясу браузера. */
function toBalanceAnalyticsLine(dto: BalanceAnalyticsLineDto): BalanceAnalyticsLine | null {
  const firstSnapshotDate = parseCalendarDate(dto.firstSnapshotDate);
  if (!firstSnapshotDate) {
    return null;
  }

  return {
    points: (dto.points ?? []).flatMap((point) => {
      const date = parseCalendarDate(point.date);
      return date ? [{ date, amount: point.amount }] : [];
    }),
    firstSnapshotDate,
    snapshots: (dto.snapshots ?? []).flatMap((snapshot) => {
      const date = parseCalendarDate(snapshot.date);
      return date ? [{ date, unrecordedAmount: snapshot.unrecordedAmount ?? null }] : [];
    }),
  };
}

function toMonthlyAnalyticsMonth(dto: MonthlyAnalyticsMonthDto): MonthlyAnalyticsMonth {
  return {
    year: dto.year,
    month: dto.month,
    totalAmount: dto.totalAmount ?? 0,
    regularAmount: dto.regularAmount ?? 0,
    oneTimeAmount: dto.oneTimeAmount ?? 0,
  };
}

/**
 * Пустой разрез - это ряд без месяцев, а не отсутствующие данные, поэтому
 * средние и медиана в нём нули, а крайние месяцы отсутствуют.
 */
function toMonthlyAnalyticsSummary(
  dto: MonthlyAnalyticsSummaryDto | null | undefined,
): MonthlyAnalyticsSummary {
  return {
    average: dto?.average ?? 0,
    median: dto?.median ?? 0,
    min: toMonthlyAnalyticsExtremum(dto?.min),
    max: toMonthlyAnalyticsExtremum(dto?.max),
  };
}

function toMonthlyAnalyticsExtremum(
  dto: MonthlyAnalyticsExtremumDto | null | undefined,
): MonthlyAnalyticsExtremum | null {
  return dto ? { year: dto.year, month: dto.month, amount: dto.amount ?? 0 } : null;
}

function toMonthlyAnalyticsCategoryItem(
  dto: MonthlyAnalyticsCategoryItemDto,
): MonthlyAnalyticsCategoryItem {
  return {
    categoryId: dto.categoryId ?? null,
    categoryTitle: dto.categoryTitle ?? null,
    averageAmount: dto.averageAmount ?? 0,
    lastMonthAmount: dto.lastMonthAmount ?? 0,
  };
}

function toCategoryAnalyticsItem(
  dto: CategoryAnalyticsItemDto,
): CategoryAnalyticsItem {
  const children = dto.children ?? dto.childs ?? [];

  return {
    categoryId: dto.categoryId,
    categoryTitle: dto.categoryTitle,
    amount: dto.amount ?? 0,
    children: children.map(toCategoryAnalyticsItem),
  };
}

/** Незнакомый тип счёта не должен ронять список: показываем как «Другое». */
function toAccountType(value: string): AccountType {
  return (ACCOUNT_TYPES as readonly string[]).includes(value)
    ? (value as AccountType)
    : 'Other';
}
