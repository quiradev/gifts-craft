import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { subscribeGroup, isMemberOf, subscribeMembers } from '../data/groups';
import type { Group, Member, Role } from '../data/groups';
import { forgetGroup } from '../data/groupAdmin';
import { subscribeWishes, fetchWishStates } from '../data/wishes';
import type { WishFeed } from '../data/wishes';
import { WISH_IMAGE_REF, needsEveryWishState, redactFor } from '../lib/wishes';
import { canSeeGiftPrice, giversByRecipient, redactGiftPrice } from '../lib/audience';
import { subscribeWishImage } from '../data/wishImages';
import { subscribeHiddenCount } from '../data/hiddenWishes';
import type { Wish } from '../lib/wishes';
import { navigate } from '../app/router';
import { resolveTab, visibleTabs } from '../app/groupTabs';
import type { GroupTab } from '../app/router';
import { WishesTab } from './group/WishesTab';
import { DrawTab } from './group/DrawTab';
import { MembersTab } from './group/MembersTab';
import { SettingsTab } from './group/SettingsTab';
import { ExpensesTab } from './group/ExpensesTab';
import { AssociationsPanel } from './group/AssociationsPanel';
import { useAssociations } from '../lib/useAssociations';
import { MemberPage } from './group/MemberPage';
import { SecretRoom } from './group/SecretRoom';
import { TeamRoom } from './group/TeamRoom';
import { CeremonyIdle, CeremonyScreen } from './group/CeremonyScreen';
import { RevealScreen } from './group/RevealScreen';
import { canShowReveal } from '../lib/reveal';
import { subscribeCeremony, startCeremony, saveCeremonyPrivate, patchCeremony } from '../data/ceremony';
import {
  buildCeremonyGifts,
  buildCeremonyPrivateGifts,
  ceremonyModeFor,
  startCeremonyState,
} from '../lib/ceremony';
import type { CeremonyState } from '../lib/ceremony';
import { coordinationAvailable } from '../lib/coordination';
import { canViewMemberList, wishListGate } from '../lib/drawGate';
import { collectiveContext } from '../lib/collectiveMode';
import { ListLock } from '../components/ListLock';
import { RevealOverlay } from '../components/RevealOverlay';
import { subscribeAssignment } from '../data/assignments';
import { hasSeenDraw, markDrawSeen } from '../data/drawSeen';
import { GroupRules } from '../components/GroupRules';
import { GroupHeader } from '../components/GroupHeader';
import { GroupTabs } from '../components/GroupTabs';
import { rulesSignature } from '../lib/rulesSummary';
import { Icon } from '../components/Icon';

/** `group-enter-*` runs for 220 ms (`src/styles/app.css`); the class is dropped just after. */
const MOTION_MS = 280;

function revealStorageKey(groupId: string, drawnAtMillis: number): string {
  return `giftscraft.revealed.${groupId}.${drawnAtMillis}`;
}

/** Dismissal is per rules version: change a rule and the dialog comes back for everybody. */
function rulesStorageKey(groupId: string, signature: string): string {
  return `giftscraft.rules.${groupId}.${signature}`;
}


