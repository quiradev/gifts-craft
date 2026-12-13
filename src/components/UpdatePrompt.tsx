import { useCallback, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useI18n } from '../i18n';
import {
  UPDATE_SWAP_TIMEOUT_MS,
  cacheBustedHref,
  pressUpdate,
  readUpdateAttempts,
  watchForUpdates,
  writeUpdateAttempts,
} from '../lib/pwa';

/**
 * The banner that says "a new version is ready". The worker is registered with
 * `registerType: 'prompt'`, so a new build waits instead of claiming the page: the tab
 * keeps working on the build it loaded until the person taps reload, and the reload
 * lands on the new `index.html` and its matching precache. That is the whole point —
 * the silent swap is what used to leave a stale tab asking for a chunk nobody holds.
 *
 * The reload itself does not go through the plugin's `updateServiceWorker`: that helper only
 * reloads from a `controllerchange` event, and when the event is missed (the worker activated on
 * its own, the tab was never controlled) the button did nothing at all — which is what the owner
 * reported. `applyUpdate` asks the waiting worker to take over, waits for the swap with a cap,
 * and reloads either way; a second press in the same tab escalates to dropping the registration
 * and the precache, which is the manual "reload two or three times" made automatic.
 */
export function UpdatePrompt() {
  const { t } = useI18n();
  const stopWatching = useRef<(() => void) | null>(null);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const [working, setWorking] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
  } = useRegisterSW({
    onRegisteredSW(swScriptUrl, registered) {
      registration.current = registered ?? null;
      // The plugin registers without pinning `updateViaCache`, so the browser may answer the
      // worker check from its HTTP cache. GitHub Pages serves `sw.js` with `max-age=600`, which
      // is exactly how a deploy stayed invisible for ten minutes. Re-registering the same script
      // with the same scope changes that one bit and nothing else.
      if (swScriptUrl && typeof navigator !== 'undefined' && navigator.serviceWorker) {
        void navigator.serviceWorker
          .register(swScriptUrl, { scope: registered?.scope, updateViaCache: 'none' })
          .catch(() => undefined);
      }
      stopWatching.current?.();
      stopWatching.current = watchForUpdates(registered);
    },
  });

  useEffect(
    () => () => {
      stopWatching.current?.();
      stopWatching.current = null;
    },
    [],
  );

  /**
   * The attempt counter is about *consecutive* failures. Once this page is running a build with
   * nothing waiting, those failures are history: without this reset the second update of the day in
   * the same tab would jump straight to the hard reset and empty the precache for nothing.
   */
  useEffect(() => {
    if (needRefresh) return;
    const timer = window.setTimeout(() => {
      if (!registration.current?.waiting) writeUpdateAttempts(0);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [needRefresh]);

  const reload = useCallback(() => {
    const attempt = readUpdateAttempts() + 1;
    writeUpdateAttempts(attempt);
    setWorking(true);

    void pressUpdate({
      registration: registration.current,
      attempt,
      // Ask the server for the worker before deciding, ignoring the HTTP cache: a press inside
      // GitHub Pages' ten-minute window for `sw.js` otherwise compares cache with cache.
      askForUpdate: () => registration.current?.update() ?? Promise.resolve(),
      skipWaiting: () => {
        try {
          registration.current?.waiting?.postMessage({ type: 'SKIP_WAITING' });
        } catch {
          /* the reload below is what matters; the worker will be picked up on the next load */
        }
      },
      waitForSwap: () =>
        new Promise<boolean>((resolve) => {
          if (typeof navigator === 'undefined' || !navigator.serviceWorker) {
            resolve(false);
            return;
          }
          let settled = false;
          const finish = (swapped: boolean) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            resolve(swapped);
          };
          const timer = window.setTimeout(() => finish(false), UPDATE_SWAP_TIMEOUT_MS);
          navigator.serviceWorker.addEventListener('controllerchange', () => finish(true), {
            once: true,
          });
        }),
      // A cache-busted navigation: GitHub Pages answers a plain reload with `max-age=600` HTML,
      // and landing back on the old build is the "le cuesta" half of the report.
      reload: () => {
        window.location.replace(cacheBustedHref(window.location.href, Date.now()));
      },
      hardReset: async () => {
        await registration.current?.unregister();
        registration.current = null;
        if (typeof caches === 'undefined') return;
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      },
    });

    // If the navigation never happens — a blocked reload, an embedded webview — the button has to
    // become usable again instead of sitting on "Reloading…" for ever.
    window.setTimeout(() => setWorking(false), UPDATE_SWAP_TIMEOUT_MS * 2);
  }, []);

  if (!needRefresh && !offlineReady) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md rounded-2xl border border-border bg-surface p-4 shadow-lg"
    >
      {needRefresh ? (
        <>
          <p className="font-semibold">{t('pwa.update.title')}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t('pwa.update.body')}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={reload}
              disabled={working}
              aria-busy={working}
              className="touch-target flex-1 rounded-xl bg-primary px-4 text-sm font-semibold text-surface hover:bg-primary-hover disabled:opacity-70"
            >
              {working ? t('pwa.update.working') : t('pwa.update.action')}
            </button>
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-secondary hover:border-secondary"
            >
              {t('pwa.update.later')}
            </button>
          </div>
        </>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">{t('pwa.offline.ready')}</p>
          <button
            type="button"
            onClick={() => setOfflineReady(false)}
            className="shrink-0 rounded-lg px-2 text-sm font-semibold text-secondary"
          >
            {t('common.close')}
          </button>
        </div>
      )}
    </div>
  );
}
