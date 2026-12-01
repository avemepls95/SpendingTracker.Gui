/** Модели предметной области. */

export interface Currency {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly flagEmojiCode: string;
}

/** Второе измерение разметки: место, поездка, характер расхода. */
export interface Tag {
  readonly id: string;
  readonly title: string;
  readonly group: string | null;
  /**
   * Тег переезжает на новые траты с тем же описанием.
   *
   * Словарь разметки ключуется описанием, а теги бывают двух природ: одни
   * описывают саму трату («регулярные расходы» на «интернет в квартире»), другие -
   * обстоятельства («израиль» на «кофе»). Переносить можно только первые, поэтому
   * признак задаётся явно и по умолчанию выключен.
   */
  readonly spreadsByDescription: boolean;
  /**
   * Валюты, чьи траты несут тег сами, без собственной связи.
   *
   * Сервер присылает их только в списке тегов владельца; у тегов из остальных
   * ответов - траты, категории, расписания, словаря - набор пуст.
   */
  readonly currencyIds: readonly string[];
  /**
   * Роль системного тега. Такой тег заводит система, переименовать или
   * удалить его нельзя. null - тег заведён пользователем.
   *
   * Сервер присылает роль только в списке тегов владельца; у тегов из
   * остальных ответов она null.
   */
  readonly systemKind: TagSystemKind | null;
  /**
   * Тег, в который вложен этот. Трата с тегом несёт и всех его предков.
   * null - тег верхнего уровня. Приходит только в списке тегов владельца.
   */
  readonly parentId: string | null;
}

/** Роль системного тега. */
export type TagSystemKind = 'Regular';

/** Срез трат по регулярности. */
export type SpendingRegularity = 'Regular' | 'OneTime';

/**
 * Группа тегов владельца.
 *
 * Отдельная от TagGroup из tag-group.util: та описывает готовую к показу секцию
 * списка тегов, а эта - саму группу как объект управления, в том числе пустую,
 * у которой показывать нечего.
 */
export interface TagGroupInfo {
  readonly title: string;
  /** Сколько тегов в группе: столько останется без группы, если её удалить. */
  readonly tagCount: number;
}

export interface Category {
  readonly id: string;
  readonly title: string;
  readonly createDate: string | null;
  /** Категория, в которую вложена текущая. null - категория в корне дерева. */
  readonly parentId: string | null;
  /** Теги самой категории: действуют на все её траты и на траты вложенных категорий. */
  readonly tags: readonly Tag[];
}

/**
 * Откуда у траты категория.
 *
 * Manual - решение человека на самой трате, в том числе категория из
 * расписания; History - применена запись словаря, назначенная человеком;
 * Model - применена догадка модели, которую человек ещё не смотрел.
 */
export const SPENDING_CATEGORY_SOURCES = ['Manual', 'History', 'Model'] as const;
export type SpendingCategorySource = (typeof SPENDING_CATEGORY_SOURCES)[number];

export interface Spending {
  readonly id: string;
  readonly amount: number;
  readonly currencyId: string;
  /** Календарный день в поясе владельца: dd.MM.yyyy, а не момент времени. */
  readonly date: string;
  readonly createDate: string;
  readonly description: string;
  /** Категория траты. null - трата не разнесена. */
  readonly category: Category | null;
  /** Собственные теги траты, без унаследованных от категории и валюты. */
  readonly tags: readonly Tag[];
  /** Теги валюты, снятые с траты. */
  readonly excludedCurrencyTagIds: readonly string[];
  /** Расписание, создавшее трату. null - трата заведена вручную. */
  readonly scheduleId: string | null;
  /**
   * Кто проставил категорию. null - категории нет либо ответ её не несёт:
   * filtered-list такого поля не отдаёт вовсе.
   */
  readonly categorySource: SpendingCategorySource | null;
}

