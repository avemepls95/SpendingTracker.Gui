import { Injectable, computed, inject, signal } from '@angular/core';

import { IncomeApiService } from '../../domain/api/income-api.service';
import { Income } from '../../domain/models/models';
import { DayGroup, groupByDay } from '../../shared/util/day-groups.util';

/** Сколько записей запрашивается за раз. */
const PAGE_SIZE = 25;

type ListStatus = 'loading' | 'ready' | 'error';

/** Список доходов: загрузка и постраничная догрузка. */
@Injectable()
export class IncomesStore {
  private readonly api = inject(IncomeApiService);

  private readonly items = signal<readonly Income[]>([]);
  private readonly statusSignal = signal<ListStatus>('loading');
  private readonly loadingMoreSignal = signal(false);
  private readonly hasMoreSignal = signal(false);

  /**
   * Номер поколения запроса: ответ на отменённую загрузку не должен
   * перетирать актуальный список.
   */
  private generation = 0;

  /** Запрос уже отправлен: повторно грузить список при возврате незачем. */
  private requested = false;

  readonly status = this.statusSignal.asReadonly();
  readonly hasMore = this.hasMoreSignal.asReadonly();

  readonly isEmpty = computed(
    () => this.statusSignal() === 'ready' && this.items().length === 0,
  );

  /** Доходы, сгруппированные по дням, в порядке прихода от сервера. */
  readonly groups = computed<readonly DayGroup<Income>[]>(() => groupByDay(this.items()));

  /**
   * Загружает список, если готовых данных ещё нет.
   *
   * Компонент списка живёт под @if сегмента и пересоздаётся при каждом
   * переключении, а стор объявлен на уровне страницы и переключение переживает.
   */
  ensureLoaded(): void {
    if (!this.requested) {
      this.reload();
    }
  }

  reload(): void {
    this.requested = true;
    this.statusSignal.set('loading');
    this.fetch(0, (page) => this.items.set(page));
  }

  loadMore(): void {
    if (this.loadingMoreSignal() || !this.hasMoreSignal() || this.statusSignal() !== 'ready') {
      return;
    }

    this.loadingMoreSignal.set(true);
    this.fetch(this.items().length, (page) => {
      this.items.update((current) => [...current, ...page]);
    });
  }

  /** Заменяет доход по идентификатору, сохраняя позицию в списке. */
  replaceLocally(income: Income): void {
    this.items.update((current) =>
      current.map((item) => (item.id === income.id ? income : item)),
    );
  }

  removeLocally(id: number): void {
    this.items.update((current) => current.filter((item) => item.id !== id));
  }

  private fetch(offset: number, apply: (page: readonly Income[]) => void): void {
    const generation = ++this.generation;
    const isStale = (): boolean => generation !== this.generation;

    this.api.getIncomes(offset, PAGE_SIZE).subscribe({
      next: (page) => {
        if (isStale()) {
          return;
        }

        apply(page);
        // Полная страница означает, что на сервере может быть продолжение.
        this.hasMoreSignal.set(page.length === PAGE_SIZE);
        this.statusSignal.set('ready');
        this.loadingMoreSignal.set(false);
      },
      error: () => {
        if (isStale()) {
          return;
        }

        if (offset === 0) {
          // Снимаем отметку запроса, чтобы возврат на сегмент попробовал снова,
          // а не показывал ошибку до перезагрузки страницы.
          this.requested = false;
          this.statusSignal.set('error');
        }

        this.loadingMoreSignal.set(false);
      },
    });
  }
}
