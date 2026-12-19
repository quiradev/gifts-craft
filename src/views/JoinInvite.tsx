import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { authErrorKey } from '../auth/errors';
import { missingConfigVars } from '../firebase';
import { AppError, isMemberOf, joinGroupByCode, resolveInvite } from '../data/groups';
import { navigate } from '../app/router';
import { EmulatorLogin } from './EmulatorLogin';
import {
  clearPendingInvite,
  isPlausibleInviteCode,
  rememberPendingInvite,
} from '../lib/invite';

type Phase = 'checking' | 'ready' | 'invalid' | 'failed';

type Invite = { groupId: string; groupName: string };

/**
 * The invitation card behind a shared link (`#/join/CODE`).
 *
 * It renders before the session exists — that is the whole point of the link. Signed out it
 * asks for Google sign-in and remembers the invitation; signed in it names the group (only
 * then, because `invites/{code}` is readable to signed-in users only) and joins on confirm,
 * landing on the group itself.
 */
export function JoinInvite({ code }: { code: string }) {
  const { t } = useI18n();
  const { user, signIn, loading, error: authError, configured, emulator } = useAuth();
  const plausible = isPlausibleInviteCode(code);
  const [phase, setPhase] = useState<Phase>(plausible ? 'checking' : 'invalid');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Remember the invitation as soon as the link is opened — signed in or not. The OAuth
  // popup, the Safari redirect fallback and a plain reload all come back here, and the sign
  // in can also happen on the dashboard, so the code has to survive outside the URL.
  useEffect(() => {
    if (plausible) rememberPendingInvite(code);
  }, [code, plausible]);

  useEffect(() => {
    if (!user) return;
    if (!plausible) {
      setPhase('invalid');
      return;
    }
    let cancelled = false;
    setPhase('checking');

    void (async () => {
      try {
        const resolved = await resolveInvite(code);
        if (cancelled) return;
        if (!resolved) {
          clearPendingInvite();
          setPhase('invalid');
          return;
        }
        // A member who opens the link again should land in the group, not on a card.
        if (await isMemberOf(resolved.groupId, user.uid)) {
          if (cancelled) return;
          clearPendingInvite();
          navigate(`/g/${resolved.groupId}`);
          return;
        }
        setInvite(resolved);
        setPhase('ready');
      } catch {
        if (!cancelled) setPhase('failed');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [code, user, plausible, attempt]);

  const decline = () => {
    clearPendingInvite();
    navigate('/');
  };

  const join = async () => {
    if (!user || joining) return;
    setJoining(true);
    setJoinError(null);
    try {
      const groupId = await joinGroupByCode({
        uid: user.uid,
        displayName: user.displayName?.trim() || user.email?.trim() || '',
        photoURL: user.photoURL ?? '',
        inviteCode: code,
      });
      clearPendingInvite();
      navigate(`/g/${groupId}`);
    } catch (err) {
      const errorCode = err instanceof AppError ? err.code : 'generic';
      // The write is answered with permission-denied when the membership already exists
      // (`memberUids` may not grow by zero), which for the reader means "you are in".
      if (errorCode === 'already_member' && invite) {
        clearPendingInvite();
        navigate(`/g/${invite.groupId}`);
        return;
      }
      setJoinError(
        errorCode === 'invalid_code' ? t('invite.invalid.body') : t('error.generic'),
      );
      setJoining(false);
    }
  };

  if (!plausible) {
    return <Notice title={t('invite.invalid.title')} body={t('invite.invalid.body')} onBack={decline} />;
  }

  if (!user) {
    return (
      <section className="mx-auto w-full max-w-md py-6">
        <div className="space-y-5 rounded-3xl border border-border bg-surface p-6 text-center">
          <span
            aria-hidden="true"
            className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary-soft text-2xl font-bold text-secondary"
          >
            G
          </span>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold">{t('invite.landing.title')}</h1>
            {emulator ? null : (
              <p className="text-balance text-muted">{t('invite.landing.body')}</p>
            )}
          </div>

          <p className="numeric rounded-xl bg-neutral px-3 py-2 text-sm tracking-[0.2em] text-muted">
            {t('invite.code', { code })}
          </p>

          {emulator ? (
            <EmulatorLogin />
          ) : (
            <button
              type="button"
              onClick={() => void signIn()}
              disabled={loading || !configured}
              className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? t('state.loading') : t('action.signIn')}
            </button>
          )}

          {!configured ? (
            <p className="rounded-xl border border-border px-4 py-3 text-left text-sm text-muted">
              {t('login.missingConfig', { vars: missingConfigVars.join(', ') })}
            </p>
          ) : null}

          {authError ? (
            <p role="alert" className="rounded-xl border border-danger/30 bg-primary-soft px-4 py-3 text-left text-sm text-danger">
              {authErrorKey(authError) ? t(authErrorKey(authError) as TranslationKey) : t('state.error')}{' '}
              <span className="numeric opacity-70">({authError})</span>
            </p>
          ) : null}

          <button type="button" onClick={decline} className="text-sm text-muted underline-offset-4 hover:underline">
            {t('invite.decline')}
          </button>
        </div>
      </section>
    );
  }

  if (phase === 'invalid') {
    return <Notice title={t('invite.invalid.title')} body={t('invite.invalid.body')} onBack={decline} />;
  }

  if (phase === 'failed') {
    return (
      <Notice
        title={t('invite.failed.title')}
        body={t('state.loadFailed')}
        onBack={decline}
        extra={
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface hover:bg-primary-hover"
          >
            {t('invite.retry')}
          </button>
        }
      />
    );
  }

  if (phase === 'checking' || !invite) {
    return (
      <section className="mx-auto w-full max-w-md py-6">
        <p className="rounded-3xl border border-border bg-surface p-6 text-center text-muted">
          {t('invite.checking')}
        </p>
      </section>
    );
  }

  const groupName = invite.groupName.trim() || t('invite.unknownGroup');
  // Google accounts always carry a name; a bare email/password account may not, and
  // "You will join as ." is worse than saying nothing.
  const viewerName = user.displayName?.trim() || user.email?.trim() || '';

  return (
    <section className="mx-auto w-full max-w-md py-6">
      <div className="space-y-5 rounded-3xl border border-border bg-surface p-6 text-center">
        <span
          aria-hidden="true"
          className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary-soft text-2xl font-bold text-secondary"
        >
          G
        </span>
        <div className="space-y-2">
          <h1 className="font-display text-2xl font-bold">{t('invite.confirm.title', { group: groupName })}</h1>
          <p className="text-balance text-muted">
            {viewerName
              ? t('invite.confirm.body', { user: viewerName })
              : t('invite.confirm.bodyNoName')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void join()}
          disabled={joining}
          className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {joining ? t('invite.joining') : t('invite.join')}
        </button>
        <button type="button" onClick={decline} disabled={joining} className="text-sm text-muted underline-offset-4 hover:underline">
          {t('invite.decline')}
        </button>

        {joinError ? (
          <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">
            {joinError}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function Notice({
  title,
  body,
  onBack,
  extra,
}: {
  title: string;
  body: string;
  onBack: () => void;
  extra?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="mx-auto w-full max-w-md py-6">
      <div className="space-y-4 rounded-3xl border border-border bg-surface p-6">
        <h1 className="font-display text-xl font-bold">{title}</h1>
        <p className="text-muted">{body}</p>
        {extra}
        <button type="button" onClick={onBack} className="text-sm text-muted underline-offset-4 hover:underline">
          {t('invite.toGroups')}
        </button>
      </div>
    </section>
  );
}
