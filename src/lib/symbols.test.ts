import { describe, expect, it } from 'vitest';
import {
  EMOJI_CHOICES,
  ICON_CHOICES,
  encodeWishSymbol,
  isWishSymbolUrl,
  parseWishSymbol,
  sameSymbol,
} from './symbols';

describe('the symbol of a wish (emoji or Material icon, stored in `imageUrl`)', () => {
  it('round-trips an emoji', () => {
    const raw = encodeWishSymbol({ kind: 'emoji', value: '🎁' });
    expect(raw).toBe('emoji:🎁');
    expect(parseWishSymbol(raw)).toEqual({ kind: 'emoji', value: '🎁' });
  });

  it('round-trips an icon, and only names the font can paint', () => {
    const raw = encodeWishSymbol({ kind: 'icon', value: 'home' });
    expect(raw).toBe('icon:home');
    expect(parseWishSymbol(raw)).toEqual({ kind: 'icon', value: 'home' });
    // A name outside the catalogue is nothing: painting it would show the word in the square.
    expect(parseWishSymbol('icon:not_a_real_icon')).toBeNull();
    expect(parseWishSymbol('icon:partner_exchange')).toBeNull();
  });

  it('leaves a URL alone', () => {
    const url = 'https://cdn.example.com/a.jpg';
    expect(parseWishSymbol(url)).toBeNull();
    expect(parseWishSymbol('media')).toBeNull();
    expect(parseWishSymbol(null)).toBeNull();
    expect(parseWishSymbol(undefined)).toBeNull();
    expect(isWishSymbolUrl(url)).toBe(false);
    expect(isWishSymbolUrl('emoji:🎁')).toBe(true);
    expect(isWishSymbolUrl('icon:home')).toBe(true);
  });

  it('refuses a marker that would paint a word instead of a glyph', () => {
    expect(parseWishSymbol('emoji:hello')).toBeNull();
    expect(parseWishSymbol('emoji:')).toBeNull();
    expect(parseWishSymbol('emoji:🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁')).toBeNull();
  });

  it('offers one grapheme per chip, so no chip is two emoji or a stray space', () => {
    const segmenter = new Intl.Segmenter('es', { granularity: 'grapheme' });
    for (const emoji of EMOJI_CHOICES) {
      const pieces = [...segmenter.segment(emoji)].map((piece) => piece.segment);
      expect(pieces).toHaveLength(1);
      expect(pieces[0]).toBe(emoji);
    }
  });

  it('offers a shortlist that the font can paint, without repeats', () => {
    expect(new Set(EMOJI_CHOICES).size).toBe(EMOJI_CHOICES.length);
    expect(new Set(ICON_CHOICES).size).toBe(ICON_CHOICES.length);
    expect(ICON_CHOICES.length).toBeGreaterThan(12);
    for (const icon of ICON_CHOICES) {
      expect(parseWishSymbol(`icon:${icon}`)).toEqual({ kind: 'icon', value: icon });
    }
    for (const emoji of EMOJI_CHOICES) {
      expect(parseWishSymbol(`emoji:${emoji}`)).toEqual({ kind: 'emoji', value: emoji });
    }
  });

  it('compares two choices for the picker’s pressed state', () => {
    expect(sameSymbol({ kind: 'icon', value: 'home' }, { kind: 'icon', value: 'home' })).toBe(true);
    expect(sameSymbol({ kind: 'icon', value: 'home' }, { kind: 'emoji', value: '🏠' })).toBe(false);
    expect(sameSymbol(null, null)).toBe(true);
    expect(sameSymbol({ kind: 'emoji', value: '🎁' }, null)).toBe(false);
  });
});
