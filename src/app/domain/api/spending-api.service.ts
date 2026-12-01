import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { formatApiDate } from '../../shared/util/date.util';
import {
  AccountsSummaryDto,
  BalanceAnalyticsDto,
  CategoryAnalyticsDto,
  CategoryDto,
  CurrencyDto,
  MarkupOperationResultDto,
  MarkupsPageDto,
  MonthlyAnalyticsDto,
  SpendingDto,
  SpendingsPageDto,
  TagAnalyticsDto,
  TagDto,
  TagGroupDto,
  UserSettingsDto,
} from '../dto/api.dto';
import {
  toAccountsSummary,
  toBalanceAnalytics,
  toCategory,
  toCategoryAnalytics,
  toCurrency,
  toMarkupOperationResult,
  toMarkupsPage,
  toMonthlyAnalytics,
  toSpending,
  toSpendingsPage,
  toTag,
  toTagGroupInfo,
  toTagAnalytics,
} from '../mappers/mappers';
import {
  AccountType,
  AccountsSummary,
  BalanceAnalytics,
  Category,
  CategoryAnalytics,
  Currency,
  MarkupOperationResult,
  MarkupVerdict,
  MarkupsPage,
  MonthlyAnalytics,
  Spending,
  SpendingRegularity,
  SpendingsPageResult,
  Tag,
  TagAnalytics,
  TagGroupInfo,
  UserAccount,
  UserSettings,
} from '../models/models';

export interface SpendingsQuery {
  readonly offset: number;
  readonly count: number;
  readonly searchString: string;
  readonly onlyWithoutCategories: boolean;

  /** Категории отбора: каждая тянет и своё поддерево. */
  readonly categoryIds: readonly string[];

  /** Теги отбора: трата обязана нести их все, считая унаследованные. */
  readonly tagIds: readonly string[];

  /** Границы периода по дате траты, включительно. null - без ограничения. */
  readonly dateFrom: Date | null;
  readonly dateTo: Date | null;
}

export interface MarkupsQuery {
  readonly offset: number;
  readonly count: number;
  /** null - записи со всеми вердиктами. */
  readonly verdict: MarkupVerdict | null;
}

export interface FilteredSpendingsQuery {
  readonly targetCurrencyId: string;
  /** null - без отбора по категории. */
  readonly categoryId: string | null;
  /** Теги отбора: трата обязана нести их все, считая унаследованные. */
  readonly tagIds: readonly string[];
  readonly dateFrom: Date;
  readonly dateTo: Date;
  /** Срез по регулярности. null или отсутствие - все траты. */
  readonly regularity?: SpendingRegularity | null;
}

/**
 * Обращения к API трекера.
 *
 * Сервис только ходит в сеть и приводит ответы к моделям. Проверок входных
 * данных с выбрасыванием исключений здесь нет: прежняя версия бросала их
 * синхронно из методов, возвращающих Observable, поэтому ошибка летела мимо
 * обработчиков подписки.
 */
