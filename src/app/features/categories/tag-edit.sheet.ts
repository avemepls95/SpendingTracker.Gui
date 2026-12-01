import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { SheetService } from '../../core/ui/sheet.service';
import { TelegramService } from '../../core/telegram/telegram.service';
import { ToastService } from '../../core/ui/toast.service';
import { SpendingApiService } from '../../domain/api/spending-api.service';
import { flagImageUrl } from '../../domain/currency/flag.util';
import { Currency, Tag } from '../../domain/models/models';
import { CurrenciesStore } from '../../domain/stores/currencies.store';
import { confirmAction } from '../../shared/ui/confirm.dialog';
import { CurrencyPickerData, CurrencyPickerSheet } from '../../shared/ui/currency-picker.sheet';
import { IconComponent } from '../../shared/ui/icon.component';
import { TagPickerData, TagPickerResult, TagPickerSheet } from '../../shared/ui/tag-picker.sheet';
import { HideOnErrorDirective } from '../../shared/util/hide-on-error.directive';
import { SwipeToCloseDirective } from '../../shared/util/swipe-to-close.directive';
import { normalizeGroupTitle } from '../../shared/util/tag-group.util';
import { MarkupGuideData, MarkupGuideSheet } from '../help/markup-guide.sheet';

/** tags - все теги владельца: из них выбирается родитель и берётся его название. */
export type TagEditData =
  | { readonly mode: 'create'; readonly tags: readonly Tag[] }
  | { readonly mode: 'edit'; readonly tag: Tag; readonly tags: readonly Tag[] };

export type TagEditResult = { readonly kind: 'changed' };

@Component({
  selector: 'app-tag-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SwipeToCloseDirective, HideOnErrorDirective],
  templateUrl: './tag-edit.sheet.html',
  styleUrl: './tag-edit.sheet.scss',
})
export class TagEditSheet {
  private readonly data = inject<TagEditData>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<TagEditResult>>(DialogRef);
  private readonly api = inject(SpendingApiService);
  private readonly sheets = inject(SheetService);
  private readonly telegram = inject(TelegramService);
  private readonly toast = inject(ToastService);
  private readonly currencies = inject(CurrenciesStore);

  private readonly existing = this.data.mode === 'edit' ? this.data.tag : null;

  protected readonly isEdit = this.existing !== null;

  /** Системный тег открывается только для просмотра, потому что сервер отклоняет его правку и удаление. */
  protected readonly isSystem = (this.existing?.systemKind ?? null) !== null;

  protected readonly title = this.isEdit ? 'Тег' : 'Новый тег';

  /**
   * Все группы владельца, а не заранее известный набор.
   *
   * Список приходит с сервера: захардкоженные подсказки не знали ни о группах,
   * заведённых свободным вводом в этом же поле, ни о заведённых пустыми.
   */
  protected readonly groupSuggestions = signal<readonly string[]>([]);

  protected readonly name = signal(this.existing?.title ?? '');
  protected readonly group = signal(this.existing?.group ?? '');
  protected readonly isSaving = signal(false);

  /** Новый тег заводится без переноса: цена ошибочного переноса выше. */
  protected readonly spreads = signal(this.existing?.spreadsByDescription ?? false);

  protected readonly currencyIds = signal<readonly string[]>(this.existing?.currencyIds ?? []);

  protected readonly parentId = signal<string | null>(this.existing?.parentId ?? null);

  protected readonly parentTitle = computed(() => {
    const parentId = this.parentId();

    return this.data.tags.find((tag) => tag.id === parentId)?.title ?? null;
  });

  /**
   * Выбранные валюты в виде для показа.
   *
   * Справочник приходит асинхронно: пока его нет, чипы не рисуются, а набор
   * идентификаторов уже на месте и сохранится без потерь.
   */
  protected readonly selectedCurrencies = computed(() =>
    this.currencyIds()
      .map((id) => this.currencies.find(id))
      .filter((currency): currency is Currency => currency !== null),
  );

  protected readonly nameError = computed(() =>
    this.name().trim() === '' ? 'Укажите название' : null,
  );

  protected readonly canSave = computed(
    () => !this.isSaving() && this.nameError() === null,
  );

  constructor() {
    this.loadGroups();
    this.currencies.load();
  }

  /**
   * Подсвечивает выбранную подсказку.
   *
   * Регистр не учитывается: группу можно ввести и руками, и написание «место»
   * рядом с чипом «Место» - та же самая группа, а не отсутствие выбора.
   */
  protected isGroupPicked(value: string): boolean {
    return normalizeGroupTitle(this.group()) === normalizeGroupTitle(value);
  }

  protected onName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  protected onGroup(event: Event): void {
    this.group.set((event.target as HTMLInputElement).value);
  }

  protected onSpreads(event: Event): void {
    this.spreads.set((event.target as HTMLInputElement).checked);
  }

  protected flagUrl(currency: Currency): string | null {
    return flagImageUrl(currency.flagEmojiCode);
  }

