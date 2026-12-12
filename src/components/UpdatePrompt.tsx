import { useCallback, useEffect, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useI18n } from '../i18n';
import { watchForUpdates } from '../lib/pwa';

/**
 * The banner that says "a new version is ready". The worker is registered with
 * `registerType: 'prompt'`, so a new build waits instead of claiming the page: the tab
 * keeps working on the build it loaded until the person taps reload, and the reload
 * lands on the new `index.html` and its matching precache. That is the whole point —
 * the silent swap is what used to leave a stale tab asking for a chunk nobody holds.
 */
export function UpdatePrompt() {
  const { t } = useI18n();
  const stopWatching = useRef<(() => void) | null>(null);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      stopWatching.current?.();
      stopWatching.current = watchForUpdates(registration);
    },
  });

  useEffect(
    () => () => {
      stopWatching.current?.();
      stopWatching.current = null;
    },
    [],
  );

  const reload = useCallback(() => {
    // `true` lets the waiting worker take over and reload the page for us.
    void updateServiceWorker(true);
  }, [updateServiceWorker]);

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
              className="touch-target flex-1 rounded-xl bg-primary px-4 text-sm font-semibold text-surface hover:bg-primary-hover"
            >
              {t('pwa.update.action')}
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
