import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { authErrorKey } from '../auth/errors';
import { missingConfigVars } from '../firebase';
import { EmulatorLogin } from './EmulatorLogin';

export function Login() {
  const { t } = useI18n();
  const { signIn, loading, error, configured, emulator } = useAuth();

  return (
    <section className="mx-auto flex w-full max-w-md flex-col items-center gap-6 py-10 text-center">
      <div
        aria-hidden="true"
        className="grid size-20 place-items-center rounded-3xl bg-primary text-3xl font-bold text-surface"
      >
        G
      </div>
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-bold">{t('login.title')}</h1>
        <p className="text-balance text-muted">{t('login.subtitle')}</p>
      </div>

      {emulator ? (
        <EmulatorLogin />
      ) : (
        <>
          <button
            type="button"
            onClick={() => void signIn()}
            disabled={loading || !configured}
            className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? t('state.loading') : t('action.signIn')}
          </button>

          {!configured ? (
            <p className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-left text-sm text-muted">
              {t('login.missingConfig', { vars: missingConfigVars.join(', ') })}
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="w-full rounded-xl border border-danger/30 bg-primary-soft px-4 py-3 text-left text-sm text-danger">
              {authErrorKey(error) ? t(authErrorKey(error) as TranslationKey) : t('state.error')}{' '}
              <span className="numeric opacity-70">({error})</span>
            </p>
          ) : null}

          <p className="text-xs text-muted">{t('login.legal')}</p>
        </>
      )}
    </section>
  );
}
