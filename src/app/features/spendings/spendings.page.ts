import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';

import { ScrollContainerService } from '../../core/ui/scroll-container.service';
import { SheetService } from '../../core/ui/sheet.service';
import { Spending } from '../../domain/models/models';
import { CurrenciesStore } from '../../domain/stores/currencies.store';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { MarkupSourceMarkComponent } from '../../shared/ui/markup-source-mark.component';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { SearchFieldComponent } from '../../shared/ui/search-field.component';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { formatApiDate, parseApiDate } from '../../shared/util/date.util';
import { IntersectDirective } from '../../shared/util/intersect.directive';
import { IncomesList } from '../incomes/incomes.list';
import { IncomesStore } from '../incomes/incomes.store';
import {
  SpendingScheduleEditData,
  SpendingScheduleEditResult,
  SpendingScheduleEditSheet,
} from '../spending-schedules/spending-schedule-edit.sheet';
import { SpendingSchedulesList } from '../spending-schedules/spending-schedules.list';
import { SpendingSchedulesStore } from '../spending-schedules/spending-schedules.store';
import {
  SpendingCopyResult,
  SpendingEditResult,
  SpendingEditSheet,
  SpendingSheetData,
} from './spending-edit.sheet';
import {
  SpendingsFilterData,
  SpendingsFilterResult,
  SpendingsFilterSheet,
} from './spendings-filter.sheet';
import {
  EMPTY_SPENDINGS_FILTER,
  SpendingsFilter,
  SpendingsStore,
} from './spendings.store';

/** Пауза перед запросом, чтобы не дёргать сервер на каждую букву. */
const SEARCH_DEBOUNCE_MS = 350;

/** Разделы вкладки: собственный список трат, расписания и доходы. */
type SpendingsView = 'spendings' | 'schedules' | 'incomes';

@Component({
  selector: 'app-spendings-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [SpendingsStore, SpendingSchedulesStore, IncomesStore],
  imports: [
    PageHeaderComponent,
    EmptyStateComponent,
    IconComponent,
    IncomesList,
    IntersectDirective,
    MarkupSourceMarkComponent,
    MoneyPipe,
    SearchFieldComponent,
    SpendingSchedulesList,
  ],
  templateUrl: './spendings.page.html',
  styleUrl: './spendings.page.scss',
})
export class SpendingsPage implements OnDestroy {
  private readonly sheets = inject(SheetService);
  private readonly currencies = inject(CurrenciesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly scroll = inject(ScrollContainerService);
  private readonly injector = inject(Injector);

  protected readonly store = inject(SpendingsStore);
  private readonly schedulesStore = inject(SpendingSchedulesStore);
  protected readonly isSearchOpen = signal(false);
  protected readonly view = signal<SpendingsView>('spendings');
  protected readonly title = computed(() => (this.view() === 'incomes' ? 'Доходы' : 'Траты'));

  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Место в списке трат на момент ухода на другой сегмент.
   *
   * Сегмент переключает вложенные компоненты, поэтому длинный список
   * выгружается, высота содержимого падает и браузер зажимает прокрутку.
   */
  private spendingsOffset = 0;

  private readonly searchField = viewChild(SearchFieldComponent);

  /**
   * Началась ли работа страницы.
   *
   * Подписка на параметры адреса срабатывает синхронно уже при подписке, и
   * первый её проход обязан только положить фильтр в стор: список грузится
   * ниже одним запросом. Без этой отметки заход по ссылке с фильтром дал бы
   * две загрузки подряд.
   */
  private isStarted = false;

  constructor() {
    // Сегмент и фильтр живут в адресе: иначе системная кнопка «Назад» уводит
    // из приложения вместо возврата к прежней выборке, а ссылка на траты
    // категории не открывала бы их у себя.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.applyView(readView(params));
      this.applyFilter(readFilter(params));
    });

