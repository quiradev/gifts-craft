import type { TranslationKey } from '../i18n';

/**
 * The categories the form suggests, and the one predicate the list filters with.
 *
 * `category` is free text in the data model — the rules accept any string and every list carries
 * whatever its owner typed — so this is a **shortlist of chips**, not an enum: tapping one writes
 * its label into the same field a person can still edit by hand, and a wish saved before the chips
 * existed keeps working untouched. The trade is deliberate: the stored value is the label the
 * person saw ("Hogar", "Home"), so a list written in Spanish filters with Spanish chips and one
 * written in English with English ones. That is what a group that speaks one language expects; a
 * stable key per category would have to be migrated, displayed through a lookup, and would make a
 * hand-typed "home" indistinguishable from the key.
 *
 * They are ordered like a site's menu: the things people actually ask for, everyday first.
 */
export const SUGGESTED_CATEGORIES = [
  'home',
  'tech',
  'clothing',
  'beauty',
  'health',
  'books',
  'kitchen',
  'sport',
  'travel',
  'music',
  'toys',
  'pets',
  'garden',
  'car',
  'work',
  'other',
] as const;

export type SuggestedCategory = (typeof SUGGESTED_CATEGORIES)[number];

/** The catalogue key of a suggestion. Total on purpose: the union and `en`/`es` must agree. */
export function categoryLabelKey(category: SuggestedCategory): TranslationKey {
  return `wishCategory.${category}`;
}

/**
 * Whether a wish survives a category filter. `null` means "no filter" and keeps everything —
 * including the items nobody categorised, which is most of them on the day the group is created.
 */
export function inCategory(wish: { category: string | null }, category: string | null): boolean {
  if (category === null) return true;
  return (wish.category ?? '').trim() === category;
}
