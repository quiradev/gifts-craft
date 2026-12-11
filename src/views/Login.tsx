import { useI18n } from '../i18n';
import { useAuth } from '../auth/AuthProvider';

export function Login() {
  const { t } = useI18n();
  const { signIn, loading, error, configured } = useAuth();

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

      <button
        type="button"
        onClick={() => void signIn()}
        disabled={loading || !configured}
        className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? t('state.loading') : t('action.signIn')}
      </button>

      {!configured ? (
        <p className="rounded-xl border border-border bg-surface px-4 py-3 text-left text-sm text-muted">
          Firebase is not configured. Copy <code className="numeric">.env.example</code> to{' '}
          <code className="numeric">.env</code> and fill the project values.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {t('state.error')} <span className="numeric">({error})</span>
        </p>
      ) : null}

      <p className="text-xs text-muted">{t('login.legal')}</p>
    </section>
  );
}
