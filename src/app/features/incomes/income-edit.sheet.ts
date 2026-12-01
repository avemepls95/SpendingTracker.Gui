import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { TelegramService } from '../../core/telegram/telegram.service';
import { SheetService } from '../../core/ui/sheet.service';
import { ToastService } from '../../core/ui/toast.service';
import { IncomeApiService } from '../../domain/api/income-api.service';
import { Currency, Income } from '../../domain/models/models';
import { CurrenciesStore } from '../../domain/stores/currencies.store';
import { confirmAction } from '../../shared/ui/confirm.dialog';
import { CurrencyPickerData, CurrencyPickerSheet } from '../../shared/ui/currency-picker.sheet';
import { DateInputComponent, dateFieldError } from '../../shared/ui/date-input.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { formatApiDate, parseApiDate, parseCalendarDate } from '../../shared/util/date.util';
import { closeOnDismiss } from '../../shared/util/dismiss.util';
import { parseAmount } from '../../shared/util/money.util';
import { SwipeToCloseDirective } from '../../shared/util/swipe-to-close.directive';

export type IncomeEditResult =
  | { readonly kind: 'updated'; readonly income: Income }
  | { readonly kind: 'deleted'; readonly id: number };

/** Правка дохода: поля уходят на сервер одним запросом по кнопке «Сохранить». */
@Component({
  selector: 'app-income-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DateInputComponent, IconComponent, SwipeToCloseDirective],
  templateUrl: './income-edit.sheet.html',
})
export class IncomeEditSheet {
  private readonly original = inject<Income>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<IncomeEditResult>>(DialogRef);
  private readonly api = inject(IncomeApiService);
  private readonly sheets = inject(SheetService);
  private readonly telegram = inject(TelegramService);
  private readonly toast = inject(ToastService);
  private readonly currencies = inject(CurrenciesStore);

  protected readonly description = signal(this.original.description);
  protected readonly amountText = signal(String(this.original.amount));
  protected readonly currencyId = signal(this.original.currencyId);
  protected readonly dateText = signal(toFieldValue(this.original.date));

  protected readonly isSaving = signal(false);

  protected readonly amount = computed(() => parseAmount(this.amountText()));

  protected readonly currencyCode = computed(
    () => this.currencies.find(this.currencyId())?.code ?? 'Выбрать',
  );

  protected readonly descriptionError = computed(() =>
    this.description().trim() === '' ? 'Укажите описание' : null,
  );

  protected readonly amountError = computed(() => {
    const value = this.amount();
    if (value === null) {
      return 'Введите сумму числом';
    }

    return value === 0 ? 'Сумма не может быть нулевой' : null;
  });

  protected readonly dateError = computed(() => dateFieldError(this.dateText()));

  protected readonly canSave = computed(
    () =>
      !this.isSaving() &&
      this.descriptionError() === null &&
      this.amountError() === null &&
      this.dateError() === null &&
      this.currencyId() !== '',
  );

  constructor() {
    // Escape, клик мимо и системная «Назад» во время запроса тоже не закрывают лист.
    closeOnDismiss(this.dialogRef, () => this.close());
  }

  protected onDescription(event: Event): void {
    this.description.set((event.target as HTMLInputElement).value);
  }

  protected onAmount(event: Event): void {
    this.amountText.set((event.target as HTMLInputElement).value);
  }

  protected onDate(value: string): void {
    this.dateText.set(value);
  }

  protected pickCurrency(): void {
    this.sheets
      .openSheet<Currency, CurrencyPickerData>(
        CurrencyPickerSheet,
        { selectedId: this.currencyId() },
        { ariaLabel: 'Выбор валюты' },
      )
      .closed.subscribe((currency) => {
        if (currency) {
          this.currencyId.set(currency.id);
        }
      });
  }

  protected save(): void {
    const amount = this.amount();
    const date = parseApiDate(this.dateText());
    if (!this.canSave() || amount === null || !date) {
      return;
    }

    const updated: Income = {
      ...this.original,
      description: this.description().trim(),
      amount,
      currencyId: this.currencyId(),
      date: formatApiDate(date),
    };

    // Менять нечего: сообщать о сохранении, которого не было, незачем.
    if (!isChanged(updated, this.original)) {
      this.dialogRef.close();
      return;
    }

    this.isSaving.set(true);
    this.api
      .updateIncome({
        id: updated.id,
        amount: updated.amount,
        currencyId: updated.currencyId,
        date,
        description: updated.description,
      })
      .subscribe({
        next: () => {
          this.telegram.notify('success');
          this.toast.success('Доход сохранён');
          this.dialogRef.close({ kind: 'updated', income: updated });
        },
        // Об отказе сервера сообщает перехватчик, лист остаётся открытым с правками.
        error: () => this.isSaving.set(false),
      });
  }

  protected async remove(): Promise<void> {
    const confirmed = await confirmAction(this.sheets, this.telegram, {
      title: 'Удалить доход?',
      message: `«${this.original.description}» исчезнет из списка и аналитики. Отменить это нельзя.`,
      confirmLabel: 'Удалить',
      destructive: true,
    });

    if (!confirmed) {
      return;
    }

    this.isSaving.set(true);
    this.api.deleteIncome(this.original.id).subscribe({
      next: () => {
        this.telegram.notify('success');
        this.dialogRef.close({ kind: 'deleted', id: this.original.id });
      },
      error: () => this.isSaving.set(false),
    });
  }

  protected close(): void {
    // Закрытие поверх незавершённого запроса оставило бы список со старой
    // записью, а запрос всё равно дошёл бы до сервера.
    if (this.isSaving()) {
      return;
    }

    this.dialogRef.close();
  }
}

function isChanged(updated: Income, original: Income): boolean {
  return (
    updated.description !== original.description ||
    updated.amount !== original.amount ||
    updated.currencyId !== original.currencyId ||
    updated.date !== toFieldValue(original.date)
  );
}

/** Значение поля даты: dd.MM.yyyy, тот же вид, в котором дату шлёт и принимает сервер. */
function toFieldValue(value: string): string {
  const date = parseCalendarDate(value);
  return date ? formatApiDate(date) : '';
}
