import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import type { TranslationKey } from '../i18n';
import { PWA_KEYS, errorText, isStaleChunkError, pwaText } from './pwa';

/**
 * The blank screen this guards against is a chunk of a *previous* build that no longer
 * exists, and every engine words it differently: these are the real messages, taken
 * from Chrome, Safari, the Workbox chunk loader and a plain lost network. A guard that
 * only matches Chrome's wording misses the installed PWA on iOS, which is exactly where
 * a stale tab lives longest.
 */
describe('isStaleChunkError', () => {
  it('recognises the message each engine uses for a chunk that is gone', () => {
    const chrome = new TypeError('Failed to fetch dynamically imported module: https://x/assets/GroupView-abc123.js');
    const safari = new TypeError('Importing a module script failed.');
    const workbox = Object.assign(new Error('Loading chunk 42 failed.'), { name: 'ChunkLoadError' });
    const css = new Error('Unable to preload CSS for /assets/index-abc.css');

    for (const error of [chrome, safari, workbox, css, workbox.message, 'Loading chunk 7 failed.']) {
      expect(isStaleChunkError(error)).toBe(true);
    }
  });

  it('leaves ordinary failures alone, so a real bug still shows the error panel', () => {
    expect(isStaleChunkError(new Error('permission-denied'))).toBe(false);
    expect(isStaleChunkError(new TypeError('Cannot read properties of undefined'))).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
    expect(isStaleChunkError(null)).toBe(false);
    expect(isStaleChunkError('')).toBe(false);
  });

  it('keeps the name and the message, because either half can carry the wording', () => {
    const error = Object.assign(new Error('boom'), { name: 'ChunkLoadError' });
    expect(errorText(error)).toBe('ChunkLoadError: boom');
    expect(errorText('plain string')).toBe('plain string');
    expect(errorText(undefined)).toBe('');
  });
});

describe('the copy the guard paints without React', () => {
  it('has every key in both catalogues, and none of them is empty', () => {
    for (const key of PWA_KEYS) {
      expect(en[key as TranslationKey]).toBeTruthy();
      expect(es[key as TranslationKey]).toBeTruthy();
      // A key left as its own name is the classic way a banner ships in English-only.
      expect(en[key as TranslationKey]).not.toBe(key);
    }
  });

  it('reads from the requested catalogue and falls back to English', () => {
    expect(pwaText('es')('error.stale.title')).toBe('Esta pestaña se ha quedado atrás');
    expect(pwaText('en')('error.stale.title')).toBe('This tab is out of date');
    expect(pwaText('es')('pwa.update.action')).toBe('Recargar');
  });
});
