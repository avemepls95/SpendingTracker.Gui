import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { SheetService } from '../../core/ui/sheet.service';
import { Income } from '../../domain/models/models';
import { CurrenciesStore } from '../../domain/stores/currencies.store';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { IntersectDirective } from '../../shared/util/intersect.directive';
import { IncomeEditResult, IncomeEditSheet } from './income-edit.sheet';
import { IncomesStore } from './incomes.store';

@Component({
  selector: 'app-incomes-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyStateComponent, IntersectDirective, MoneyPipe],
  templateUrl: './incomes.list.html',
  styleUrl: './incomes.list.scss',
})
export class IncomesList {
  private readonly currencies = inject(CurrenciesStore);
  private readonly sheets = inject(SheetService);

  protected readonly store = inject(IncomesStore);

  constructor() {
    this.store.ensureLoaded();
  }

  protected openIncome(income: Income): void {
    this.sheets
      .openSheet<IncomeEditResult, Income>(IncomeEditSheet, income, {
        ariaLabel: 'Редактирование дохода',
      })
      .closed.subscribe((result) => {
        if (!result) {
          return;
        }

        if (result.kind === 'deleted') {
          this.store.removeLocally(result.id);
          return;
        }

        this.store.replaceLocally(result.income);
      });
  }

  protected currencyCode(currencyId: string): string {
    return this.currencies.codeOf(currencyId);
  }

  protected retry(): void {
    this.store.reload();
  }

  protected loadMore(): void {
    this.store.loadMore();
  }
}
