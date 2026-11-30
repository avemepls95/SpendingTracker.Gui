import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TelegramService } from '../../core/telegram/telegram.service';
import { SheetService } from '../../core/ui/sheet.service';
import { ToastService } from '../../core/ui/toast.service';
import { SpendingApiService } from '../../domain/api/spending-api.service';
import { AccountListItem, AccountsSummary } from '../../domain/models/models';
import { CurrenciesStore } from '../../domain/stores/currencies.store';
import { UserSettingsStore } from '../../domain/stores/user-settings.store';
import { confirmAction } from '../../shared/ui/confirm.dialog';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { formatMomentLabel } from '../../shared/util/date.util';
import { ACCOUNT_TYPE_ICONS, IconComponent, IconName } from '../../shared/ui/icon.component';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { AccountEditData, AccountEditResult, AccountEditSheet } from './account-edit.sheet';

type Status = 'loading' | 'ready' | 'error' | 'no-currency';

@Component({
  selector: 'app-accounts-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeaderComponent, EmptyStateComponent, IconComponent, MoneyPipe, RouterLink],
  templateUrl: './accounts.page.html',
  styleUrl: './accounts.page.scss',
})
export class AccountsPage {
  private readonly api = inject(SpendingApiService);
  private readonly sheets = inject(SheetService);
  private readonly settings = inject(UserSettingsStore);
  private readonly currencies = inject(CurrenciesStore);
  private readonly telegram = inject(TelegramService);
  private readonly toast = inject(ToastService);

  protected readonly status = signal<Status>('loading');
  protected readonly summary = signal<AccountsSummary | null>(null);
  protected readonly isSnapshotBusy = signal(false);

  protected readonly snapshotStatus = computed(() => {
    const date = this.summary()?.lastSnapshotDate;

    return date ? `Зафиксировано ${formatMomentLabel(date)}` : 'Суммы ещё не зафиксированы';
  });

  /** Отсекает ответ на устаревший запрос: валюту сводки можно сменить дважды подряд. */
  private generation = 0;

  protected readonly viewCurrencyCode = computed(() =>
    this.currencies.codeOf(this.settings.viewCurrencyId()),
  );

  protected readonly isEmpty = computed(
    () => this.status() === 'ready' && (this.summary()?.accounts.length ?? 0) === 0,
  );

  constructor() {
    // Перезагрузка при смене валюты отображения. Прежний экран связывал
    // настройки и справочник через zip(): второе значение до него уже не
    // доходило, и суммы обновлялись только после перезагрузки страницы.
    effect(() => {
      const currencyId = this.settings.viewCurrencyId();
      if (currencyId) {
        this.load(currencyId);
        return;
      }

      // Настройки пришли, но валюта не выбрана - это не загрузка, а
      // состояние, из которого пользователь должен выйти сам.
      if (this.settings.isLoaded()) {
        this.status.set('no-currency');
      }
    });
  }

  protected iconFor(type: AccountListItem['type']): IconName {
    return ACCOUNT_TYPE_ICONS[type];
  }

  protected currencyCode(currencyId: string): string {
    return this.currencies.codeOf(currencyId);
  }

  /** Сумма показывается второй строкой, только если счёт ведётся в другой валюте. */
  protected needsConversion(account: AccountListItem): boolean {
    return account.originalCurrencyId !== this.settings.viewCurrencyId();
  }

  protected create(): void {
    this.openSheet({ mode: 'create' });
  }

  protected edit(account: AccountListItem): void {
    this.openSheet({
      mode: 'edit',
      account: {
        id: account.id,
        name: account.name,
        type: account.type,
        currencyId: account.originalCurrencyId,
        amount: account.originalCurrencyAmount,
      },
    });
  }

  protected retry(): void {
    const currencyId = this.settings.viewCurrencyId();
    if (currencyId) {
      this.load(currencyId);
      return;
    }

    // Валюты нет, потому что не удалось прочитать настройки: повторяем
    // именно этот запрос, иначе кнопка не делает ничего.
    this.status.set('loading');
    this.settings.reload();
  }

  protected takeSnapshot(): void {
    // Без zone.js [disabled] применяется только при следующей перерисовке, поэтому
    // повторное нажатие отсекается здесь.
    if (this.isSnapshotBusy()) {
      return;
    }

    this.isSnapshotBusy.set(true);
    this.api.createBalanceSnapshot().subscribe({
      next: () => {
        this.isSnapshotBusy.set(false);
        this.telegram.notify('success');
        this.toast.success('Суммы зафиксированы');
        this.retry();
      },
      error: () => this.isSnapshotBusy.set(false),
    });
  }

  protected async deleteSnapshot(date: Date): Promise<void> {
    if (this.isSnapshotBusy()) {
      return;
    }

    const confirmed = await confirmAction(this.sheets, this.telegram, {
      title: 'Удалить фиксацию?',
      message: `Фиксация ${formatMomentLabel(date)} пропадёт из линии денег в аналитике.`,
      confirmLabel: 'Удалить',
      destructive: true,
    });

    if (!confirmed) {
      return;
    }

    this.isSnapshotBusy.set(true);
    this.api.deleteLastBalanceSnapshot().subscribe({
      next: () => {
        this.isSnapshotBusy.set(false);
        this.telegram.notify('success');
        this.retry();
      },
      error: () => this.isSnapshotBusy.set(false),
    });
  }

  private openSheet(data: AccountEditData): void {
    this.sheets
      .openSheet<AccountEditResult, AccountEditData>(AccountEditSheet, data, {
        ariaLabel: data.mode === 'create' ? 'Новый счёт' : 'Редактирование счёта',
      })
      .closed.subscribe((result) => {
        // Закрытие по Escape или клику мимо возвращает undefined. Прежний код
        // сразу читал result.action и падал на этом.
        if (result?.kind === 'changed') {
          this.retry();
        }
      });
  }

  private load(currencyId: string): void {
    this.status.set('loading');

    const generation = ++this.generation;
    const isStale = (): boolean => generation !== this.generation;

    this.api.getAccounts(currencyId).subscribe({
      next: (summary) => {
        if (isStale()) {
          return;
        }

        this.summary.set({
          ...summary,
          accounts: [...summary.accounts].sort(
            (left, right) => right.targetCurrencyAmount - left.targetCurrencyAmount,
          ),
        });
        this.status.set('ready');
      },
      error: () => {
        if (!isStale()) {
          this.status.set('error');
        }
      },
    });
  }
}