@Injectable({ providedIn: 'root' })
export class SpendingApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.spendingApi;

  // ------------------------------------------------------------ траты

  /**
   * Страница трат вместе с размером очереди неразнесённых.
   *
   * Ответ - объект, а не массив: счётчик очереди считается по всем тратам
   * владельца и в элемент страницы не помещается.
   */
  getSpendings(query: SpendingsQuery): Observable<SpendingsPageResult> {
    let params = new HttpParams()
      .set('offset', query.offset)
      .set('count', query.count)
      .set('searchString', query.searchString)
      .set('onlyWithoutCategories', query.onlyWithoutCategories);

    // Идентификаторы уходят повторяющимся параметром - так их принимает
    // привязка модели, как и в аналитике по тегам.
    for (const categoryId of query.categoryIds) {
      params = params.append('categoryIds', categoryId);
    }

    for (const tagId of query.tagIds) {
      params = params.append('tagIds', tagId);
    }

    // Пустая граница не передаётся вовсе: пустая строка привязку модели не
    // устроит - она разбирает значение как дату.
    if (query.dateFrom) {
      params = params.set('dateFrom', formatApiDate(query.dateFrom));
    }

    if (query.dateTo) {
      params = params.set('dateTo', formatApiDate(query.dateTo));
    }

    return this.http
      .get<SpendingsPageDto>(this.url('v1/spending/list-with-categories'), { params })
      .pipe(map(toSpendingsPage));
  }

  /**
   * Трата по идентификатору.
   *
   * scheduleId в этом ответе сервер не отдаёт, поэтому он всегда null:
   * класть результат в список трат нельзя - пометка «по расписанию» пропадёт.
   * categorySource, в отличие от него, приходит: карточка траты питает отказ.
   */
  getSpendingById(id: string): Observable<Spending> {
    const params = new HttpParams().set('id', id);

    return this.http
      .get<SpendingDto>(this.url('v1/spending/get-by-id'), { params })
      .pipe(map(toSpending));
  }

  getFilteredSpendings(query: FilteredSpendingsQuery): Observable<readonly Spending[]> {
    let params = new HttpParams()
      .set('targetCurrencyId', query.targetCurrencyId)
      .set('dateFrom', formatApiDate(query.dateFrom))
      .set('dateTo', formatApiDate(query.dateTo));

    if (query.categoryId) {
      params = params.set('categoryId', query.categoryId);
    }

    for (const tagId of query.tagIds) {
      params = params.append('tagIds', tagId);
    }

    if (query.regularity) {
      params = params.set('regularity', query.regularity);
    }

    return this.http
      .get<readonly SpendingDto[]>(this.url('v1/spending/filtered-list'), { params })
      .pipe(map((items) => (items ?? []).map(toSpending)));
  }

  updateSpending(spending: {
    id: string;
    amount: number;
    currencyId: string;
    date: Date;
    description: string;
  }): Observable<unknown> {
    return this.http.post(this.url('v1/spending/update'), {
      id: spending.id,
      amount: spending.amount,
      currencyId: spending.currencyId,
      date: formatApiDate(spending.date),
      description: spending.description,
    });
  }

  /**
   * Заводит трату по образцу существующей и возвращает идентификатор новой.
   *
   * Разметка уходит итоговая: копия получает ровно эти категорию и теги, а
   * словарь и другие траты описания сервер не трогает.
   */
  copySpending(spending: {
    sourceSpendingId: string;
    amount: number;
    currencyId: string;
    date: Date;
    description: string;
    categoryId: string | null;
    tagIds: readonly string[];
    excludedCurrencyTagIds: readonly string[];
  }): Observable<string> {
    return this.http.post<string>(this.url('v1/spending/copy'), {
      sourceSpendingId: spending.sourceSpendingId,
      amount: spending.amount,
      currencyId: spending.currencyId,
      date: formatApiDate(spending.date),
      description: spending.description,
      categoryId: spending.categoryId,
      tagIds: spending.tagIds,
      excludedCurrencyTagIds: spending.excludedCurrencyTagIds,
    });
  }

  deleteSpending(id: string): Observable<unknown> {
    return this.http.post(this.url('v1/spending/delete'), { id });
  }

  // ------------------------------------------------------------ категории

  getCategories(): Observable<readonly Category[]> {
    return this.http
      .get<readonly CategoryDto[]>(this.url('v1/category/list'))
      .pipe(map((items) => (items ?? []).map(toCategory)));
  }

  createCategory(title: string, parentId: string | null = null): Observable<unknown> {
    return this.http.post(this.url('v1/category/create'), { title, parentId });
  }

  updateCategory(category: { id: string; title: string }): Observable<unknown> {
    return this.http.post(this.url('v1/category/update'), {
      id: category.id,
      title: category.title,
    });
  }

  deleteCategory(id: string): Observable<unknown> {
    return this.http.post(this.url('v1/category/delete'), { id });
  }

  /** Переносит категорию к другому родителю. null - в корень дерева. */
  moveCategory(categoryId: string, newParentId: string | null): Observable<unknown> {
    return this.http.post(this.url('v1/category/move'), { categoryId, newParentId });
  }

  // ------------------------------------------------------------ теги

  getTags(): Observable<readonly Tag[]> {
    return this.http
      .get<readonly TagDto[]>(this.url('v1/tag/list'))
      .pipe(map((items) => (items ?? []).map(toTag)));
  }

  /**
   * Заводит тег. Признак переноса по умолчанию выключен - как и на сервере.
   *
   * Быстрое создание тега прямо из выбора (в карточке траты, категории,
   * расписании) признак не спрашивает: там человек занят другим, а включить
   * перенос можно потом в редакторе тега.
   */
  createTag(
    title: string,
    group: string | null = null,
    spreadsByDescription = false,
    currencyIds: readonly string[] = [],
    parentId: string | null = null,
  ): Observable<unknown> {
    return this.http.post(this.url('v1/tag/create'), {
      title,
      group,
      spreadsByDescription,
      currencyIds,
      parentId,
    });
  }

  /**
   * Сохраняет тег целиком.
   *
   * Признак переноса объявлен обязательным намеренно: команда пишет его как
   * есть, и запрос без поля выключил бы перенос там, где он был включён.
   *
   * Валюты и родитель обязательны тоже: редактор отправляет форму целиком, а
   * запрос без поля оставил бы на сервере прежнее значение.
   */
  updateTag(tag: {
    id: string;
    title: string;
    group: string | null;
    spreadsByDescription: boolean;
    currencyIds: readonly string[];
    parentId: string | null;
  }): Observable<unknown> {
    const { parentId, ...fields } = tag;

    return this.http.post(this.url('v1/tag/update'), { ...fields, parentChange: { parentId } });
  }

  deleteTag(id: string): Observable<unknown> {
    return this.http.post(this.url('v1/tag/delete'), { id });
  }

  // ------------------------------------------------------------ группы тегов

  /**
   * Все группы владельца.
   *
   * Список собирает сервер: группа существует и как название в самих тегах, и
   * как заведённая пустой запись, и по одному списку тегов её не восстановить.
   */
  getTagGroups(): Observable<readonly TagGroupInfo[]> {
    return this.http
      .get<readonly TagGroupDto[]>(this.url('v1/tag-group/list'))
      .pipe(map((items) => (items ?? []).map(toTagGroupInfo)));
  }

  createTagGroup(title: string): Observable<unknown> {
    return this.http.post(this.url('v1/tag-group/create'), { title });
  }

  /** Переименовывает группу вместе со всеми её тегами. */
  renameTagGroup(title: string, newTitle: string): Observable<unknown> {
    return this.http.post(this.url('v1/tag-group/rename'), { title, newTitle });
  }

  /** Удаляет группу. Теги остаются, но выходят из неё. */
  deleteTagGroup(title: string): Observable<unknown> {
    return this.http.post(this.url('v1/tag-group/delete'), { title });
  }

  setCategoryTag(categoryId: string, tagId: string, isSet: boolean): Observable<unknown> {
    return this.http.post(this.url('v1/tag/set-for-category'), {
      categoryId,
      tagId,
      isSet,
    });
  }

  setSpendingTag(spendingId: string, tagId: string, isSet: boolean): Observable<unknown> {
    return this.http.post(this.url('v1/tag/set-for-spending'), {
      spendingId,
      tagId,
      isSet,
    });
  }

  // ------------------------------------- связь траты и категории

  /**
   * Проставляет трате категорию. null - снимает разметку.
   *
   * Возвращает число трат с тем же описанием, которые каскад поправил заодно,
   * не считая исходной. Снятие категории - локальное действие: словарь и
   * другие траты оно не трогает, поэтому в ответе ноль.
   */
  setSpendingCategory(spendingId: string, categoryId: string | null): Observable<number> {
    return this.http
      .post<number>(this.url('v1/spending/set-category'), { spendingId, categoryId })
      .pipe(map(toAffectedCount));
  }

  /** Возвращает то же число затронутых каскадом трат, что и set-category. */
  linkSpendingToNewCategory(
    spendingId: string,
    newCategoryTitle: string,
    parentId: string | null = null,
  ): Observable<number> {
    return this.http
      .post<number>(this.url('v1/spending/add-to-new-category'), {
        spendingId,
        newCategoryTitle,
        parentId,
      })
      .pipe(map(toAffectedCount));
  }

  // ------------------------------------------------------------ словарь разметки

  /** Страница словаря под фильтром по вердикту. */
  getMarkups(query: MarkupsQuery): Observable<MarkupsPage> {
    let params = new HttpParams()
      .set('offset', query.offset)
      .set('count', query.count);

    // Отсутствующий параметр означает «все вердикты»; пустая строка привязку
    // модели не устроит - она разбирает значение как имя перечисления.
    if (query.verdict) {
      params = params.set('verdict', query.verdict);
    }

    return this.http
      .get<MarkupsPageDto>(this.url('v1/markup/dictionary'), { params })
      .pipe(map(toMarkupsPage));
  }

  /** Переводит догадку модели в решение человека. */
  confirmMarkup(markupId: string): Observable<MarkupOperationResult> {
    return this.http
      .post<MarkupOperationResultDto>(this.url('v1/markup/confirm'), { markupId })
      .pipe(map(toMarkupOperationResult));
  }

  /**
   * Отвергает разметку описания: по записи словаря либо по трате.
   *
   * Второй вариант нужен карточке траты, где словарной записи может ещё не
   * быть - отказ по трате её создаст.
   */
  rejectMarkup(
    target: { readonly markupId: string } | { readonly spendingId: string },
  ): Observable<MarkupOperationResult> {
    return this.http
      .post<MarkupOperationResultDto>(this.url('v1/markup/reject'), target)
      .pipe(map(toMarkupOperationResult));
  }

  /** Стирает и знание, и запрет: описание снова доступно модели. */
  deleteMarkup(markupId: string): Observable<MarkupOperationResult> {
    return this.http
      .post<MarkupOperationResultDto>(this.url('v1/markup/dictionary/delete'), {
        markupId,
      })
      .pipe(map(toMarkupOperationResult));
  }

  // ------------------------------------------------------------ счета

  getAccounts(currencyId: string): Observable<AccountsSummary> {
    const params = new HttpParams().set('currencyId', currencyId);

    return this.http
      .get<AccountsSummaryDto>(this.url('v1/account/get-list-info'), { params })
      .pipe(map(toAccountsSummary));
  }

  createAccount(account: {
    name: string;
    type: AccountType;
    currencyId: string;
    amount: number;
  }): Observable<unknown> {
    return this.http.post(this.url('v1/account/create'), account);
  }

  updateAccount(account: UserAccount): Observable<unknown> {
    return this.http.post(this.url('v1/account/update'), {
      id: account.id,
      name: account.name,
      type: account.type,
      currencyId: account.currencyId,
      amount: account.amount,
    });
  }

  deleteAccount(id: string): Observable<unknown> {
    return this.http.post(this.url('v1/account/delete'), { id });
  }

  /** Фиксирует суммы всех счетов на текущий момент. */
  createBalanceSnapshot(): Observable<unknown> {
    return this.http.post(this.url('v1/account/snapshot'), {});
  }

  deleteLastBalanceSnapshot(): Observable<unknown> {
    return this.http.post(this.url('v1/account/snapshot/delete-last'), {});
  }

  // ------------------------------------------------------------ справочники

  getCurrencies(): Observable<readonly Currency[]> {
    return this.http
      .get<readonly CurrencyDto[]>(this.url('v1/currency/list'))
      .pipe(map((items) => (items ?? []).map(toCurrency)));
  }

  getUserSettings(): Observable<UserSettings> {
    return this.http.get<UserSettingsDto>(this.url('v1/user-settings/list')).pipe(
      map((dto) => ({
        viewCurrencyId: dto?.viewCurrencyId ?? '',
        aiMarkupUserConsent: dto?.aiMarkupUserConsent === true,
        aiMarkupMonthlyLimit: dto?.aiMarkupMonthlyLimit ?? 0,
        aiUsageUnlimited: dto?.aiUsageUnlimited === true,
      })),
    );
  }

  /**
   * Сохраняет настройки пользователя.
   *
   * Согласие уходит только когда его действительно меняли: у булева поля
   * пропуск неотличим от осознанного false, поэтому сервер трактует
   * отсутствие поля как «не трогать», а присланный false - как отзыв.
   * Валюта сводки обязательна в любом запросе.
   */
  updateUserSettings(settings: {
    readonly viewCurrencyId: string;
    readonly aiMarkupUserConsent?: boolean;
  }): Observable<unknown> {
    const body: Record<string, unknown> = { viewCurrencyId: settings.viewCurrencyId };

    if (settings.aiMarkupUserConsent !== undefined) {
      body['aiMarkupUserConsent'] = settings.aiMarkupUserConsent;
    }

    return this.http.post(this.url('v1/user-settings/update'), body);
  }

  // ------------------------------------------------------------ аналитика

  /** @param regularity Срез по регулярности. null - все траты. */
  getCategoriesAnalytics(
    dateFrom: Date,
    dateTo: Date,
    targetCurrencyId: string,
    tagIds: readonly string[] = [],
    regularity: SpendingRegularity | null = null,
  ): Observable<CategoryAnalytics> {
    let params = this.analyticsParams(dateFrom, dateTo, targetCurrencyId, tagIds);
    if (regularity) {
      params = params.set('regularity', regularity);
    }

    return this.http
      .get<CategoryAnalyticsDto>(this.url('v1/analytics/by-date-range'), { params })
      .pipe(map(toCategoryAnalytics));
  }

  getTagsAnalytics(
    dateFrom: Date,
    dateTo: Date,
    targetCurrencyId: string,
    tagIds: readonly string[] = [],
  ): Observable<TagAnalytics> {
    return this.http
      .get<TagAnalyticsDto>(this.url('v1/analytics/tags-by-date-range'), {
        params: this.analyticsParams(dateFrom, dateTo, targetCurrencyId, tagIds),
      })
      .pipe(map(toTagAnalytics));
  }

  /**
   * Помесячный отчёт.
   *
   * Границы задаются месяцами, а не датами: день сервер игнорирует, поэтому
   * достаточно послать первое число. Он же выкидывает незакрытый месяц и
   * подрезает начало ряда по первой трате - фронту довольно послать заведомо
   * раннюю границу, чтобы получить «всё время».
   */
  getMonthlyAnalytics(
    monthFrom: Date,
    monthTo: Date,
    targetCurrencyId: string,
    tagIds: readonly string[] = [],
  ): Observable<MonthlyAnalytics> {
    let params = new HttpParams()
      .set('monthFrom', formatApiDate(monthFrom))
      .set('monthTo', formatApiDate(monthTo))
      .set('targetCurrencyId', targetCurrencyId);

    for (const tagId of tagIds) {
      params = params.append('tagIds', tagId);
    }

    return this.http
      .get<MonthlyAnalyticsDto>(this.url('v1/analytics/monthly'), { params })
      .pipe(map(toMonthlyAnalytics));
  }

  getBalanceAnalytics(
    monthFrom: Date,
    monthTo: Date,
    targetCurrencyId: string,
  ): Observable<BalanceAnalytics> {
    const params = new HttpParams()
      .set('monthFrom', formatApiDate(monthFrom))
      .set('monthTo', formatApiDate(monthTo))
      .set('targetCurrencyId', targetCurrencyId);

    return this.http
      .get<BalanceAnalyticsDto>(this.url('v1/analytics/balance'), { params })
      .pipe(map(toBalanceAnalytics));
  }

  /** Теги передаются повторяющимся параметром: так их принимает привязка модели. */
  private analyticsParams(
    dateFrom: Date,
    dateTo: Date,
    targetCurrencyId: string,
    tagIds: readonly string[],
  ): HttpParams {
    let params = new HttpParams()
      .set('dateFrom', formatApiDate(dateFrom))
      .set('dateTo', formatApiDate(dateTo))
      .set('targetCurrencyId', targetCurrencyId);

    for (const tagId of tagIds) {
      params = params.append('tagIds', tagId);
    }

    return params;
  }

  private url(path: string): string {
    return this.baseUrl + path;
  }
}

/**
 * Число затронутых каскадом трат из ответа.
 *
 * До появления каскада оба эндпоинта отвечали пустым телом, и старый образ
 * Web API под новым фронтом ответил бы так же. Пустое тело - это «сведений
 * нет», то есть ноль, а не повод показать «Поправлено ещё NaN трат».
 */
function toAffectedCount(value: number | null | undefined): number {
  return Number.isFinite(value) ? Number(value) : 0;
}
