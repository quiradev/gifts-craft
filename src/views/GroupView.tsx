import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { subscribeGroup, isMemberOf, subscribeMembers } from '../data/groups';
import type { Group, Member, Role } from '../data/groups';
import { forgetGroup } from '../data/groupAdmin';
import { subscribeWishes } from '../data/wishes';
import type { WishFeed } from '../data/wishes';
import { WISH_IMAGE_REF, needsEveryWishState, redactFor } from '../lib/wishes';
import { readWishImage } from '../data/wishImages';
import type { Wish } from '../lib/wishes';
import { navigate } from '../app/router';
import { resolveTab, visibleTabs } from '../app/groupTabs';
import type { GroupTab } from '../app/router';
import { WishesTab } from './group/WishesTab';
import { DrawTab } from './group/DrawTab';
import { MembersTab } from './group/MembersTab';
import { SettingsTab } from './group/SettingsTab';
import { MemberPage } from './group/MemberPage';
import { RevealOverlay } from '../components/RevealOverlay';
import { GroupRules } from '../components/GroupRules';
import { GroupHeader } from '../components/GroupHeader';
import { rulesSignature } from '../lib/rulesSummary';

function revealStorageKey(groupId: string, drawnAtMillis: number): string {
  return `giftscraft.revealed.${groupId}.${drawnAtMillis}`;
}

/** Dismissal is per rules version: change a rule and the dialog comes back for everybody. */
function rulesStorageKey(groupId: string, signature: string): string {
  return `giftscraft.rules.${groupId}.${signature}`;
}

const TAB_LABELS: Record<GroupTab, TranslationKey> = {
  wishes: 'tab.wishes',
  draw: 'tab.draw',
  members: 'tab.members',
  settings: 'tab.settings',
};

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

