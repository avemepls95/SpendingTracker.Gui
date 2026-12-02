import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { TelegramService } from '../../core/telegram/telegram.service';
import { SheetService } from '../../core/ui/sheet.service';
import { ToastService } from '../../core/ui/toast.service';
import { IncomeNotificationWordsApiService } from '../../domain/api/income-notification-words-api.service';
import { confirmAction } from '../../shared/ui/confirm.dialog';

/** Списки слов для разбора уведомлений банка. */
@Component({
  selector: 'app-income-notification-words',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './income-notification-words.component.html',
  styleUrl: './income-notification-words.component.scss',
})
export class IncomeNotificationWordsComponent {
  private readonly api = inject(IncomeNotificationWordsApiService);
  private readonly sheets = inject(SheetService);
  private readonly telegram = inject(TelegramService);
  private readonly toast = inject(ToastService);

  protected readonly state = signal<'loading' | 'failed' | 'ready'>('loading');
  /** Идёт сохранение или возврат слов. Лист в это время не закрывается. */
  readonly isBusy = signal(false);

  protected readonly stopText = signal('');
  protected readonly balanceText = signal('');

  private readonly savedStopText = signal('');
  private readonly savedBalanceText = signal('');

  protected readonly isChanged = computed(
    () =>
      this.stopText() !== this.savedStopText() ||
      this.balanceText() !== this.savedBalanceText(),
  );

  constructor() {
    this.load();
  }

  protected load(): void {
    // Показанные поля на время перечитывания остаются, чтобы лист не прыгал.
    if (this.state() !== 'ready') {
      this.state.set('loading');
    }

    this.api.getWords().subscribe({
      next: (words) => {
        this.setSaved(words.stopWords.join('\n'), words.balanceWords.join('\n'));
        this.state.set('ready');
      },
      // Об отказе сервера сообщает перехватчик.
      error: () => this.state.set('failed'),
    });
  }

  protected onStopText(event: Event): void {
    this.stopText.set((event.target as HTMLTextAreaElement).value);
  }

  protected onBalanceText(event: Event): void {
    this.balanceText.set((event.target as HTMLTextAreaElement).value);
  }

  protected save(): void {
    const stopWords = parseWords(this.stopText());
    const balanceWords = parseWords(this.balanceText());

    this.isBusy.set(true);
    this.api.updateWords({ stopWords, balanceWords }).subscribe({
      next: () => {
        this.setSaved(stopWords.join('\n'), balanceWords.join('\n'));
        this.isBusy.set(false);
        this.telegram.notify('success');
        this.toast.success('Слова сохранены');
      },
      error: () => this.isBusy.set(false),
    });
  }

  protected async reset(): Promise<void> {
    const confirmed = await confirmAction(this.sheets, this.telegram, {
      title: 'Вернуть исходные слова?',
      message: 'Ваши изменения в обоих списках пропадут.',
      confirmLabel: 'Вернуть',
      destructive: true,
    });

    if (!confirmed) {
      return;
    }

    this.isBusy.set(true);
    this.api.resetWords().subscribe({
      next: () => {
        this.isBusy.set(false);
        this.telegram.notify('success');
        this.load();
      },
      // Сервер мог успеть вернуть слова до сбоя, поэтому списки перечитываются.
      error: () => {
        this.isBusy.set(false);
        this.load();
      },
    });
  }

  private setSaved(stopText: string, balanceText: string): void {
    this.stopText.set(stopText);
    this.balanceText.set(balanceText);
    this.savedStopText.set(stopText);
    this.savedBalanceText.set(balanceText);
  }
}

/** Слова по одному в строке. Пустые и повторные отбрасывает и сервер. */
function parseWords(text: string): string[] {
  const words = new Map<string, string>();
  for (const line of text.split('\n')) {
    const word = line.trim();
    if (word !== '' && !words.has(word.toLowerCase())) {
      words.set(word.toLowerCase(), word);
    }
  }

  return [...words.values()];
}
