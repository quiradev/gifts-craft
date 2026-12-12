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
  action.addEventListener('click', () => window.location.reload());

  card.append(title, body, action);
  panel.append(card);
  document.body.append(panel);
  action.focus();
}
