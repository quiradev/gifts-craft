import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { AppError, joinGroupByCode, subscribeGroups } from '../data/groups';
import type { Group } from '../data/groups';
import { subscribeCeremony } from '../data/ceremony';
import { navigate } from '../app/router';

export function Dashboard() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [liveGroups, setLiveGroups] = useState<Record<string, boolean>>({});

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

  const groupIds = groups.map((group) => group.id).join(',');

  useEffect(() => {
    if (!groupIds) {
      setLiveGroups({});
      return;
    }
    const unsubs = groupIds.split(',').map((groupId) =>
      subscribeCeremony(groupId, (state) => {
        setLiveGroups((current) => {
          const active = state?.active === true;
          if (current[groupId] === active) return current;
          return { ...current, [groupId]: active };
        });
      }),
    );
    return () => unsubs.forEach((unsubscribe) => unsubscribe());
  }, [groupIds]);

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
          {groups.map((group) => {
            const live = liveGroups[group.id] === true;
            return (
              <li key={group.id}>
                <a
                  href={`#/g/${group.id}${live ? '/ceremony' : ''}`}
                  className={`block rounded-2xl border p-4 transition-shadow hover:shadow-[0_1px_2px_rgba(27,42,47,.06),0_4px_12px_rgba(27,42,47,.04)] ${
                    live ? 'border-success/60 bg-success/10' : 'border-border bg-surface'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold">
                      {group.name}
                      {group.archived ? (
                        <span className="ml-2 rounded-full bg-neutral px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">
                          {t('dashboard.archived')}
                        </span>
                      ) : null}
                    </p>
                    {live ? (
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-success">
                        <span
                          aria-hidden="true"
                          className="inline-block size-2 rounded-full bg-success motion-safe:animate-pulse"
                        />
                        {t('ceremony.groupLive')}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {group.memberCount} · <span className="numeric">{group.inviteCode}</span>
                  </p>
                </a>
              </li>
            );
          })}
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