export function GroupView({ groupId, tab, memberUid }: { groupId: string; tab: GroupTab; memberUid?: string }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [wishes, setWishes] = useState<Wish[]>([]);
  /** Photos picked off a phone, by wish id. Fetched once per wish, only for the ones that have one. */
  const [customImages, setCustomImages] = useState<Record<string, string>>({});
  const fetchedImages = useRef(new Set<string>());
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showReveal, setShowReveal] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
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

  useEffect(() => subscribeMembers(
    groupId,
    setMembers,
    (code) => {
      if (code === 'permission-denied') setRemoved(true);
      else setLoadError(t('state.loadFailed'));
    },
  ), [groupId, t]);

  /**
   * The buyer space of each wish is a separate document, so it is watched per card. The feed
   * is held in a ref because the cards ask for it from an IntersectionObserver callback, not
   * during render.
   */
  const wishFeed = useRef<WishFeed | null>(null);
  const eagerWishStates = needsEveryWishState(group?.settings ?? null);
  /**
   * The board is `wishes` plus one bucket of surprises per *other* member — never the viewer's own,
   * which is theirs to fill and not to read. Members arrive after the group does, so the key decides
   * when the feed is rebuilt.
   */
  const memberKey = members
    .map((member) => member.uid)
    .sort()
    .join(',');
  useEffect(() => {
    const feed = subscribeWishes(
      groupId,
      { viewerUid: user?.uid ?? '', memberUids: memberKey ? memberKey.split(',') : [] },
      setWishes,
      { eager: eagerWishStates },
    );
    wishFeed.current = feed;
    return () => {
      wishFeed.current = null;
      feed.unsubscribe();
    };
  }, [groupId, eagerWishStates, memberKey, user?.uid]);
  const watchWish = useCallback((wishId: string) => wishFeed.current?.watch(wishId), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const viewerUid = user?.uid ?? '';
  const namesByUid = useMemo(
    () => new Map(members.map((member) => [member.uid, member.displayName])),
    [members],
  );

  /**
   * The single place where a viewer's wishes are filtered. Views never receive a field they
   * are not allowed to show, so they cannot leak one by forgetting to check.
   */
  const visibleWishes = useMemo(
    () => wishes.map((wish) => redactFor(wish, viewerUid)),
    [wishes, viewerUid],
  );

  /**
   * `imageUrl == 'media'` is a pointer, not a URL: the picture lives in its own document under the
   * wish and is read here, once, so a list of twenty photos does not carry twenty data URLs in
   * every snapshot. A wish without one never asks.
   */
  useEffect(() => {
    for (const wish of visibleWishes) {
      if (wish.imageUrl !== WISH_IMAGE_REF || fetchedImages.current.has(wish.id)) continue;
      fetchedImages.current.add(wish.id);
      void readWishImage(groupId, wish).then((src) => {
        if (!src) return;
        setCustomImages((current) => ({ ...current, [wish.id]: src }));
      });
    }
  }, [groupId, visibleWishes]);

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
   * The rules dialog is shown once per member and per rules version. If the draw reveal is
   * already on screen it waits: two dialogs at once is how people dismiss the important one.
   */
  useEffect(() => {
    if (!loaded || !group || showReveal || removed) return;
    const signature = rulesSignature(group.settings);
    try {
      if (window.localStorage.getItem(rulesStorageKey(groupId, signature))) return;
    } catch {
      /* private mode: show it anyway */
    }
    setRulesOpen(true);
  }, [loaded, group, showReveal, removed, groupId]);

  const closeRules = () => {
    if (group) {
      try {
        window.localStorage.setItem(rulesStorageKey(groupId, rulesSignature(group.settings)), '1');
      } catch {
        /* ignore */
      }
    }
    setRulesOpen(false);
  };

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
  const exclusionCount = group.exclusions?.length ?? 0;
  const tabs = visibleTabs(group.settings, exclusionCount);
  const activeTab = resolveTab(tab, group.settings, exclusionCount);
  /**
   * Settings is a screen of its own: the tabs below the header would be doors to the board you
   * just left, and the gear would reopen the page you are on. The motion follows the direction of
   * travel — into the settings from the right, back to the board from the left — and it is the
   * only signal the router gives us, so it is read from the previous view.
   */
  const settingsView = activeTab === 'settings';
  const view: 'board' | 'settings' = settingsView ? 'settings' : 'board';
  const previousView = useRef<'board' | 'settings'>('board');
  const enterMotion =
    previousView.current === 'board' && view === 'settings'
      ? 'group-enter-right'
      : previousView.current === 'settings' && view === 'board'
        ? 'group-enter-left'
        : '';

  useEffect(() => {
    previousView.current = view;
  }, [view]);

  /**
   * One member's page is a route, not a dialog: `#/g/<id>/m/<uid>`. It renders instead of the
   * board, with its own way back, so the browser's back button and a reload both behave.
   */
  const pageMember = memberUid ? (members.find((entry) => entry.uid === memberUid) ?? null) : null;
  if (memberUid) {
    return (
      <div className="space-y-5">
        {pageMember ? (
          <MemberPage
            groupId={groupId}
            member={pageMember}
            members={members}
            wishes={visibleWishes}
            viewerUid={viewerUid}
            viewerName={viewerName}
            namesByUid={namesByUid}
            settings={group.settings}
            role={role}
            onWatchWish={watchWish}
            onError={(message) => setToast({ message, tone: 'error' })}
            onInfo={(message) => setToast({ message, tone: 'info' })}
            onBack={() => navigate(`/g/${groupId}/wishes`)}
          />
        ) : (
          <p className="text-muted">{t('error.generic')}</p>
        )}
        {toast ? <Toast message={toast.message} tone={toast.tone} /> : null}
      </div>
    );
  }

  return (
    <div key={view} className={`space-y-5 ${enterMotion}`}>
      <GroupHeader
        groupId={groupId}
        name={group.name}
        inviteCode={group.inviteCode}
        tab={tab}
        onShowRules={() => setRulesOpen(true)}
        variant={settingsView ? 'settings' : 'board'}
      />

      {removed ? <RemovedNotice onForget={forget} /> : null}

      {removed || settingsView ? null : (
        <nav className="flex gap-2 overflow-x-auto border-b border-border pb-2">
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(`/g/${groupId}/${id}`)}
              aria-current={activeTab === id}
              className={`touch-target shrink-0 rounded-full px-4 text-sm font-semibold ${
                activeTab === id ? 'bg-secondary text-neutral' : 'text-muted hover:text-secondary'
              }`}
            >
              {t(TAB_LABELS[id])}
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

      {activeTab === 'wishes' ? (
        <WishesTab
          groupId={groupId}
          settings={group.settings}
          members={members}
          wishes={visibleWishes}
          viewerUid={viewerUid}
          viewerName={viewerName}
          namesByUid={namesByUid}
          role={role}
          customImages={customImages}
          onWatchWish={watchWish}
          onError={(message) => setToast({ message, tone: 'error' })}
          onInfo={(message) => setToast({ message, tone: 'info' })}
        />
      ) : null}

      {activeTab === 'draw' ? (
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

      {activeTab === 'members' ? (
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

      {activeTab === 'settings' ? (
        <SettingsTab
          group={group}
          isAdmin={isAdmin}
          isOwner={role === 'owner'}
          onError={(message) => setToast({ message, tone: 'error' })}
          onSaved={() => setToast({ message: t('common.saved'), tone: 'info' })}
          onDeleted={() => navigate('/')}
        />
      ) : null}

      <GroupRules
        open={rulesOpen}
        onClose={closeRules}
        groupName={group.name}
        settings={group.settings}
      />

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