    this.isStarted = true;
    this.store.reload();
    this.store.loadTags();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
  }

  /**
   * Переключает раздел через адрес.
   *
   * Запись в историю намеренная, replaceUrl тут не годится: без такой записи
   * «Назад» закрыл бы приложение вместо возврата к предыдущему разделу.
   */
  protected setView(view: SpendingsView): void {
    if (view === this.view()) {
      return;
    }

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: view === 'spendings' ? null : view },
      queryParamsHandling: 'merge',
    });
  }

  private applyView(view: SpendingsView): void {
    const previous = this.view();
    if (view === previous) {
      return;
    }

    if (view === 'spendings') {
      this.view.set(view);
      afterNextRender(() => this.scroll.restore(this.spendingsOffset), {
        injector: this.injector,
      });

      return;
    }

    if (previous === 'spendings') {
      // Отложенный поиск относится к списку трат: после ухода запрашивать нечего.
      clearTimeout(this.searchTimer);
      this.spendingsOffset = this.scroll.offset;
    }

    this.view.set(view);
  }

  /**
   * Перечитывает список после появления новой траты.
   *
   * Сам список о новой записи не узнает. Прежнее место в списке после
   * перезагрузки бессмысленно: догруженные страницы сбрасываются.
   */
  protected onSpendingCreated(): void {
    this.spendingsOffset = 0;
    this.store.reload();
  }

  protected createSchedule(): void {
    this.sheets
      .openSheet<SpendingScheduleEditResult, SpendingScheduleEditData>(
        SpendingScheduleEditSheet,
        { schedule: null },
        { ariaLabel: 'Новое расписание' },
      )
      .closed.subscribe((result) => {
        if (result) {
          this.schedulesStore.addById(result.id);
        }
      });
  }

  protected toggleSearch(): void {
    const willOpen = !this.isSearchOpen();
    this.isSearchOpen.set(willOpen);

    if (!willOpen) {
      clearTimeout(this.searchTimer);
      this.store.setSearch('');
      return;
    }

    // Атрибут autofocus действует только на элементы, присутствующие при
    // разборе документа; поле поиска появляется по нажатию. Фокус ставится
    // здесь, а не по появлению элемента: возврат с сегмента расписаний
    // отрисовывает поле заново и поднимал бы клавиатуру без просьбы.
    afterNextRender(() => this.searchField()?.focus(), {
      injector: this.injector,
    });
  }

  protected onSearchInput(value: string): void {
    clearTimeout(this.searchTimer);

    // Пустой запрос применяется сразу: паузу здесь нечем оправдать - лишних
    // запросов она не экономит, - а после нажатия на крестик список замирал бы
    // на треть секунды со старой выборкой.
    if (value === '') {
      this.store.setSearch('');
      return;
    }

    this.searchTimer = setTimeout(
      () => this.store.setSearch(value),
      SEARCH_DEBOUNCE_MS,
    );
  }

  protected openFilter(): void {
    this.sheets
      .openSheet<SpendingsFilterResult, SpendingsFilterData>(
        SpendingsFilterSheet,
        {
          filter: this.store.filter(),
          withoutCategoryCount: this.store.withoutCategoryCount(),
        },
        { ariaLabel: 'Фильтр трат' },
      )
      .closed.subscribe((result) => {
        if (result) {
          this.writeFilter(result.filter);
        }
      });
  }

  /** Быстрый вход в очередь разбора: остальные условия при этом снимаются. */
  protected showWithoutCategories(): void {
    this.writeFilter({ ...EMPTY_SPENDINGS_FILTER, onlyWithoutCategories: true });
  }

  protected clearFilter(): void {
    this.writeFilter(EMPTY_SPENDINGS_FILTER);
  }

  /**
   * Кладёт фильтр в адрес; в стор его положит подписка на параметры.
   *
   * Так фильтр переживает перезагрузку страницы и снимается системной кнопкой
   * «Назад» - вместе с прочими шагами по адресу.
   */
  private writeFilter(filter: SpendingsFilter): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        withoutCategory: filter.onlyWithoutCategories ? '1' : null,
        categoryIds: filter.categoryIds.length > 0 ? [...filter.categoryIds] : null,
        tagIds: filter.tagIds.length > 0 ? [...filter.tagIds] : null,
        dateFrom: filter.dateFrom ? formatApiDate(filter.dateFrom) : null,
        dateTo: filter.dateTo ? formatApiDate(filter.dateTo) : null,
      },
      queryParamsHandling: 'merge',
    });
  }

  private applyFilter(filter: SpendingsFilter): void {
    if (this.isStarted && isSameFilter(filter, this.store.filter())) {
      return;
    }

    this.store.setFilter(filter);

    if (this.isStarted) {
      // Прежнее место в списке относится к прежней выборке: догруженные
      // страницы сбрасываются, и возвращаться некуда.
      this.spendingsOffset = 0;
      this.store.reload();
    }
  }

  protected currencyCode(currencyId: string): string {
    return this.currencies.codeOf(currencyId);
  }

  protected openSpending(spending: Spending): void {
    this.sheets
      .openSheet<SpendingEditResult, SpendingSheetData>(
        SpendingEditSheet,
        { spending, mode: 'edit' },
        { ariaLabel: 'Редактирование траты' },
      )
      .closed.subscribe((result) => {
        if (!result) {
          return;
        }

        if (result.kind === 'deleted') {
          this.store.removeLocally(result.id);
          return;
        }

        if (result.kind === 'copy') {
          // Карточка успела что-то применить на сервере (отказ от разметки или
          // часть оборвавшегося сохранения), и какие строки это задело, неизвестно.
          if (result.listChanged) {
            this.spendingsOffset = 0;
            this.store.reload();
          }

          this.openCopy(result.source);
          return;
        }

        // Каскад установки категории и отказ правят все траты описания сразу,
        // а не только открытую: на экране устаревает произвольное число строк,
        // и счётчик очереди по одной трате уже не досчитать.
        if (result.affectedOthers) {
          this.spendingsOffset = 0;
          this.store.reload();
          return;
        }

        this.store.replaceLocally(result.spending);
      });
  }

  /** Открывает форму новой траты с полями и разметкой образца. */
  private openCopy(source: Spending): void {
    this.sheets
      .openSheet<SpendingCopyResult, SpendingSheetData>(
        SpendingEditSheet,
        { spending: source, mode: 'copy' },
        { ariaLabel: 'Новая трата' },
      )
      .closed.subscribe((result) => {
        if (result) {
          this.onSpendingCreated();
        }
      });
  }

  protected retry(): void {
    this.store.reload();
  }

  protected loadMore(): void {
    this.store.loadMore();
  }
}

