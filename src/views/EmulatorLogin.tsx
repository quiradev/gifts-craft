import { useState } from 'react';
import type { FormEvent } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { authErrorKey } from '../auth/errors';
import { readDemoAccounts, rememberDemoAccount } from '../lib/emulator';
import type { LocalDemoAccount } from '../lib/emulator';
import { navigate } from '../app/router';

/**
 * Local sign-in (T93). The Auth emulator does not support Google's popup, so in emulator
 * mode the login screen offers Email/Password instead, plus one-tap re-entry into the
 * throwaway accounts created on this device. Never rendered in a production build.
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

function messageFor(code: string, t: (key: TranslationKey) => string): string {
  const key = authErrorKey(code);
  return key ? t(key) : t('state.error');
}

export function EmulatorLogin() {
  const { t } = useI18n();
  const { signInWithEmail, registerWithEmail } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<LocalDemoAccount[]>(() => readDemoAccounts(browserStorage()));

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      // Signing out left the hash on a group page. Another account is usually not a member
      // of that group, so start from the dashboard instead of a "no longer in this group" card.
      if (window.location.hash.startsWith('#/g/')) navigate('/');
    } catch (err) {
      setError(messageFor(codeOf(err), t));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === 'signup') {
      void run(async () => {
        await registerWithEmail(email, password, name);
        setSaved(rememberDemoAccount(browserStorage(), { email, password, displayName: name || email }));
      });
      return;
    }
    void run(() => signInWithEmail(email, password));
  };

  return (
    <div className="w-full space-y-4 text-left">
      <p className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
        {t('login.demo.body')}
      </p>

      <form onSubmit={submit} className="space-y-3">
        {mode === 'signup' ? (
          <label className="block">
            <span className="text-sm font-semibold">{t('login.demo.name')}</span>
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
          <span className="text-sm font-semibold">{t('login.demo.email')}</span>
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
          <span className="text-sm font-semibold">{t('login.demo.password')}</span>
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
            <span className="mt-1 block text-xs text-muted">{t('login.demo.passwordHint')}</span>
          ) : null}
        </label>

        {error ? (
          <p
            role="alert"
            className="w-full rounded-xl border border-danger/30 bg-primary-soft px-4 py-3 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? t('state.loading') : mode === 'signup' ? t('login.demo.signUp') : t('login.demo.signIn')}
        </button>
      </form>

      <button
        type="button"
        onClick={() => {
          setMode(mode === 'signin' ? 'signup' : 'signin');
          setError(null);
        }}
        className="touch-target w-full rounded-xl border border-border px-4 py-2 text-sm text-muted"
      >
        {mode === 'signin' ? t('login.demo.toSignUp') : t('login.demo.toSignIn')}
      </button>

      {saved.length > 0 ? (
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
                onClick={() =>
                  void run(() => signInWithEmail(account.email, account.password))
                }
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
