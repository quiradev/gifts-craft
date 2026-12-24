import type { IconName } from '../components/Icon';

/**
 * The picture of a wish when it is not a photo: an emoji or a Material icon.
 *
 * Why this exists: a list of six gifts with six real photos is the exception, not the rule — most
 * items are typed in by hand or pasted from a store that answers with nothing, and a card showing
 * "SE" (the first two letters of *setas*) does not identify anything. One glyph does, at 80 px, in
 * the card's corner and in the list's row alike, and it is a decision the person can make in one
 * tap instead of hunting for a picture of the thing.
 *
 * Where it lives: **not** a new field. `imageUrl` already carries a sentinel (`'media'`, when the
 * picture is a file under the wish), the rules already accept any string there on create *and*
 * update (`firestore.rules`, the `changedKeys().hasOnly([... 'imageUrl' ...])` whitelist), and a
 * new key would need a rules release, a migration and a second reader for the same question. So a
 * symbol is one more meaning of the same field, with a prefix that cannot be mistaken for a URL:
 *
 *   `emoji:🎁`      one emoji
 *   `icon:card_giftcard`   one Material Icons name
 *
 * `wishImageSrc()` answers `null` for both — they are not URLs, and an `<img src="emoji:🎁">` is a
 * broken image icon — and `WishThumb` paints the glyph instead. An unknown icon name is treated as
 * no symbol at all: the font is a ligature font, so a name that is not in it paints the *word*.
 */

/** What a symbol can be. `value` is an emoji character or a Material Icons name. */
export type WishSymbol =
  | { kind: 'emoji'; value: string }
  | { kind: 'icon'; value: IconName };

const EMOJI_PREFIX = 'emoji:';
const ICON_PREFIX = 'icon:';

/**
 * The emoji the picker offers, in the order it paints them: the everyday ones a wish list is made
 * of. Any other emoji already written into a wish keeps working (see `parseWishSymbol`) — this is
 * the shortlist, not the vocabulary. All of them are long-established Unicode (6.0–11.0, i.e. every
 * phone sold since 2018) so the square does not depend on a system font update to show something.
 */
export const EMOJI_CHOICES = [
  '🎁',
  '❤️',
  '🎮',
  '📚',
  '👟',
  '🎧',
  '☕',
  '🏠',
  '💄',
  '✈️',
  '🧸',
  '🍽️',
  '🚲',
  '📱',
  '🌱',
  '🎨',
  '🎬',
  '🎵',
  '⚽',
  '🏋️',
  '🐾',
  '🧦',
  '🍫',
  '🛋️',
] as const;

/**
 * The icons the picker offers. Typed as `IconName`, so a name that is not in `ICONS` fails at
 * compile time — and the font is what really decides: an icon name only paints if the
 * `@fontsource/material-icons` woff2 carries its ligature (measured in Chromium, not assumed; a
 * name from Material **Symbols** paints as a word at 384 px).
 */
export const ICON_CHOICES: readonly IconName[] = [
  'card_giftcard',
  'home',
  'spa',
  'flight',
  'checkroom',
  'menu_book',
  'headphones',
  'sports_esports',
  'pets',
  'restaurant',
  'local_cafe',
  'devices',
  'watch',
  'fitness_center',
  'directions_bike',
  'cake',
  'brush',
  'palette',
  'toys',
  'music_note',
  'shopping_bag',
  'kitchen',
  'sports_soccer',
  'beach_access',
];

const ICON_MEMBERS: ReadonlySet<string> = new Set(ICON_CHOICES);

/**
 * An emoji is short and is made of something that is not a letter: that is the whole test. It
 * rejects a hand-edited `emoji:hello` (which would paint a word in the card's corner) without
 * trying to enumerate Unicode: a single emoji is 1–2 code points, plus at most a variation
 * selector and a zero-width joiner.
 */
export function isEmoji(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 8 && !/[A-Za-z0-9]/.test(trimmed);
}

/** The value to store in `imageUrl` for a symbol. The only place the prefixes are written. */
export function encodeWishSymbol(symbol: WishSymbol): string {
  return symbol.kind === 'emoji' ? `${EMOJI_PREFIX}${symbol.value}` : `${ICON_PREFIX}${symbol.value}`;
}

/**
 * The symbol a stored `imageUrl` represents, or `null` when the field holds a URL (or nothing).
 * An icon name outside `ICON_CHOICES` is `null` on purpose: painting it would show its ligature
 * as text, which is worse than the initials the card falls back to.
 */
export function parseWishSymbol(raw: string | null | undefined): WishSymbol | null {
  if (!raw) return null;
  if (raw.startsWith(EMOJI_PREFIX)) {
    const value = raw.slice(EMOJI_PREFIX.length);
    return isEmoji(value) ? { kind: 'emoji', value: value.trim() } : null;
  }
  if (raw.startsWith(ICON_PREFIX)) {
    const value = raw.slice(ICON_PREFIX.length);
    return ICON_MEMBERS.has(value) ? { kind: 'icon', value: value as IconName } : null;
  }
  return null;
}

/** Whether `imageUrl` holds a symbol — i.e. is not a URL and must not reach an `<img src>`. */
export function isWishSymbolUrl(raw: string | null | undefined): boolean {
  return raw !== null && raw !== undefined && (raw.startsWith(EMOJI_PREFIX) || raw.startsWith(ICON_PREFIX));
}

/** True when two symbols are the same choice; used to paint the picker's pressed state. */
export function sameSymbol(a: WishSymbol | null, b: WishSymbol | null): boolean {
  if (a === null || b === null) return a === b;
  return a.kind === b.kind && a.value === b.value;
}