function Toast({
  message,
  tone,
  onDismiss,
}: {
  message: string;
  tone: 'error' | 'info';
  onDismiss?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[70] flex justify-center px-4">
      <div
        role={tone === 'error' ? 'alert' : 'status'}
        aria-live={tone === 'error' ? 'assertive' : 'polite'}
        className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-lg ${
          tone === 'error'
            ? 'border-danger/40 bg-surface text-danger'
            : 'border-border bg-surface text-secondary'
        }`}
      >
        <span className="min-w-0 flex-1 break-words">{message}</span>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('common.close')}
            className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:text-secondary"
          >
            <Icon name="close" size={16} />
          </button>
        ) : null}
      </div>
    </div>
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

export function GroupView({
  groupId,
  tab,
  memberUid,
  secretRoom = false,
  teamId,
  teamRoom = false,
}: {
  groupId: string;
  tab: GroupTab;
  memberUid?: string;
  secretRoom?: boolean;
  teamId?: string;
  teamRoom?: boolean;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [wishesLoaded, setWishesLoaded] = useState(false);
  /** Photos picked off a phone, by wish id. Fetched once per wish, only for the ones that have one. */
  const [customImages, setCustomImages] = useState<Record<string, string>>({});
  /**
   * How many wishes are hidden from the viewer: the number their own list is allowed to know
   * (`data/hiddenWishes.ts`). One document, one listener, and nothing else leaves the buyer space.
   */
  const [hiddenForMe, setHiddenForMe] = useState(0);
  const photoSubs = useRef(new Map<string, { signature: string; unsubscribe: () => void }>());
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showReveal, setShowReveal] = useState(false);
  /** Lo que el sorteo me ha asignado; solo lo sé yo, ni el creador ni los admins leen esto. */
  const [myRecipients, setMyRecipients] = useState<string[]>([]);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [ceremony, setCeremony] = useState<CeremonyState | null>(null);
  /** Pestaña interna de Entrega: la partida en vivo o la puntuación. `null` = la que toque. */
  const [ceremonyPaneChoice, setCeremonyPaneChoice] = useState<'live' | 'score' | null>(null);
  const ceremonyPane =
    ceremonyPaneChoice ?? (!ceremony?.active && canShowReveal(ceremony) ? 'score' : 'live');
  const [removed, setRemoved] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'error' | 'info' } | null>(null);

  /**
   * Subgroups and associations are only reachable in a `directed` topology (`visibleTabs`), but the
   * hook is called unconditionally: a tab that mounts a hook conditionally is how React loses the
   * hook order between renders. Inside the hook, an empty group id subscribes to nothing.
   */
  const associationData = useAssociations(groupId);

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

  useEffect(() => subscribeCeremony(groupId, setCeremony), [groupId]);

  // Al empezar o cerrar la entrega se vuelve a la vista que toque: la partida en vivo si está
  // abierta y la puntuación en cuanto se cierra.
  const ceremonyActive = ceremony?.active === true;
  useEffect(() => {
    setCeremonyPaneChoice(null);
  }, [ceremonyActive]);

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
  // The Expenses tab totals every gift, so opening it must subscribe every state even in a
  // group with no budget or gift cap (where the board would otherwise stay lazy).
  const eagerWishStates = tab === 'expenses' || needsEveryWishState(group?.settings ?? null);
  /**
   * The board is `wishes` plus one bucket of surprises per *other* member — never the viewer's own,
   * which is theirs to fill and not to read. Members arrive after the group does, so the key decides
   * when the feed is rebuilt.
   */
  const memberKey = members
    .map((member) => member.uid)
    .sort()
    .join(',');
  const viewerUid = user?.uid ?? '';

  /**
   * Mi asignación vive en `groups/{gid}/assignments/{uid}` y solo yo puedo leerla. Se vuelve a
   * suscribir cuando cambia el sorteo (`assignmentsId`) y se vacía si el sorteo ya no vale.
   */
  useEffect(() => {
    if (!viewerUid || !group) {
      setMyRecipients([]);
      return;
    }
    return subscribeAssignment(
      groupId,
      viewerUid,
      group.assignmentsId,
      setMyRecipients,
      () => setMyRecipients([]),
    );
  }, [groupId, viewerUid, group?.assignmentsId]);

  /**
   * Which other lists the viewer may see: all of them outside draw groups, none before the draw,
   * and only the assigned recipient's afterwards (`lib/drawGate.ts`).
   */
  const gate = useMemo(
    () =>
      wishListGate({
        settings: group?.settings ?? null,
        viewerUid,
        assignments: { [viewerUid]: myRecipients },
      }),
    [group?.settings, myRecipients, viewerUid],
  );
  /**
   * In a draw group Firestore only lets the viewer query their own list and the assigned
   * recipient's, so the feed carries those recipients instead of asking for the whole collection.
   */
  const listRecipients = useMemo(() => {
    if (gate.kind === 'open') return undefined;
    if (!viewerUid) return [];
    return gate.kind === 'locked' ? [viewerUid] : [viewerUid, ...gate.recipientUids];
  }, [gate, viewerUid]);
  useEffect(() => {
    // Wait for the group: before it loads `gate` is `open`, and asking for the whole collection
    // in a draw group is exactly the query the rules deny. The listener starts once the settings
    // and assignments are known.
    if (!loaded || !group) return;
    setWishesLoaded(false);
    const feed = subscribeWishes(
      groupId,
      {
        viewerUid: user?.uid ?? '',
        memberUids: memberKey ? memberKey.split(',') : [],
        listRecipients,
      },
      (next) => {
        setWishes(next);
        setWishesLoaded(true);
      },
      {
        eager: eagerWishStates,
        onError: () => {
          setWishesLoaded(true);
          setLoadError(t('state.loadFailed'));
        },
      },
    );
    wishFeed.current = feed;
    return () => {
      wishFeed.current = null;
      feed.unsubscribe();
    };
  }, [groupId, loaded, group, eagerWishStates, memberKey, user?.uid, listRecipients]);
  const watchWish = useCallback((wishId: string) => wishFeed.current?.watch(wishId), []);

  const viewerUidForHidden = user?.uid ?? '';
  useEffect(
    () => (viewerUidForHidden ? subscribeHiddenCount(groupId, viewerUidForHidden, setHiddenForMe) : undefined),
    [groupId, viewerUidForHidden],
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const namesByUid = useMemo(
    () => new Map(members.map((member) => [member.uid, member.displayName])),
    [members],
  );

  /**
   * The single place where a viewer's wishes are filtered. Views never receive a field they
   * are not allowed to show, so they cannot leak one either by forgetting to check.
   *
   * Two independent redactions: the recipient never gets the buyer space (`redactFor`), and the
   * price is hidden from everybody but the buyers whenever the topology says one person pays
   * (`docs/…`, `src/lib/audience.ts`). The state is hidden for the recipient and *nulled* for the
   * rest of the group: "reserved" stays readable, the amount does not.
   */
  // Solo conozco mi propia asignación: es lo único que las reglas me dejan leer.
  const giversFor = useMemo(
    () => giversByRecipient({ [viewerUid]: myRecipients }),
    [viewerUid, myRecipients],
  );
  const viewerIsAdmin = useMemo(
    () => group?.ownerUid === viewerUid || members.some((member) => member.uid === viewerUid && member.role !== 'member'),
    [group?.ownerUid, members, viewerUid],
  );
  const visibleWishes = useMemo(
    () =>
      wishes.map((wish) => {
        const visible = canSeeGiftPrice({
          settings: group?.settings ?? null,
          wish,
          viewerUid,
          isAdmin: viewerIsAdmin,
          assignedGivers: giversFor[wish.recipientUid] ?? [],
        });
        return redactGiftPrice(redactFor(wish, viewerUid), visible);
      }),
    [wishes, viewerUid, group?.settings, viewerIsAdmin, giversFor],
  );

  /**
   * `imageUrl == 'media'` is a pointer, not a URL: the picture lives in its own document under the
   * wish. A listener per such wish keeps the card in step with the save, because the marker is
   * written before the photo document exists (an edit writes the wish, then the photo) and a
   * one-shot read came back empty and left the card on initials forever.
   *
   * The effect is keyed by the signature of the wishes that actually carry the marker, so ordinary
   * snapshots of the board do not tear down and reopen a listener (and re-read) twenty photos.
   */
  useEffect(() => {
    const media = visibleWishes.filter((wish) => wish.imageUrl === WISH_IMAGE_REF);
    const desired = new Map(
      media.map((wish) => [
        wish.id,
        {
          wish,
          signature: `${wish.id}:${wish.recipientUid}:${wish.createdByUid}:${wish.type ?? ''}`,
        },
      ]),
    );

    for (const [id, entry] of [...photoSubs.current]) {
      const want = desired.get(id);
      if (want && want.signature === entry.signature) continue;
      entry.unsubscribe();
      photoSubs.current.delete(id);
      if (!want) {
        setCustomImages((current) => {
          if (!(id in current)) return current;
          const next = { ...current };
          delete next[id];
          return next;
        });
      }
    }

    for (const [id, { wish, signature }] of desired) {
      if (photoSubs.current.has(id)) continue;
      const unsubscribe = subscribeWishImage(groupId, wish, (src) => {
        setCustomImages((current) => {
          if (src) {
            if (current[id] === src) return current;
            return { ...current, [id]: src };
          }
          if (!(id in current)) return current;
          const next = { ...current };
          delete next[id];
          return next;
        });
      });
      photoSubs.current.set(id, { signature, unsubscribe });
    }
  }, [groupId, visibleWishes]);

  useEffect(
    () => () => {
      for (const entry of photoSubs.current.values()) entry.unsubscribe();
      photoSubs.current.clear();
    },
    [],
  );

  const drawnAtMillis = group?.assignmentsDrawnAt?.toMillis() ?? 0;
  const revealRecipients = useMemo(
    () => members.filter((member) => myRecipients.includes(member.uid)),
    [members, myRecipients],
  );
  const revealCollective = group
    ? collectiveContext({
        settings: group.settings,
        teams: associationData.teams,
        viewerUid,
        recipientUids: revealRecipients.map((member) => member.uid),
      })
    : null;
  /**
   * The card is dealt once per member per draw. The key includes the draw timestamp, so
   * re-drawing brings the animation back for everybody — which is exactly when it should.
   */
  useEffect(() => {
    if (myRecipients.length === 0 || drawnAtMillis === 0) return;
    try {
      if (window.localStorage.getItem(revealStorageKey(groupId, drawnAtMillis))) return;
    } catch {
      /* private mode: show it anyway */
    }
    let cancelled = false;
    void hasSeenDraw(groupId, viewerUid, String(drawnAtMillis)).then((seen) => {
      if (!cancelled && !seen) setShowReveal(true);
    });
    return () => {
      cancelled = true;
    };
  }, [myRecipients.length, drawnAtMillis, groupId, viewerUid]);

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

  const settingsView = group
    ? resolveTab(tab, group.settings, group.exclusions?.length ?? 0) === 'settings'
    : false;
  const view: 'board' | 'settings' = settingsView ? 'settings' : 'board';
  const previousView = useRef<'board' | 'settings'>('board');
  const previousTab = useRef(tab);
  const previousPane = useRef(ceremonyPane);
  /**
   * Which way the last screen move came in, held in state so it can be taken away again.
   *
   * This is not cosmetic. A `transform` — including the identity matrix an animation leaves behind
   * when it fills — makes its element the **containing block for every `position: fixed`
   * descendant** (CSS Transforms §3). Left applied, the phone's tab bar is positioned against the
   * content instead of the screen: on a short board it hangs with a hole under it (`fixed inset-x-0
   * bottom-0` resolving to the bottom of the content box, the page showing below), and on a board
   * taller than the screen it lands off-screen entirely. The animation is 220 ms, so the class is
   * dropped a frame after it ends and no transform survives it — which also protects any sheet
   * opened later, because sheets are not portalled.
   *
   * Board ↔ settings keeps its sideways direction; moving between tabs or between the two views of
   * Entrega uses a shorter, gentler rise so the screen does not just snap in.
   */
  const [motion, setMotion] = useState('');
  useEffect(() => {
    const fromView = previousView.current;
    const fromTab = previousTab.current;
    const fromPane = previousPane.current;
    previousView.current = view;
    previousTab.current = tab;
    previousPane.current = ceremonyPane;
    if (fromView === view && fromTab === tab && fromPane === ceremonyPane) return;
    setMotion(
      fromView !== view
        ? fromView === 'board'
          ? 'group-enter-right'
          : 'group-enter-left'
        : 'screen-enter',
    );
    const timer = window.setTimeout(() => setMotion(''), MOTION_MS);
    return () => window.clearTimeout(timer);
  }, [view, tab, ceremonyPane]);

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
    if (viewerUid && drawnAtMillis) {
      void markDrawSeen(groupId, viewerUid, String(drawnAtMillis));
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
  const baseTabs = visibleTabs(group.settings, exclusionCount, { isAdmin });
  // La pestaña Entrega está siempre disponible: en reposo muestra la fecha prevista y que aún
  // no se ha iniciado; mientras hay ceremonia, la partida en vivo con su puntuación dentro.
  const tabs = [...baseTabs, 'ceremony' as const];
  const resolvedTab = resolveTab(tab, group.settings, exclusionCount, { isAdmin });
  const activeTab = tab === 'ceremony' ? ('ceremony' as const) : resolvedTab;
  const showScorePane = ceremony !== null && (ceremony.active || canShowReveal(ceremony));
  const startCeremonyHere = async (openerUid: string, giftCount = 1) => {
    const mode = ceremonyModeFor(group.settings);
    const selfOpener = mode === 'reyes' && openerUid === viewerUid;
    let gifts = selfOpener ? [] : buildCeremonyGifts(visibleWishes, openerUid, mode);
    // En amigo invisible las listas ajenas no se leen: el gestor fija el número de regalos
    // (contador) al iniciar; se crean genéricos sin título ni autor.
    if (mode === 'amigo_invisible') {
      const count = Math.max(1, Math.min(20, Math.floor(giftCount)));
      gifts = Array.from({ length: count }, (_, index) => ({
        id: `gift-${Date.now()}-${index + 1}`,
        opened: false,
        guessedById: null,
      }));
    }
    const nextState = startCeremonyState({ mode, managerId: viewerUid, openerId: openerUid, gifts });
    // Una entrega nueva conserva los premios (trofeo/castigo y modalidad) de la anterior.
    if (ceremony && !ceremony.active) {
      if (ceremony.prizes) nextState.prizes = ceremony.prizes;
      if (ceremony.prizeMode) nextState.prizeMode = ceremony.prizeMode;
      if (ceremony.revealByTeams) nextState.revealByTeams = ceremony.revealByTeams;
    }
    await startCeremony(group.id, nextState);
    if (selfOpener) {
      // El gestor que abre su propio turno no puede ver el estado de su lista hasta que la
      // ceremonia está activa y él es el abridor (regla `ceremonyOpenerReyes`). Con la
      // ceremonia ya creada se lee su estado y se construyen sus regalos.
      const ownStates = await fetchWishStates(
        group.id,
        visibleWishes.filter((wish) => wish.recipientUid === viewerUid).map((wish) => wish.id),
      );
      const hydrated = visibleWishes.map((wish) =>
        wish.recipientUid === viewerUid ? { ...wish, state: ownStates.get(wish.id) ?? null } : wish,
      );
      const built = buildCeremonyGifts(hydrated, viewerUid, 'reyes');
      if (built.length > 0) {
        await patchCeremony(group.id, { gifts: built }).catch(() => undefined);
      }
      await saveCeremonyPrivate(
        group.id,
        buildCeremonyPrivateGifts(hydrated, viewerUid, 'reyes'),
      ).catch(() => undefined);
      return;
    }
    await saveCeremonyPrivate(
      group.id,
      buildCeremonyPrivateGifts(visibleWishes, openerUid, mode),
    ).catch(() => undefined);
  };

  /**
   * One member's page is a route, not a dialog: `#/g/<id>/m/<uid>`. It renders instead of the
   * board, with its own way back, so the browser's back button and a reload both behave.
   */
  const pageMember = memberUid ? (members.find((entry) => entry.uid === memberUid) ?? null) : null;
  /**
   * La sala secreta de una persona: nunca la propia (el destinatario no puede verla) y solo cuando
   * el grupo coordina. Cualquier otro caso cae en la ficha del miembro, que es la pantalla de la
   * que se sale.
   */
  const roomMember =
    secretRoom && pageMember && pageMember.uid !== viewerUid && coordinationAvailable(group.settings)
      ? pageMember
      : null;
  if (teamRoom && teamId) {
    const roomTeam = associationData.teams.find((entry) => entry.id === teamId) ?? null;
    if (roomTeam && roomTeam.memberUids.includes(viewerUid)) {
      return (
        <>
          <TeamRoom
            groupId={groupId}
            team={roomTeam}
            members={members}
            settings={group.settings}
            viewerUid={viewerUid}
            onError={(message) => setToast({ message, tone: 'error' })}
            onBack={() => navigate(`/g/${groupId}/wishes`)}
          />
          {toast ? (
            <Toast message={toast.message} tone={toast.tone} onDismiss={() => setToast(null)} />
          ) : null}
        </>
      );
    }
  }
  if (memberUid) {
    /** A list the draw gate does not grant is replaced by the reason, never by an empty list. */
    if (pageMember && !canViewMemberList(gate, viewerUid, pageMember.uid)) {
      const assignedName =
        gate.kind === 'assigned'
          ? gate.recipientUids
              .map((uid) => members.find((member) => member.uid === uid)?.displayName ?? '')
              .filter(Boolean)
              .join(', ')
          : undefined;
      return (
        <div className="mx-auto w-full max-w-5xl space-y-4">
          <button
            type="button"
            onClick={() => navigate(`/g/${groupId}/wishes`)}
            className="-ml-2 flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted hover:text-secondary"
          >
            ← {t('member.back')}
          </button>
          {gate.kind === 'locked' ? (
            <ListLock reason="untilDraw" />
          ) : (
            <ListLock reason="notAssigned" name={assignedName} />
          )}
        </div>
      );
    }
    if (roomMember) {
      return (
        <>
          <SecretRoom
            groupId={groupId}
            recipient={roomMember}
            members={members}
            wishes={visibleWishes}
            settings={group.settings}
            role={role}
            viewerUid={viewerUid}
            viewerName={viewerName}
            customImages={customImages}
            onWatchWish={watchWish}
            onError={(message) => setToast({ message, tone: 'error' })}
            onBack={() => navigate(`/g/${groupId}/m/${roomMember.uid}`)}
          />
          {toast ? (
            <Toast message={toast.message} tone={toast.tone} onDismiss={() => setToast(null)} />
          ) : null}
        </>
      );
    }
    return (
      <div className="screen-enter space-y-5">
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
            giversByRecipient={giversFor}
            customImages={customImages}
            hiddenForMe={hiddenForMe}
            onWatchWish={watchWish}
            onError={(message) => setToast({ message, tone: 'error' })}
            onInfo={(message) => setToast({ message, tone: 'info' })}
            onBack={() => navigate(`/g/${groupId}/wishes`)}
          />
        ) : (
          <p className="text-muted">{t('error.generic')}</p>
        )}
        {toast ? (
          <Toast message={toast.message} tone={toast.tone} onDismiss={() => setToast(null)} />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/*
        Two wrappers carry the entering motion — the title block and the body — and neither holds
        anything `fixed`: the tab bar and the dialogs are siblings, never descendants. That is what
        keeps `position: fixed` resolving against the screen, whatever the animation left applied
        (see `motion` above).
      */}
      <div className={motion}>
        <GroupHeader
          groupId={groupId}
          name={group.name}
          inviteCode={group.inviteCode}
          tab={tab}
          onShowRules={() => setRulesOpen(true)}
          role={role}
          variant={settingsView ? 'settings' : 'board'}
        />
      </div>

      {removed ? <RemovedNotice onForget={forget} /> : null}

      {/* One section is not a navigation: when the rules leave a single screen (a blind bag with no
          money and a roster only for admins, say), the bar would be one button pointing at the page
          you are already on. It comes back by itself the moment a second section applies. */}
      {removed || settingsView || tabs.length <= 1 ? null : (
        <GroupTabs
          groupId={groupId}
          tabs={tabs}
          activeTab={activeTab}
          ceremonyActive={ceremony?.active === true}
        />
      )}

      <div className={`flex flex-col gap-5 ${motion}`}>
        {loadError ? (
          <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">
            {loadError}
          </p>
        ) : null}

        {activeTab === 'wishes' ? (
          <WishesTab
            groupId={groupId}
            settings={group.settings}
            members={members}
            teams={associationData.teams}
            associations={associationData.associations}
            giversFor={giversFor}
            wishes={visibleWishes}
            viewerUid={viewerUid}
            viewerName={viewerName}
            namesByUid={namesByUid}
            role={role}
            customImages={customImages}
            hiddenForMe={hiddenForMe}
            gate={gate}
            ceremony={ceremony}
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
            myRecipients={myRecipients}
            teams={associationData.teams}
            onCreateTeam={async (team) => {
              await associationData.createTeam(team);
            }}
            onUpdateTeam={async (id, team) => {
              await associationData.updateTeam(id, team);
            }}
            onDeleteTeam={(id) => void associationData.deleteTeam(id)}
            onError={(message) => setToast({ message, tone: 'error' })}
            onInfo={(message) => setToast({ message, tone: 'info' })}
          />
        ) : null}

        {activeTab === 'ceremony' ? (
          <div className="space-y-4">
            {showScorePane && ceremony ? (
              // Dos vistas de la misma entrega, como el tablero de Deseos: la partida en vivo y
              // la clasificación con trofeo/castigo. En el móvil ocupa el ancho entero.
              <div
                role="group"
                aria-label={t('ceremony.board.label')}
                className="flex gap-1 rounded-xl border border-border bg-surface p-1 sm:w-fit"
              >
                {(['live', 'score'] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={ceremonyPane === id}
                    onClick={() => setCeremonyPaneChoice(id)}
                    className={`touch-target flex-1 rounded-xl px-3 py-1.5 text-sm font-semibold sm:flex-none ${
                      ceremonyPane === id
                        ? 'bg-secondary text-neutral'
                        : 'text-muted hover:text-secondary'
                    }`}
                  >
                    {t(id === 'live' ? 'ceremony.board.live' : 'ceremony.board.score')}
                  </button>
                ))}
              </div>
            ) : null}

            {ceremonyPane === 'score' && ceremony ? (
              <RevealScreen
                groupId={groupId}
                ceremony={ceremony}
                members={members}
                teams={associationData.teams}
                wishes={visibleWishes}
                viewerUid={viewerUid}
                isAdmin={isAdmin}
                onError={(message) => setToast({ message, tone: 'error' })}
              />
            ) : ceremony?.active ? (
              <CeremonyScreen
                groupId={groupId}
                ceremony={ceremony}
                members={members}
                wishes={visibleWishes}
                viewerUid={viewerUid}
                isAdmin={isAdmin}
                assignmentsId={group.assignmentsId}
                onError={(message) => setToast({ message, tone: 'error' })}
              />
            ) : (
              <CeremonyIdle
                groupId={groupId}
                openingAt={group.settings.openingAt}
                hasRevealed={!!ceremony && !ceremony.active && ceremony.gifts.length > 0}
                finished={!!ceremony && !ceremony.active && canShowReveal(ceremony)}
                members={members}
                mode={ceremonyModeFor(group.settings)}
                onStart={startCeremonyHere}
                onShowScore={() => setCeremonyPaneChoice('score')}
              />
            )}
          </div>
        ) : null}

        {activeTab === 'members' ? (
          <MembersTab
            group={group}
            members={members}
            viewerUid={viewerUid}
            isOwner={role === 'owner'}
            canRemove={!removed && isAdmin}
            wishes={visibleWishes}
            frozen={removed}
            ceremony={ceremony}
            onStartCeremony={startCeremonyHere}
            hasDraw={drawnAtMillis > 0}
            drawVersion={group.assignmentsId || String(drawnAtMillis)}
            onShowReveal={() => setShowReveal(true)}
            onError={(message) => setToast({ message, tone: 'error' })}
            onLeft={() => navigate('/')}
            onRemoved={(name) => setToast({ message: t('members.removedToast', { name }), tone: 'info' })}
          />
        ) : null}

        {activeTab === 'expenses' ? (
          <ExpensesTab
            group={group}
            members={members}
            wishes={visibleWishes}
            viewerUid={viewerUid}
            isAdmin={isAdmin}
            myRecipients={myRecipients}
            loading={!wishesLoaded}
            error={loadError}
          />
        ) : null}

        {activeTab === 'associations' ? (
          <AssociationsPanel
            teams={associationData.teams}
            associations={associationData.associations}
            participants={members.map((member) => ({ uid: member.uid, name: member.displayName }))}
            loading={associationData.loading}
            error={associationData.error ? t('associations.error') : null}
            canAdminister={isAdmin}
            labels={{
              title: t('associations.title'),
              subtitle: t('associations.subtitle'),
              team: t('associations.team'),
              association: t('associations.association'),
              even: t('associations.even'),
              wallet: t('associations.wallet'),
              manual: t('associations.manual'),
              draw: t('associations.draw'),
              mixed: t('associations.mixed'),
              delete: t('associations.delete'),
              createTeam: t('associations.createTeam'),
              createAssociation: t('associations.createAssociation'),
              impact: t('associations.impact'),
              name: t('associations.name'),
              members: t('associations.members'),
              spendMode: t('associations.spendMode'),
              from: t('associations.from'),
              to: t('associations.to'),
              mode: t('associations.mode'),
              active: t('associations.active'),
              save: t('associations.save'),
              cancel: t('associations.cancel'),
              edit: t('associations.edit'),
              loading: t('associations.loading'),
              error: t('associations.error'),
              noMembers: t('associations.noMembers'),
              empty: t('associations.empty'),
              drawTitle: t('associations.drawTitle'),
              drawHint: t('associations.drawHint'),
              drawTargets: t('associations.drawTargets'),
              drawCycles: t('associations.drawCycles'),
              drawClosed: t('associations.drawClosed'),
              drawOpen: t('associations.drawOpen'),
              drawRun: t('associations.drawRun'),
              drawImpact: t('associations.drawImpact'),
              drawDone: t('associations.drawDone'),
              drawFailed: t('associations.drawFailed'),
              drawIsolated: t('associations.drawIsolated'),
              drawCulprits: t('associations.drawCulprits'),
              drawWarning: t('associations.drawWarning'),
              drawRedrawConfirm: t('associations.drawRedrawConfirm'),
            }}
            exclusions={group.exclusions}
            onCreateTeam={async (team) => {
              await associationData.createTeam(team);
            }}
            onUpdateTeam={async (id, team) => {
              await associationData.updateTeam(id, team);
            }}
            onDeleteTeam={(id) => void associationData.deleteTeam(id)}
            onCreateAssociation={async (association) => {
              await associationData.createAssociation(association);
            }}
            onUpdateAssociation={async (id, association) => {
              await associationData.updateAssociation(id, association);
            }}
            onDeleteAssociation={(id) => void associationData.deleteAssociation(id)}
            onError={(message) => setToast({ message, tone: 'error' })}
          />
        ) : null}

        {activeTab === 'settings' ? (
          <SettingsTab
            group={group}
            members={members}
            viewerUid={viewerUid}
            isAdmin={isAdmin}
            isOwner={role === 'owner'}
            frozen={removed}
            ceremony={ceremony}
            onError={(message) => setToast({ message, tone: 'error' })}
            onSaved={() => setToast({ message: t('common.saved'), tone: 'info' })}
            onDeleted={() => navigate('/')}
            onLeft={() => navigate('/')}
          />
        ) : null}
      </div>

      {toast ? (
        <Toast message={toast.message} tone={toast.tone} onDismiss={() => setToast(null)} />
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
        recipients={revealRecipients}
        present={
          group?.settings.topology === 'one_to_one' &&
          group?.settings.allowCollaborations &&
          group?.settings.teamGiftMode === 'collective'
        }
        teamName={revealCollective?.ownTeam?.name ?? null}
        targetTeamName={
          revealCollective?.targetTeam?.name ??
          (revealRecipients.map((member) => member.displayName).join(', ') || null)
        }
        wishes={visibleWishes.filter((wish) => myRecipients.includes(wish.recipientUid))}
        onClose={closeReveal}
        onOpenList={() => {
          closeReveal();
          navigate(`/g/${groupId}/wishes`);
        }}
      />
    </div>
  );
}