/**
 * Страница списка трат вместе с размером очереди неразнесённых.
 *
 * Не `SpendingsPage`: так называется компонент экрана трат, и в сигнатуре
 * запроса это имя читалось бы как страница интерфейса.
 */
export interface SpendingsPageResult {
  readonly items: readonly Spending[];
  /** Всего трат владельца без категории - независимо от фильтров страницы. */
  readonly withoutCategoryCount: number;
}

export interface Income {
  readonly id: number;
  readonly amount: number;
  readonly currencyId: string;
  /** Календарный день в поясе владельца: dd.MM.yyyy, а не момент времени. */
  readonly date: string;
  readonly description: string;
}

/**
 * Состояние словарной записи по категории.
 *
 * Вердикт описывает только категорию: теги всегда человеческие, модель их не
 * предлагает и не трогает, поэтому запись с вердиктом None вполне может нести
 * теги - это нормальное состояние, а не полупустая запись.
 */
export const MARKUP_VERDICTS = [
  'None',
  'AssignedByUser',
  'AssignedByModel',
  'RejectedByUser',
  'ModelFailed',
] as const;

export type MarkupVerdict = (typeof MARKUP_VERDICTS)[number];

/** Запись словаря: что означает нормализованное описание. */
export interface MarkupEntry {
  readonly id: string;
  readonly normalizedDescription: string;
  /** null - вердикт категории не назначает либо её сняли. */
  readonly category: Category | null;
  readonly tags: readonly Tag[];
  readonly verdict: MarkupVerdict;
}

export interface MarkupsPage {
  readonly items: readonly MarkupEntry[];
  /** Число записей под тем же фильтром, а не на текущей странице. */
  readonly totalCount: number;
}

/**
 * Итог операции над словарной записью.
 *
 * wasApplied = false означает «уже обработано», а не ошибку: запись уже
 * подтверждена, уже отвергнута или удалена. Типично при повторном нажатии и
 * при работе из двух вкладок.
 */
export interface MarkupOperationResult {
  readonly wasApplied: boolean;
  readonly affectedSpendings: number;
}

export const RECURRENCE_KINDS = ['Once', 'Interval'] as const;
export type RecurrenceKind = (typeof RECURRENCE_KINDS)[number];

export const INTERVAL_UNITS = ['Hour', 'Day', 'Week', 'Month', 'Year'] as const;
export type IntervalUnit = (typeof INTERVAL_UNITS)[number];

/** Правило повторения без прикладных полей: то, что принимает предпросмотр. */
export interface RecurrenceInput {
  readonly recurrenceKind: RecurrenceKind;
  readonly intervalUnit: IntervalUnit | null;
  readonly intervalValue: number;
  /** Локальная дата якоря, dd.MM.yyyy. */
  readonly startDate: string;
  /** Локальное время, HH:mm. */
  readonly startTime: string;
  readonly endDate: string | null;
}

export interface SpendingScheduleInput extends RecurrenceInput {
  readonly description: string;
  readonly amount: number;
  readonly currencyId: string;
  readonly categoryId: string | null;
  readonly tagIds: readonly string[];
}

export interface SpendingSchedule extends RecurrenceInput {
  readonly id: string;
  readonly description: string;
  readonly amount: number;
  readonly currencyId: string;
  readonly category: Category | null;
  readonly tags: readonly Tag[];
  readonly isActive: boolean;
  /** Локальная строка dd.MM.yyyy HH:mm. null - будущих срабатываний нет. */
  readonly nextOccurrenceDate: string | null;
  readonly lastOccurrenceDate: string | null;
}

/** Трата, созданная расписанием. */
export interface ScheduleSpending {
  readonly id: string;
  /** Календарный день dd.MM.yyyy, как у Spending.date. */
  readonly date: string;
  readonly amount: number;
  readonly currencyId: string;
}

export interface SpendingScheduleDetails extends SpendingSchedule {
  readonly createdSpendingsCount: number;
  readonly createdSpendings: readonly ScheduleSpending[];
}

