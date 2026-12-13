import { en } from '../i18n/en';
import { es } from '../i18n/es';
import { detectLocale } from '../i18n';
import type { Locale, TranslationKey } from '../i18n';

/**
 * The service worker hands a new build to us instead of swapping itself silently
 * (`registerType: 'prompt'`). Two things then have to be true or the tab ends on a
 * blank page: the app has to *notice* the build on disk, and it has to survive a
 * chunk that no longer exists.
 */

/** How often a visible tab asks the server for a newer worker. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;

const CATALOGUES: Record<Locale, Record<TranslationKey, string>> = { en, es };

/**
 * The copy the guard needs when React is not available to render it — the whole
 * point of a chunk guard is that the bundle it would import may be the broken part.
 */
export function pwaText(locale: Locale = 'en'): (key: PwaKey) => string {
  return (key) => CATALOGUES[locale][key] ?? CATALOGUES.en[key] ?? key;
}

export type PwaKey =
  | 'pwa.update.title'
  | 'pwa.update.body'
  | 'pwa.update.action'
  | 'pwa.update.later'
  | 'pwa.offline.ready'
  | 'error.stale.title'
  | 'error.stale.body'
  | 'error.app.title'
  | 'error.app.body';

/** Every key above, as data: the test walks the list so a missing translation fails loudly. */
export const PWA_KEYS: readonly PwaKey[] = [
  'pwa.update.title',
  'pwa.update.body',
  'pwa.update.action',
  'pwa.update.later',
  'pwa.offline.ready',
  'error.stale.title',
  'error.stale.body',
  'error.app.title',
  'error.app.body',
];

/**
 * Browsers word this differently — Chrome "Failed to fetch dynamically imported
 * module", Safari "Importing a module script failed", Workbox's chunk loader
 * "ChunkLoadError", a lost network "Load failed" — so match the message, not the
 * error class, and keep the list short enough to read.
 */
const STALE_CHUNK_PATTERNS = [
  'ChunkLoadError',
  'Loading chunk',
  'dynamically imported module',
  'Importing a module script failed',
  'Unable to preload CSS',
  'error loading dynamically imported module',
];

export function errorText(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  const value = error as { name?: unknown; message?: unknown };
  const parts: string[] = [];
  if (typeof value.name === 'string') parts.push(value.name);
  if (typeof value.message === 'string') parts.push(value.message);
  return parts.join(': ');
}

/** True when the browser could not fetch a file that belongs to a previous build. */
export function isStaleChunkError(error: unknown): boolean {
  const message = errorText(error);
  if (!message) return false;
  return STALE_CHUNK_PATTERNS.some((pattern) => message.includes(pattern));
}

type Registration = { update: () => Promise<unknown> };

/**
 * Asks the server for a new worker now, then every time the tab becomes visible and
 * on a timer: a tab left open for hours is the normal case on a phone, and the
 * update is only *found* when someone asks.
 */
