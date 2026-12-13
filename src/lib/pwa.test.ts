import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import type { TranslationKey } from '../i18n';
import {
  PWA_KEYS,
  UPDATE_HARD_RESET_AFTER,
  applyUpdate,
  cacheBustedHref,
  errorText,
  isStaleChunkError,
  planUpdate,
  pressUpdate,
  pwaText,
} from './pwa';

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

/**
 * The reload button had a real defect: it went through the plugin's `updateServiceWorker`, which
 * only reloads from a `controllerchange` event, so a missed event left the click doing nothing at
 * all while the banner stayed on screen. These tests pin the replacement: the reload is
 * unconditional, and a second press in the same tab stops trusting the worker.
 */
describe('the reload button', () => {
  const registrationWith = (waiting: boolean) =>
    ({ waiting: waiting ? ({} as ServiceWorker) : null }) as ServiceWorkerRegistration;

  function harness(overrides: { waiting?: boolean; swap?: boolean; hardResetFails?: boolean } = {}) {
    const calls: string[] = [];
    const input = {
      registration: registrationWith(overrides.waiting ?? true),
      attempt: 1,
      skipWaiting: () => calls.push('skipWaiting'),
      waitForSwap: async () => {
        calls.push('waitForSwap');
        return overrides.swap ?? true;
      },
      reload: () => calls.push('reload'),
      hardReset: async () => {
        calls.push('hardReset');
        if (overrides.hardResetFails) throw new Error('nope');
      },
    };
    return { calls, input };
  }

  it('asks the waiting worker to take over and then reloads', async () => {
    const { calls, input } = harness();
    expect(await applyUpdate(input)).toBe('swap');
    expect(calls).toEqual(['skipWaiting', 'waitForSwap', 'reload']);
  });

  it('reloads even when the swap never comes, because a dead button is the worse bug', async () => {
    const { calls, input } = harness({ swap: false });
    expect(await applyUpdate(input)).toBe('swap');
    expect(calls).toEqual(['skipWaiting', 'waitForSwap', 'reload']);
  });

  it('reloads without touching a worker when there is nothing waiting', async () => {
    // The worker activated on its own (or the tab was never controlled): a plain reload is the
    // whole fix, and it is what the old code skipped by only listening for `controllerchange`.
    const { calls, input } = harness({ waiting: false });
    expect(await applyUpdate(input)).toBe('plain');
    expect(calls).toEqual(['reload']);
  });

  it('escalates to dropping the registration once the person presses again', async () => {
    const { calls, input } = { ...harness() };
    input.attempt = UPDATE_HARD_RESET_AFTER;
    expect(await applyUpdate(input)).toBe('reset');
    expect(calls).toEqual(['hardReset', 'reload']);
  });

  it('reloads anyway when the hard reset fails: the point is to get off this build', async () => {
    const { calls, input } = harness({ hardResetFails: true });
    input.attempt = UPDATE_HARD_RESET_AFTER;
    expect(await applyUpdate(input)).toBe('reset');
    expect(calls).toEqual(['hardReset', 'reload']);
  });

  it('plans the three cases from the attempt count and the waiting worker', () => {
    expect(planUpdate({ attempt: 1, waiting: true })).toBe('swap');
    expect(planUpdate({ attempt: 1, waiting: false })).toBe('plain');
    expect(planUpdate({ attempt: UPDATE_HARD_RESET_AFTER, waiting: true })).toBe('reset');
    expect(planUpdate({ attempt: UPDATE_HARD_RESET_AFTER + 3, waiting: false })).toBe('reset');
  });
});

/**
 * The press used to be decided from the registration it already had. GitHub Pages serves `sw.js`
 * with `max-age=600`, so inside that window the check compared the cached script with the cached
 * script, found no waiting worker and reloaded the same build: the owner's "hay que darle varias
 * veces". The press now asks the server first, and the reload URL carries a query no cache holds.
 */
describe('a press that actually asks the server', () => {
  function harness(overrides: { attempt?: number; waiting?: boolean; askFails?: boolean } = {}) {
    const calls: string[] = [];
    const input = {
      registration: ({ waiting: overrides.waiting ?? true ? {} : null }) as unknown as ServiceWorkerRegistration,
      attempt: overrides.attempt ?? 1,
      askForUpdate: async () => {
        calls.push('askForUpdate');
        if (overrides.askFails) throw new Error('offline');
      },
      skipWaiting: () => calls.push('skipWaiting'),
      waitForSwap: async () => {
        calls.push('waitForSwap');
        return true;
      },
      reload: () => calls.push('reload'),
      hardReset: async () => {
        calls.push('hardReset');
      },
    };
    return { calls, input };
  }

  it('asks the server before swapping, so a stale worker script cannot hide a deploy', async () => {
    const { calls, input } = harness();
    expect(await pressUpdate(input)).toBe('swap');
    expect(calls).toEqual(['askForUpdate', 'skipWaiting', 'waitForSwap', 'reload']);
  });

  it('asks even when nothing is waiting yet, then reloads anyway', async () => {
    const { calls, input } = harness({ waiting: false });
    expect(await pressUpdate(input)).toBe('plain');
    expect(calls).toEqual(['askForUpdate', 'reload']);
  });

  it('still reloads when the server cannot be reached', async () => {
    const { calls, input } = harness({ askFails: true });
    expect(await pressUpdate(input)).toBe('swap');
    expect(calls).toEqual(['askForUpdate', 'skipWaiting', 'waitForSwap', 'reload']);
  });

  it('does not ask on the escalation: at that point the worker is not trusted at all', async () => {
    const { calls, input } = harness({ attempt: UPDATE_HARD_RESET_AFTER });
    expect(await pressUpdate(input)).toBe('reset');
    expect(calls).toEqual(['hardReset', 'reload']);
  });
});

describe('cacheBustedHref', () => {
  it('adds a query the cache has never seen, before the hash route', () => {
    expect(cacheBustedHref('https://x.test/gifts-craft/#/g/abc', 1700000000000)).toBe(
      'https://x.test/gifts-craft/?v=1700000000000#/g/abc',
    );
  });

  it('replaces an old nonce instead of stacking parameters', () => {
    const twice = cacheBustedHref('https://x.test/gifts-craft/?v=1#/g/abc', 2);
    expect(twice).toBe('https://x.test/gifts-craft/?v=2#/g/abc');
    expect(new URL(twice).searchParams.getAll('v')).toEqual(['2']);
  });

  it('keeps a plain path working when there is no hash', () => {
    expect(cacheBustedHref('https://x.test/gifts-craft/', 7)).toBe('https://x.test/gifts-craft/?v=7');
  });
});