function readView(params: ParamMap): SpendingsView {
  const view = params.get('view');

  return view === 'schedules' || view === 'incomes' ? view : 'spendings';
}

/**
 * Читает фильтр из параметров адреса.
 *
 * Непонятная дата отбрасывается, а не роняет страницу: параметры правит и
 * человек руками, и ссылка из чужой переписки.
 */
function readFilter(params: ParamMap): SpendingsFilter {
  const categoryIds = params.getAll('categoryIds');
  const onlyWithoutCategories = params.get('withoutCategory') === '1';

  return {
    onlyWithoutCategories,
    // «Без категории» и выбор категорий несовместимы, и сервер такой запрос
    // отвергает: в адресе, набранном руками, оказаться вместе они могут.
    categoryIds: onlyWithoutCategories ? [] : categoryIds,
    tagIds: params.getAll('tagIds'),
    dateFrom: parseApiDate(params.get('dateFrom') ?? ''),
    dateTo: parseApiDate(params.get('dateTo') ?? ''),
  };
}

function isSameFilter(left: SpendingsFilter, right: SpendingsFilter): boolean {
  return (
    left.onlyWithoutCategories === right.onlyWithoutCategories &&
    isSameIds(left.categoryIds, right.categoryIds) &&
    isSameIds(left.tagIds, right.tagIds) &&
    isSameDate(left.dateFrom, right.dateFrom) &&
    isSameDate(left.dateTo, right.dateTo)
  );
}

/** Порядок значим: он же порядок параметров в адресе. */
function isSameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function isSameDate(left: Date | null, right: Date | null): boolean {
  return left === null || right === null
    ? left === right
    : left.getTime() === right.getTime();
}