export function watchForUpdates(registration: Registration | undefined | null): () => void {
  if (!registration || typeof window === 'undefined') return () => undefined;

  const check = () => {
    void Promise.resolve(registration.update()).catch(() => undefined);
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') check();
  };

  check();
  const timer = window.setInterval(check, UPDATE_CHECK_MS);
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/** Where the press counter lives: `sessionStorage`, so it survives a reload and no more. */
export const UPDATE_ATTEMPTS_KEY = 'giftscraft.update.attempts';

/**
 * How long the button waits for the new worker to take over before reloading anyway. The cap
 * exists so the button can never be a no-op: a reload of the old build is a bad outcome, a
 * click that does nothing at all is the bug report this fixes. 2.5 s covers a slow phone
 * activating a worker; the reload that follows is cache-proof either way (`cacheBustedHref`).
 */
export const UPDATE_SWAP_TIMEOUT_MS = 2500;

/**
 * The URL to reload to, with a cache-busting query. GitHub Pages serves `/` and `/sw.js` with
 * `Cache-Control: max-age=600` and its Fastly layer answers `X-Cache: HIT`, so a plain reload
 * inside those ten minutes can be handed the **previous** `index.html` — the tab comes back on
 * the old build and the person presses again, which is the "le cuesta" report. A query string
 * the cache has never seen is a different key, so the navigation reaches the network (or the
 * new worker's precache, which is keyed by the same route).
 */
export function cacheBustedHref(href: string, nonce: number | string): string {
  const url = new URL(href);
  url.searchParams.set('v', String(nonce));
  return url.toString();
}

/**
 * After this many presses in one tab the worker stops being trusted. One press has to be enough
 * in the normal case; whoever presses again has already watched it fail once, and what they end
 * up doing by hand — reload, reload, reload — is what this escalates to: drop the registration,
 * empty the precache, load from the network.
 */
export const UPDATE_HARD_RESET_AFTER = 2;

export type UpdatePlan = 'swap' | 'plain' | 'reset';

/** The decision behind one press, as a pure function so the rule is testable. */
export function planUpdate(input: { attempt: number; waiting: boolean }): UpdatePlan {
  if (input.attempt >= UPDATE_HARD_RESET_AFTER) return 'reset';
  return input.waiting ? 'swap' : 'plain';
}

export function readUpdateAttempts(): number {
  try {
    const value = Number.parseInt(window.sessionStorage.getItem(UPDATE_ATTEMPTS_KEY) ?? '', 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function writeUpdateAttempts(attempts: number): void {
  try {
    window.sessionStorage.setItem(UPDATE_ATTEMPTS_KEY, String(attempts));
  } catch {
    /* private mode: the counter restarts, and the first plan is the right one anyway */
  }
}

/**
 * One press: ask the waiting worker to take over, wait for the swap with a cap, then reload —
 * **always**.
 *
 * `updateServiceWorker(true)` from the plugin does almost exactly this, with one difference that
 * cost a dead button: it only reloads from a `controllerchange` listener, so a missed event (a
 * worker that activated on its own between the press and the listener, a page that was never
 * controlled, an install that never reached `waiting`) left the click with nothing to do. Here the
 * reload does not depend on anything: it happens after the swap or after the cap.
 */
export async function applyUpdate(input: {
  registration: ServiceWorkerRegistration | null;
  attempt: number;
  skipWaiting: () => void;
  waitForSwap: () => Promise<boolean>;
  reload: () => void;
  hardReset: () => Promise<unknown>;
}): Promise<UpdatePlan> {
  const plan = planUpdate({
    attempt: input.attempt,
    waiting: Boolean(input.registration?.waiting),
  });

  if (plan === 'reset') {
    await input.hardReset().catch(() => undefined);
    input.reload();
    return plan;
  }

  if (plan === 'swap') {
    input.skipWaiting();
    await input.waitForSwap().catch(() => false);
  }

  input.reload();
  return plan;
}

/**
 * One press of the reload button, as the button actually runs it.
 *
 * The press first **asks the server for the worker**, and only then decides. Without that step a
 * press inside the HTTP-cache window GitHub Pages imposes on `sw.js` (ten minutes) compares the
 * cached script against the cached script, finds nothing waiting, and reloads the same build —
 * the "press reload and nothing happens, press it three more times and it works" report. Asking
 * is skipped only on the escalation, where the worker is no longer trusted at all.
 */
export async function pressUpdate(input: {
  registration: ServiceWorkerRegistration | null;
  attempt: number;
  askForUpdate: () => Promise<unknown>;
  skipWaiting: () => void;
  waitForSwap: () => Promise<boolean>;
  reload: () => void;
  hardReset: () => Promise<unknown>;
}): Promise<UpdatePlan> {
  const plan = planUpdate({
    attempt: input.attempt,
    waiting: Boolean(input.registration?.waiting),
  });
  if (plan !== 'reset') {
    await input.askForUpdate().catch(() => undefined);
  }
  return applyUpdate(input);
}

/**
 * A last line of defence for the case that produces the complaint this exists for:
 * the tab was open before a deploy, the new worker took over, and the chunk the tab
 * asks for is gone. Nothing in React can catch that — the import fails before a
 * component exists — so this listens on `window` and paints a plain panel with
 * inline styles (the stylesheet may be the missing file).
 */
export function installStaleChunkGuard(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    renderReloadPanel();
  };

  const onPreloadError = (event: Event) => {
    event.preventDefault();
    show();
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    if (!isStaleChunkError(event.reason)) return;
    event.preventDefault();
    show();
  };
  const onError = (event: ErrorEvent) => {
    if (!isStaleChunkError(event.error ?? event.message)) return;
    show();
  };

  window.addEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('unhandledrejection', onRejection);
  window.addEventListener('error', onError);

  return () => {
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('unhandledrejection', onRejection);
    window.removeEventListener('error', onError);
  };
}

function renderReloadPanel(): void {
  if (document.getElementById('giftscraft-reload-panel')) return;
  const locale = detectLocale();
  const text = pwaText(locale);

  const panel = document.createElement('div');
  panel.id = 'giftscraft-reload-panel';
  panel.setAttribute('role', 'alertdialog');
  panel.setAttribute('aria-modal', 'true');
  panel.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:24px',
    'background:var(--color-neutral,#fbf7f1)',
    'font-family:ui-sans-serif,system-ui,sans-serif',
    'color:var(--color-secondary,#1b2a2f)',
  ].join(';');

  const card = document.createElement('div');
  card.style.cssText = [
    'max-width:420px',
    'width:100%',
    'background:var(--color-surface,#fff)',
    'border:1px solid var(--color-border,#e4dcd1)',
    'border-radius:var(--radius-lg,20px)',
    'padding:24px',
    'box-shadow:0 10px 30px rgba(0,0,0,.08)',
  ].join(';');

  const title = document.createElement('h1');
  title.textContent = text('error.stale.title');
  title.style.cssText = 'margin:0 0 8px;font-size:1.15rem;line-height:1.3';

  const body = document.createElement('p');
  body.textContent = text('error.stale.body');
  body.style.cssText = 'margin:0 0 20px;line-height:1.5;color:var(--color-muted,#6b6560)';

  const action = document.createElement('button');
  action.type = 'button';
  action.textContent = text('pwa.update.action');
  action.style.cssText = [
    'width:100%',
    'padding:12px 16px',
    'border:0',
    'border-radius:var(--radius-md,12px)',
    'background:var(--color-primary,#c93f22)',
    'color:#fff',
    'font:inherit',
    'font-weight:600',
    'cursor:pointer',
  ].join(';');
  action.addEventListener('click', () => {
    window.location.assign(cacheBustedHref(window.location.href, Date.now()));
  });

  card.append(title, body, action);
  panel.append(card);
  document.body.append(panel);
  action.focus();
}
