import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { subscribeGroup, isMemberOf, subscribeMembers } from '../data/groups';
import type { Group, Member, Role } from '../data/groups';
import { forgetGroup } from '../data/groupAdmin';
import { subscribeWishes } from '../data/wishes';
import { redactFor } from '../lib/wishes';
import type { Wish } from '../lib/wishes';
import { navigate } from '../app/router';
import type { GroupTab } from '../app/router';
import { WishesTab } from './group/WishesTab';
import { DrawTab } from './group/DrawTab';
import { MembersTab } from './group/MembersTab';
import { SettingsTab } from './group/SettingsTab';
import { RevealOverlay } from '../components/RevealOverlay';
import { ShareInvite } from '../components/ShareInvite';

function revealStorageKey(groupId: string, drawnAtMillis: number): string {
  return `giftscraft.revealed.${groupId}.${drawnAtMillis}`;
}

const TABS: { id: GroupTab; label: TranslationKey }[] = [
  { id: 'wishes', label: 'tab.wishes' },
  { id: 'draw', label: 'tab.draw' },
  { id: 'members', label: 'tab.members' },
  { id: 'settings', label: 'tab.settings' },
];

function Toast({ message, tone }: { message: string; tone: 'error' | 'info' }) {
  return (
    <p
      role="status"
      className={`rounded-xl px-4 py-3 text-sm ${
        tone === 'error' ? 'bg-primary-soft text-danger' : 'bg-neutral text-secondary'
      }`}
    >
      {message}
    </p>
  );
}

function RemovedNotice({ onForget }: { onForget: () => void }) {
  const { t } = useI18n();
  return (
    <section className="space-y-3 rounded-2xl border border-danger/40 bg-surface p-4">
      <p className="font-semibold text-danger">{t('group.removed.title')}</p>
      <p className="text-sm text-muted">{t('group.removed.body')}</p>
      <button
        type="button"
        onClick={onForget}
        className="touch-target rounded-xl border border-danger px-4 text-sm font-semibold text-danger"
      >
        {t('group.removed.action')}
      </button>
    </section>
  );
}

