import type { ReactNode } from 'react';
import { LOCALES, useI18n } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { useOnline } from '../app/router';

function LanguageSwitcher() {
  const { locale, setLocale } = useI18n();
  return (
    <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-0.5">
      {LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLocale(code)}
          aria-pressed={locale === code}
          className={`touch-target rounded-full px-3 text-xs font-semibold uppercase tracking-wide transition-colors ${
            locale === code ? 'bg-secondary text-neutral' : 'text-muted hover:text-secondary'
          }`}
        >
          {code}
        </button>
      ))}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const online = useOnline();

  return (
    <div className="flex min-h-dvh flex-col bg-neutral">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1120px] items-center justify-between gap-3 px-4 sm:px-6">
          <a href="#/" className="flex items-center gap-2 font-display text-lg font-bold">
            <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-primary text-surface">
              G
            </span>
            {t('app.name')}
          </a>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="touch-target rounded-xl border border-border px-3 text-sm text-muted hover:text-secondary"
              >
                {t('action.signOut')}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {!online ? (
        <p
          role="status"
          className="border-b border-warning/30 bg-primary-soft px-4 py-2 text-center text-sm text-warning"
        >
          {t('state.offline')}
        </p>
      ) : null}

      <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-6 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}