/** Расписание отработало своё: правило исчерпано, но его никто не останавливал. */
export function isScheduleFinished(schedule: SpendingSchedule): boolean {
  return schedule.isActive && schedule.nextOccurrenceDate === null;
}

export const ACCOUNT_TYPES = [
  'DebitCard',
  'CreditCard',
  'Cash',
  'Brokerage',
  'Other',
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface UserAccount {
  readonly id: string;
  readonly name: string;
  readonly type: AccountType;
  readonly currencyId: string;
  readonly amount: number;
}

export interface AccountListItem {
  readonly id: string;
  readonly name: string;
  readonly type: AccountType;
  readonly originalCurrencyId: string;
  readonly originalCurrencyAmount: number;
  readonly targetCurrencyAmount: number;
}

export interface AccountsSummary {
  readonly totalAmount: number;
  readonly accounts: readonly AccountListItem[];

  /** Момент последней фиксации, null - фиксаций нет. */
  readonly lastSnapshotDate: Date | null;
}

export interface UserSettings {
  readonly viewCurrencyId: string;
  /** Разрешение отправлять описания трат в языковую модель. */
  readonly aiMarkupUserConsent: boolean;
  /**
   * Месячный лимит обращений к модели. Только для чтения: его правит владелец
   * сервиса. Если лимит не снят, при нулевом значении включённое согласие
   * ничего не даёт.
   */
  readonly aiMarkupMonthlyLimit: number;
  /** Лимит снят владельцем сервиса: aiMarkupMonthlyLimit не действует. */
  readonly aiUsageUnlimited: boolean;
}

export interface CategoryAnalyticsItem {
  readonly categoryId: string;
  readonly categoryTitle: string;
  readonly amount: number;
  readonly children: readonly CategoryAnalyticsItem[];
}

export interface CategoryAnalytics {
  readonly totalAmount: number;
  readonly categories: readonly CategoryAnalyticsItem[];
}

export interface TagAnalyticsItem {
  readonly tagId: string;
  readonly tagTitle: string;
  readonly group: string | null;
  readonly amount: number;
}

export interface TagAnalytics {
  readonly totalAmount: number;
  /** Траты без единого тега - ни своего, ни унаследованного от категории или валюты. */
  readonly untaggedAmount: number;
  readonly tags: readonly TagAnalyticsItem[];
}

/** Один месяц помесячного отчёта. */
export interface MonthlyAnalyticsMonth {
  readonly year: number;

  /** Номер месяца от 1 до 12, как его отдаёт сервер. */
  readonly month: number;

  readonly totalAmount: number;
  readonly regularAmount: number;
  readonly oneTimeAmount: number;
}

/** Крайний месяц разреза. */
export interface MonthlyAnalyticsExtremum {
  readonly year: number;
  readonly month: number;
  readonly amount: number;
}

/**
 * Агрегаты одного разреза по ряду месяцев.
 *
 * Медианы разрезов не складываются в медиану итога: они берутся от разных
 * месяцев. Складываются только средние.
 */
export interface MonthlyAnalyticsSummary {
  readonly average: number;
  readonly median: number;

  /** null - ряд пуст. */
  readonly min: MonthlyAnalyticsExtremum | null;
  readonly max: MonthlyAnalyticsExtremum | null;
}

/** Строка разбивки регулярного: регулярные траты одной категории. */
export interface MonthlyAnalyticsCategoryItem {
  /** null - строка собирает регулярные траты без категории. */
  readonly categoryId: string | null;

  /**
   * Название категории. null означает два разных случая, и различает их
   * categoryId: он пуст у строки без категории и заполнен, если категория
   * удалена, а её траты остались.
   */
  readonly categoryTitle: string | null;

  /** Сумма трат строки за период, делённая на число месяцев ряда. */
  readonly averageAmount: number;

  /** Сумма трат строки за последний месяц ряда. */
  readonly lastMonthAmount: number;
}

export interface MonthlyAnalytics {
  /** Полные месяцы от старых к свежим. Текущий месяц сервер сюда не кладёт. */
  readonly months: readonly MonthlyAnalyticsMonth[];
  readonly total: MonthlyAnalyticsSummary;
  readonly regular: MonthlyAnalyticsSummary;
  readonly oneTime: MonthlyAnalyticsSummary;
  readonly regularBreakdown: readonly MonthlyAnalyticsCategoryItem[];
}

/** Месяц разреза «Баланс». */
export interface BalanceAnalyticsMonth {
  readonly year: number;

  /** Номер месяца от 1 до 12, как его отдаёт сервер. */
  readonly month: number;

  readonly incomeAmount: number;
  readonly spendingAmount: number;

  /** Доходы минус траты. */
  readonly netAmount: number;
}

/** На сколько месяцев хватит денег при темпе линии. */
export interface BalanceAnalyticsRunway {
  /** Дробное число месяцев. */
  readonly months: number;

  /** Месяц, в котором деньги кончатся. */
  readonly year: number;
  readonly month: number;
}

export interface BalanceAnalytics {
  /** Закрытые месяцы от старых к свежим. */
  readonly months: readonly BalanceAnalyticsMonth[];
  readonly averageIncome: number;
  readonly averageSpending: number;
  readonly averageNet: number;

  /** Линия денег, null - фиксаций нет. */
  readonly line: BalanceAnalyticsLine | null;

  /** Деньги сейчас по линии, null - фиксаций нет. */
  readonly currentBalance: number | null;

  /** Изменение денег за месяц по линии вместе с незаписанным. */
  readonly monthlyChange: number | null;

  /** null, если темп не в минусе, денег не больше нуля или фиксаций нет. */
  readonly runway: BalanceAnalyticsRunway | null;
}

/** Деньги на конец дня. */
export interface BalanceAnalyticsLinePoint {
  readonly date: Date;
  readonly amount: number;
}

export interface BalanceAnalyticsSnapshot {
  readonly date: Date;

  /** Разница фиксации с расчётом по записанному, null у самой первой фиксации. */
  readonly unrecordedAmount: number | null;
}

export interface BalanceAnalyticsLine {
  /** По точке на день до сегодня. */
  readonly points: readonly BalanceAnalyticsLinePoint[];

  /** Точки раньше этого дня посчитаны назад от первой фиксации. */
  readonly firstSnapshotDate: Date;

  readonly snapshots: readonly BalanceAnalyticsSnapshot[];
}

/** Подписи и признаки типов счетов. */
export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  DebitCard: 'Дебетовая карта',
  CreditCard: 'Кредитная карта',
  Cash: 'Наличные',
  Brokerage: 'Брокерский счёт',
  Other: 'Другое',
};

/** Группа для тегов, у которых она не задана. */
export const UNGROUPED_TAG_LABEL = 'Без группы';

/**
 * Подписи вердиктов.
 *
 * Названы состоянием описания, а не внутренним термином: «решения нет» вместо
 * None. Человеку важно, спросят ли про это описание модель и почему.
 */
export const MARKUP_VERDICT_LABELS: Record<MarkupVerdict, string> = {
  None: 'Решения нет',
  AssignedByUser: 'Назначено вами',
  AssignedByModel: 'Догадка модели',
  RejectedByUser: 'Отвергнуто вами',
  ModelFailed: 'Модель не смогла',
};

/** Чем каждый вердикт оборачивается для новых трат с этим описанием. */
export const MARKUP_VERDICT_HINTS: Record<MarkupVerdict, string> = {
  None: 'Категории у описания нет, и оно уйдёт в модель.',
  AssignedByUser: 'Новые траты с этим описанием получат категорию сразу.',
  AssignedByModel: 'Проверьте категорию, которую предложила модель.',
  RejectedByUser: 'Модель об этом описании больше не спрашивают.',
  ModelFailed: 'Модель не смогла подобрать категорию.',
};
