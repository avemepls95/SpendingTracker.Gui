import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { IconComponent } from '../../shared/ui/icon.component';
import { formatSignedAmount } from '../../shared/util/money.util';
import { SwipeToCloseDirective } from '../../shared/util/swipe-to-close.directive';

export interface BalanceMonthData {
  /** Название месяца в шапке, например «Март 2026». */
  readonly title: string;

  readonly incomeAmount: number;
  readonly spendingAmount: number;
  readonly netAmount: number;
  readonly currencyCode: string;
}

/** Доходы, расходы и итог месяца под столбцом диаграммы баланса. */
@Component({
  selector: 'app-balance-month',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, MoneyPipe, SwipeToCloseDirective],
  template: `
    <div class="sheet" appSwipeToClose (dismissed)="close()">
      <div class="sheet__grabber" aria-hidden="true"></div>

      <div class="sheet__header">
        <h2 class="sheet__title">{{ data.title }}</h2>
        <button type="button" class="icon-btn" aria-label="Закрыть" (click)="close()">
          <app-icon name="close" />
        </button>
      </div>

      <div class="sheet__body">
        <div class="panel panel--bordered">
          <div class="panel__row row">
            <span class="row__title">Доходы</span>
            <span class="row__amount amount">{{ data.incomeAmount | money }}</span>
          </div>
          <div class="panel__row row">
            <span class="row__title">Расходы</span>
            <span class="row__amount amount">{{ data.spendingAmount | money }}</span>
          </div>
          <div class="panel__row row row--total">
            <span class="row__title">Итог</span>
            <span
              class="row__amount amount"
              [class.row__amount--plus]="data.netAmount > 0"
              [class.row__amount--minus]="data.netAmount < 0"
            >
              {{ netText }}&nbsp;{{ data.currencyCode }}
            </span>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: `
    .row {
      gap: var(--sp-3);
      align-items: center;
    }

    .row__title {
      flex: 1;
      min-width: 0;
      color: var(--c-text-2);
    }

    .row__amount {
      font-variant-numeric: tabular-nums;
    }

    .row--total .row__title,
    .row--total .row__amount {
      font-weight: var(--fw-semibold);
      color: var(--c-text);
    }

    .row--total .row__amount--plus {
      color: var(--c-success);
    }

    .row--total .row__amount--minus {
      color: var(--c-danger);
    }
  `,
})
export class BalanceMonthSheet {
  protected readonly data = inject<BalanceMonthData>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<void>>(DialogRef);

  protected readonly netText = formatSignedAmount(this.data.netAmount);

  protected close(): void {
    this.dialogRef.close();
  }
}