export function GroupView({ groupId, tab }: { groupId: string; tab: GroupTab }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [memberRecords, setMemberRecords] = useState<Member[]>([]);
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showReveal, setShowReveal] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'error' | 'info' } | null>(null);

  /**
   * Being removed from a group (or arriving at one you are not in) is answered by Firestore with
   * `permission-denied`, which is not a failure to report as one. The screen keeps whatever the
   * session already had, stops receiving anything new — the listeners are dead — and offers the
   * one write that is still yours: dropping the group from your own list.
   */
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void isMemberOf(groupId, user.uid).then((member) => {
      if (!cancelled && !member) setRemoved(true);
    });
    return () => {
      cancelled = true;
    };
  }, [groupId, user]);

  useEffect(
    () =>
      subscribeGroup(
        groupId,
        (next) => {
          setGroup(next);
          setLoaded(true);
        },
        (code) => {
          if (code === 'permission-denied') {
            setRemoved(true);
            setLoaded(true);
            return;
          }
          setLoadError(t('state.loadFailed'));
          setLoaded(true);
        },
      ),
    [groupId, t],
  );

  useEffect(
    () =>
      subscribeMembers(
        groupId,
        setMemberRecords,
        (code) => {
          if (code === 'permission-denied') setRemoved(true);
          else setLoadError(t('state.loadFailed'));
        },
      ),
    [groupId, t],
  );
  useEffect(() => subscribeWishes(groupId, setWishes), [groupId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /**
   * La ficha de miembro ya no se borra al salir (es el registro de quién pasó por el grupo), así que
   * «los miembros» y «las fichas» dejan de ser lo mismo: quien manda es `memberUids`. Los nombres, en
   * cambio, se resuelven contra todas las fichas — un regalo ya comprado para quien se fue sigue
   * teniendo nombre.
   */
  const viewerUid = user?.uid ?? '';
  const members = useMemo(
    () => memberRecords.filter((record) => (group?.memberUids ?? []).includes(record.uid)),
    [memberRecords, group],
  );
  const namesByUid = useMemo(
    () => new Map(memberRecords.map((member) => [member.uid, member.displayName])),
    [memberRecords],
  );

  /**
   * The single place where a viewer's wishes are filtered. Views never receive a field they
   * are not allowed to show, so they cannot leak one by forgetting to check.
   */
  const visibleWishes = useMemo(
    () => wishes.map((wish) => redactFor(wish, viewerUid)),
    [wishes, viewerUid],
  );

  const drawnAtMillis = group?.assignmentsDrawnAt?.toMillis() ?? 0;
  const recipientUid = group?.assignments?.[viewerUid]?.[0] ?? null;
  const recipient = recipientUid ? (members.find((member) => member.uid === recipientUid) ?? null) : null;

  /**
   * The card is dealt once per member per draw. The key includes the draw timestamp, so
   * re-drawing brings the animation back for everybody — which is exactly when it should.
   */
  useEffect(() => {
    if (!recipientUid || drawnAtMillis === 0) return;
    try {
      if (window.localStorage.getItem(revealStorageKey(groupId, drawnAtMillis))) return;
    } catch {
      /* private mode: show it anyway */
    }
    setShowReveal(true);
  }, [recipientUid, drawnAtMillis, groupId]);

  /**
   * The only write a removed member can still make: their own profile, which is the single
   * place that still names the group in their account.
   */
  const forget = async () => {
    if (user) {
      await forgetGroup(groupId, user.uid).catch(() => undefined);
    }
    navigate('/');
  };

  const closeReveal = () => {
    try {
      window.localStorage.setItem(revealStorageKey(groupId, drawnAtMillis), '1');
    } catch {
      /* ignore */
    }
    setShowReveal(false);
  };

  if (!loaded) return <p className="text-muted">{t('state.loading')}</p>;
  if (!group) {
    return (
      <div className="space-y-5">
        <a href="#/" className="text-sm text-muted">
          ← {t('home.title')}
        </a>
        {removed ? <RemovedNotice onForget={forget} /> : <p className="text-muted">{t('error.generic')}</p>}
      </div>
    );
  }

  const role: Role =
    group.ownerUid === viewerUid ? 'owner' : group.adminUids?.includes(viewerUid) ? 'admin' : 'member';
  const isAdmin = role !== 'member';
  const viewerName = namesByUid.get(viewerUid) ?? user?.displayName ?? '';

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <a href="#/" className="text-sm text-muted">
          ← {t('home.title')}
        </a>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold">{group.name}</h1>
          <div className="flex items-center gap-2">
            <p className="text-sm text-muted">
              {t('settings.invite')}: <span className="numeric tracking-[0.2em]">{group.inviteCode}</span>
            </p>
            <ShareInvite compact code={group.inviteCode} groupName={group.name} />
          </div>
        </div>
      </header>

      {removed ? <RemovedNotice onForget={forget} /> : null}

      {removed ? null : (
        <nav className="flex gap-2 overflow-x-auto border-b border-border pb-2">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => navigate(`/g/${groupId}/${entry.id}`)}
              aria-current={tab === entry.id}
              className={`touch-target shrink-0 rounded-full px-4 text-sm font-semibold ${
                tab === entry.id ? 'bg-secondary text-neutral' : 'text-muted hover:text-secondary'
              }`}
            >
              {t(entry.label)}
            </button>
          ))}
        </nav>
      )}

      {loadError ? (
        <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">
          {loadError}
        </p>
      ) : null}

      {toast ? <Toast message={toast.message} tone={toast.tone} /> : null}

      {tab === 'wishes' ? (
        <WishesTab
          groupId={groupId}
          settings={group.settings}
          members={members}
          wishes={visibleWishes}
          viewerUid={viewerUid}
          viewerName={viewerName}
          namesByUid={namesByUid}
          role={role}
          onError={(message) => setToast({ message, tone: 'error' })}
        />
      ) : null}

      {tab === 'draw' ? (
        <DrawTab
          group={group}
          members={members}
          viewerUid={viewerUid}
          isAdmin={isAdmin}
          isOwner={role === 'owner'}
          onError={(message) => setToast({ message, tone: 'error' })}
          onInfo={(message) => setToast({ message, tone: 'info' })}
        />
      ) : null}

      {tab === 'members' ? (
        <MembersTab
          group={group}
          members={members}
          viewerUid={viewerUid}
          isOwner={role === 'owner'}
          canRemove={!removed && isAdmin}
          frozen={removed}
          onError={(message) => setToast({ message, tone: 'error' })}
          onLeft={() => navigate('/')}
          onRemoved={(name) => setToast({ message: t('members.removedToast', { name }), tone: 'info' })}
        />
      ) : null}

      {tab === 'settings' ? (
        <SettingsTab
          group={group}
          isAdmin={isAdmin}
          isOwner={role === 'owner'}
          onError={(message) => setToast({ message, tone: 'error' })}
          onSaved={() => setToast({ message: t('common.saved'), tone: 'info' })}
          onDeleted={() => navigate('/')}
        />
      ) : null}

      <RevealOverlay
        open={showReveal}
        members={members}
        recipient={recipient}
        wishes={visibleWishes.filter((wish) => wish.recipientUid === recipientUid)}
        onClose={closeReveal}
        onOpenList={() => {
          closeReveal();
          navigate(`/g/${groupId}/wishes`);
        }}
      />
    </div>
  );
}
