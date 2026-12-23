import { useState } from 'react';
import type { FormEvent } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { authErrorKey } from '../auth/errors';
import { missingConfigVars } from '../firebase';
import { readDemoAccounts, rememberDemoAccount } from '../lib/emulator';
import type { LocalDemoAccount } from '../lib/emulator';
import { navigate } from '../app/router';

/**
 * Sign-in options shared by the login screen and the invitation landing card: the primary
 * Google button of the final app plus an email/password form behind a secondary toggle.
 *
 * In emulator mode (T93) the Auth emulator has no Google popup, so the Google button only
 * explains that it is unavailable and the email form starts open; the demo-only account
 * chips and notice are rendered there too. Everything else is the same component, so the
 * demo shows the real layout.
 */

type Mode = 'signin' | 'signup';

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function codeOf(error: unknown): string {
  return (error as { code?: string }).code ?? 'auth/unknown';
}

export function SignInOptions() {
  const { t } = useI18n();
  const { signIn, signInWithEmail, registerWithEmail, loading, error, configured, emulator } =
    useAuth();
  // The email form starts open in the local demo because Google cannot be used there.
  const [showEmail, setShowEmail] = useState(emulator);
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [saved, setSaved] = useState<LocalDemoAccount[]>(() =>
    emulator ? readDemoAccounts(browserStorage()) : [],
  );

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setLocalError(null);
    try {
      await action();
      // Signing in from a group hash as another account usually lands on a group it is not
      // a member of, so start from the dashboard instead of a "no longer in this group" card.
      if (window.location.hash.startsWith('#/g/')) navigate('/');
    } catch (err) {
      const key = authErrorKey(codeOf(err));
      setLocalError(key ? t(key) : t('state.error'));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === 'signup') {
      void run(async () => {
        await registerWithEmail(email, password, name);
        if (emulator) {
          setSaved(rememberDemoAccount(browserStorage(), { email, password, displayName: name || email }));
        }
      });
      return;
    }
    void run(() => signInWithEmail(email, password));
  };

  const onGoogle = () => {
    if (emulator) {
      setLocalError(t('login.demo.googleUnavailable'));
      return;
    }
    setLocalError(null);
    void signIn();
  };

  const contextError = error
    ? `${authErrorKey(error) ? t(authErrorKey(error) as TranslationKey) : t('state.error')} (${error})`
    : null;
  const shownError = localError ?? contextError;

  return (
    <div className="w-full space-y-4 text-left">
      {emulator ? (
        <p className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
          {t('login.demo.body')}
        </p>
      ) : null}

      <button
        type="button"
        onClick={onGoogle}
        disabled={loading || busy || !configured}
        className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? t('state.loading') : t('action.signIn')}
      </button>

      {!configured ? (
        <p className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
          {t('login.missingConfig', { vars: missingConfigVars.join(', ') })}
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => {
          setShowEmail((open) => !open);
          setLocalError(null);
        }}
        aria-expanded={showEmail}
        className="touch-target w-full rounded-xl border border-border px-4 py-2 text-sm font-semibold text-muted"
      >
        {showEmail ? t('login.email.hide') : t('login.email.show')}
      </button>

      {showEmail ? (
        <form onSubmit={submit} className="space-y-3">
          {mode === 'signup' ? (
            <label className="block">
              <span className="text-sm font-semibold">{t('login.email.name')}</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                maxLength={80}
                className="touch-target mt-1.5 w-full rounded-xl border border-border bg-surface px-3 focus:border-secondary focus:outline-none"
              />
            </label>
          ) : null}

          <label className="block">
            <span className="text-sm font-semibold">{t('login.email.email')}</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
              className="touch-target mt-1.5 w-full rounded-xl border border-border bg-surface px-3 focus:border-secondary focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-sm font-semibold">{t('login.email.password')}</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={mode === 'signup' ? 6 : undefined}
              className="touch-target mt-1.5 w-full rounded-xl border border-border bg-surface px-3 focus:border-secondary focus:outline-none"
            />
            {mode === 'signup' ? (
              <span className="mt-1 block text-xs text-muted">{t('login.email.passwordHint')}</span>
            ) : null}
          </label>

          <button
            type="submit"
            disabled={busy}
            className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy
              ? t('state.loading')
              : mode === 'signup'
                ? t('login.email.signUp')
                : t('login.email.signIn')}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin');
              setLocalError(null);
            }}
            className="touch-target w-full rounded-xl border border-border px-4 py-2 text-sm text-muted"
          >
            {mode === 'signin' ? t('login.email.toSignUp') : t('login.email.toSignIn')}
          </button>
        </form>
      ) : null}

      {shownError ? (
        <p
          role="alert"
          className="w-full rounded-xl border border-danger/30 bg-primary-soft px-4 py-3 text-sm text-danger"
        >
          {shownError}
        </p>
      ) : null}

      {emulator && saved.length > 0 ? (
        <div className="w-full space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            {t('login.demo.saved')}
          </p>
          <div className="flex flex-wrap gap-2">
            {saved.map((account) => (
              <button
                key={account.email}
                type="button"
                disabled={busy}
                onClick={() => void run(() => signInWithEmail(account.email, account.password))}
                className="touch-target rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {t('login.demo.use', { name: account.displayName || account.email })}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
