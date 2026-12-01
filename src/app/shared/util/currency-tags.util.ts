import { Tag } from '../../domain/models/models';

/**
 * Теги, которые трата получает от своей валюты.
 *
 * Тег, стоящий на трате и собственной связью, сюда не попадает: его
 * показывают как собственный. Не попадают сюда и снятые с траты теги.
 */
export function currencyTagsOf(
  allTags: readonly Tag[],
  currencyId: string,
  ownTagIds: readonly string[],
  excludedTagIds: readonly string[],
): readonly Tag[] {
  return allTags.filter(
    (tag) =>
      tag.currencyIds.includes(currencyId) &&
      !ownTagIds.includes(tag.id) &&
      !excludedTagIds.includes(tag.id),
  );
}
