import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';

import { environment } from '../../../environments/environment';
import { TelegramService } from '../../core/telegram/telegram.service';
import { SheetService } from '../../core/ui/sheet.service';
import { ToastService } from '../../core/ui/toast.service';
import { AutomationTokenApiService } from '../../domain/api/automation-token-api.service';
import { confirmAction } from '../../shared/ui/confirm.dialog';
import { IconComponent } from '../../shared/ui/icon.component';
import { closeOnDismiss } from '../../shared/util/dismiss.util';
import { SwipeToCloseDirective } from '../../shared/util/swipe-to-close.directive';
import { IncomeNotificationWordsComponent } from './income-notification-words.component';

/** Токен для команд iPhone и инструкция по настройке команды. */
@Component({
  selector: 'app-income-notifications-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, IncomeNotificationWordsComponent, SwipeToCloseDirective],
  templateUrl: './income-notifications.sheet.html',
  styleUrl: './income-notifications.sheet.scss',
})
export class IncomeNotificationsSheet {
  private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
  private readonly api = inject(AutomationTokenApiService);
  private readonly sheets = inject(SheetService);
  private readonly telegram = inject(TelegramService);
  private readonly toast = inject(ToastService);

  /** Адрес для команды. В проде spendingApi относительный, а команде нужен полный. */
  protected readonly endpointUrl = new URL(
    `${environment.spendingApi}v1/automation/income`,
    location.origin,
  ).toString();

  protected readonly headerName = 'X-Automation-Token';

  /** Поле, которое есть только в ответе о записанном доходе. */
  protected readonly successWord = 'currencyCode';

  private readonly words = viewChild(IncomeNotificationWordsComponent);

  /** День создания токена; null - токена нет, undefined - ещё не загружено. */
  protected readonly createdDate = signal<string | null | undefined>(undefined);

  /** Только что созданный токен. Сервер отдаёт его один раз. */
  protected readonly newToken = signal<string | null>(null);

  protected readonly isBusy = signal(false);

  /** Статус токена не загрузился, создавать и отзывать токен нельзя. */
  protected readonly loadFailed = signal(false);

  constructor() {
    closeOnDismiss(this.dialogRef, () => this.close());
    this.load();
  }

  protected load(): void {
    this.loadFailed.set(false);
    this.api.getTokenInfo().subscribe({
      next: (info) => this.createdDate.set(info.createdDate),
      // Об отказе сервера сообщает перехватчик.
      error: () => this.loadFailed.set(true),
    });
  }

  protected async create(): Promise<void> {
    if (this.createdDate()) {
      const confirmed = await confirmAction(this.sheets, this.telegram, {
        title: 'Заменить токен?',
        message: 'Команды со старым токеном перестанут записывать доходы.',
        confirmLabel: 'Заменить',
        destructive: true,
      });

      if (!confirmed) {
        return;
      }
    }

    this.isBusy.set(true);
    this.api.createToken().subscribe({
      next: (token) => {
        this.newToken.set(token);
        this.isBusy.set(false);
        // День создания сервер считает в поясе владельца, поэтому он читается с сервера.
        this.createdDate.set(undefined);
        this.load();
        this.telegram.notify('success');
      },
      // Об отказе сервера сообщает перехватчик.
      error: () => this.reloadAfterFailure(),
    });
  }

  protected async revoke(): Promise<void> {
    const confirmed = await confirmAction(this.sheets, this.telegram, {
      title: 'Отозвать токен?',
      message: 'Команды с этим токеном перестанут записывать доходы.',
      confirmLabel: 'Отозвать',
      destructive: true,
    });

    if (!confirmed) {
      return;
    }

    this.isBusy.set(true);
    this.api.revokeToken().subscribe({
      next: () => {
        this.newToken.set(null);
        this.createdDate.set(null);
        this.isBusy.set(false);
        this.telegram.notify('success');
      },
      error: () => this.reloadAfterFailure(),
    });
  }

  /** Сервер мог успеть сменить токен до сбоя, поэтому состояние перечитывается. */
  private reloadAfterFailure(): void {
    this.newToken.set(null);
    this.createdDate.set(undefined);
    this.isBusy.set(false);
    this.load();
  }

  protected copy(text: string): void {
    navigator.clipboard.writeText(text).then(
      () => this.toast.success('Скопировано'),
      () => this.toast.error('Не удалось скопировать'),
    );
  }

  protected close(): void {
    if (!this.isBusy() && !this.words()?.isBusy()) {
      this.dialogRef.close();
    }
  }
}
