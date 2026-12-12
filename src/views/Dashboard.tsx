import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { AppError, joinGroupByCode, subscribeGroups } from '../data/groups';
import type { Group } from '../data/groups';
import { navigate } from '../app/router';

export function Dashboard() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    return subscribeGroups(
      user.uid,
      (next) => {
        setGroups(next);
        setLoadError(null);
      },
      () => setLoadError(t('state.loadFailed')),
    );
  }, [user, t]);

  if (!user) return null;

  const join = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const groupId = await joinGroupByCode({
        uid: user.uid,
        displayName: user.displayName?.trim() || user.email?.trim() || '',
        photoURL: user.photoURL ?? '',
        inviteCode: code,
      });
      setCode('');
      navigate(`/g/${groupId}`);
    } catch (err) {
      const errorCode = err instanceof AppError ? err.code : 'generic';
      setError(
        errorCode === 'invalid_code'
          ? t('error.invalidCode')
          : errorCode === 'already_member'
            ? t('error.alreadyMember')
            : t('error.generic'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">{t('home.title')}</h1>
        <button
          type="button"
          onClick={() => navigate('/new')}
          className="touch-target rounded-xl bg-primary px-4 py-2.5 font-semibold text-surface hover:bg-primary-hover"
        >
          {t('home.newGroup')}
        </button>
      </div>

      {loadError ? (
        <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">
          {loadError}
        </p>
      ) : null}

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <h2 className="font-semibold">{t('home.empty.title')}</h2>
          <p className="mt-1 text-muted">{t('home.empty.body')}</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((group) => (
            <li key={group.id}>
              <a
                href={`#/g/${group.id}`}
                className="block rounded-2xl border border-border bg-surface p-4 transition-shadow hover:shadow-[0_1px_2px_rgba(27,42,47,.06),0_4px_12px_rgba(27,42,47,.04)]"
              >
                <p className="font-semibold">{group.name}</p>
                <p className="mt-1 text-sm text-muted">
                  {group.memberCount} · <span className="numeric">{group.inviteCode}</span>
                </p>
              </a>
            </li>
          ))}
        </ul>
      )}

      <section className="rounded-2xl border border-border bg-surface p-5">
        <h2 className="font-semibold">{t('join.title')}</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder={t('join.codePlaceholder')}
            inputMode="text"
            autoCapitalize="characters"
            maxLength={6}
            aria-label={t('join.codeLabel')}
            className="numeric touch-target w-40 flex-1 rounded-xl border border-border bg-surface px-3 text-center text-lg uppercase tracking-[0.2em] focus:border-secondary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void join()}
            disabled={busy}
            className="touch-target rounded-xl border border-secondary px-4 font-semibold text-secondary disabled:opacity-50"
          >
            {t('action.join')}
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </section>
    </div>
  );
}