  protected pickCurrency(): void {
    this.sheets
      .openSheet<Currency, CurrencyPickerData>(
        CurrencyPickerSheet,
        // Лист добавляет по одной валюте, отмечать в нём выбранную нечего.
        { selectedId: '' },
        { ariaLabel: 'Выбор валюты' },
      )
      .closed.subscribe((currency) => {
        if (currency && !this.currencyIds().includes(currency.id)) {
          this.currencyIds.update((ids) => [...ids, currency.id]);
        }
      });
  }

  protected removeCurrency(id: string): void {
    this.currencyIds.update((ids) => ids.filter((current) => current !== id));
  }

  /** Сам тег и вложенные в него родителем стать не могут: получился бы цикл. */
  protected pickParent(): void {
    const excludedIds = this.existing
      ? [this.existing.id, ...descendantIds(this.data.tags, this.existing.id)]
      : [];

    this.sheets
      .openSheet<TagPickerResult, TagPickerData>(
        TagPickerSheet,
        { excludedIds, allowCreate: false },
        { ariaLabel: 'Тег, в который входит этот' },
      )
      .closed.subscribe((result) => {
        if (result?.kind === 'existing') {
          this.parentId.set(result.tag.id);
        }
      });
  }

  protected clearParent(): void {
    this.parentId.set(null);
  }

  protected openGuide(): void {
    this.sheets.openSheet<void, MarkupGuideData>(
      MarkupGuideSheet,
      { section: 'tags' },
      { ariaLabel: 'Как размечать траты' },
    );
  }

  protected pickGroup(value: string): void {
    // Повторное нажатие снимает группу: иначе выбранную подсказку пришлось бы
    // стирать вручную из поля.
    this.group.set(this.isGroupPicked(value) ? '' : value);
  }

  /**
   * Название группы в том написании, в каком группа уже существует.
   *
   * Введённое руками «место» - та же группа, что и «Место»: так на неё смотрят
   * и сервер, и лист управления группами. Если оставить написание как есть, в
   * списке тегов появится вторая секция с тем же названием, отличающимся
   * регистром, - визуальный дубликат, которого человек не заводил.
   */
  private pickedGroupTitle(): string | null {
    const group = this.group().trim();

    if (group === '') {
      return null;
    }

    const existing = this.groupSuggestions().find(
      (suggestion) => normalizeGroupTitle(suggestion) === normalizeGroupTitle(group),
    );

    return existing ?? group;
  }

  /**
   * Загружает список групп для подсказок.
   *
   * Ошибка гасится: подсказки - удобство, и без них группу всё ещё можно
   * ввести руками, а полем правки тега это не повод рушить весь лист.
   */
  private loadGroups(): void {
    this.api.getTagGroups().subscribe({
      next: (groups) => this.groupSuggestions.set(groups.map((group) => group.title)),
    });
  }

  protected save(): void {
    if (!this.canSave()) {
      return;
    }

    this.isSaving.set(true);

    const title = this.name().trim();
    const group = this.pickedGroupTitle();

    const spreadsByDescription = this.spreads();
    const currencyIds = this.currencyIds();
    const parentId = this.parentId();

    const request = this.existing
      ? this.api.updateTag({
          id: this.existing.id,
          title,
          group,
          spreadsByDescription,
          currencyIds,
          parentId,
        })
      : this.api.createTag(title, group, spreadsByDescription, currencyIds, parentId);

    request.subscribe({
      next: () => {
        this.telegram.notify('success');
        this.toast.success(this.isEdit ? 'Тег сохранён' : 'Тег создан');
        this.dialogRef.close({ kind: 'changed' });
      },
      error: () => this.isSaving.set(false),
    });
  }

  protected async remove(): Promise<void> {
    const tag = this.existing;
    if (!tag) {
      return;
    }

    const confirmed = await confirmAction(this.sheets, this.telegram, {
      title: 'Удалить тег?',
      message: `«${tag.title}» исчезнет со всех трат и категорий. Сами траты останутся.`,
      confirmLabel: 'Удалить',
      destructive: true,
    });

    if (!confirmed) {
      return;
    }

    this.isSaving.set(true);
    this.api.deleteTag(tag.id).subscribe({
      next: () => {
        this.telegram.notify('success');
        this.dialogRef.close({ kind: 'changed' });
      },
      error: () => this.isSaving.set(false),
    });
  }

  protected close(): void {
    this.dialogRef.close();
  }
}

/** Все теги, вложенные в rootId на любой глубине. */
function descendantIds(tags: readonly Tag[], rootId: string): string[] {
  const result: string[] = [];
  const pending = [rootId];

  while (pending.length > 0) {
    const parentId = pending.pop();

    for (const tag of tags) {
      if (tag.parentId === parentId && !result.includes(tag.id)) {
        result.push(tag.id);
        pending.push(tag.id);
      }
    }
  }

  return result;
}
