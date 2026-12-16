import { describe, expect, it } from 'vitest';
import { SUGGESTED_CATEGORIES, categoryLabelKey, inCategory } from './categories';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

describe('the categories the form suggests and the list filters by', () => {
  it('keeps the chips and the catalogues in step', () => {
    expect(new Set(SUGGESTED_CATEGORIES).size).toBe(SUGGESTED_CATEGORIES.length);
    for (const category of SUGGESTED_CATEGORIES) {
      const key = categoryLabelKey(category);
      // Both languages, spelled out: a missing key would paint the key itself on a chip.
      expect(en[key]).toBeTruthy();
      expect(es[key]).toBeTruthy();
      expect(en[key]).not.toBe(key);
      expect(es[key]).not.toBe(key);
    }
  });

  it('treats "no filter" as everything, uncategorised wishes included', () => {
    expect(inCategory({ category: null }, null)).toBe(true);
    expect(inCategory({ category: 'Home' }, null)).toBe(true);
  });

  it('matches the label the form writes, whitespace and all', () => {
    expect(inCategory({ category: 'Home' }, 'Home')).toBe(true);
    expect(inCategory({ category: ' Home ' }, 'Home')).toBe(true);
    expect(inCategory({ category: 'Home' }, 'Tech')).toBe(false);
    expect(inCategory({ category: '', }, 'Home')).toBe(false);
    expect(inCategory({ category: null }, 'Home')).toBe(false);
  });
});
