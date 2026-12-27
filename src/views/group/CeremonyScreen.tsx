import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { db } from '../../firebase';
import { getMyRecipients } from '../../data/assignments';
import { BrandMark } from '../../components/BrandMark';
import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/ProfilePanel';
import { Sheet } from '../../components/Sheet';
import { fetchWishStates } from '../../data/wishes';
import type { Wish, WishPrivate } from '../../lib/wishes';
import {
  addExtraGift,
  buildCeremonyGifts,
  buildCeremonyPrivateGifts,
  ceremonyCanManage,
  ceremonyMayToggleOpened,
  ceremonyProgress,
  guessCandidates,
  guessVerdict,
  setGiftOpened,
  turnFromCeremony,
  turnHasContent,
} from '../../lib/ceremony';
import type { CeremonyGift, CeremonyState } from '../../lib/ceremony';
import {
  getCeremonyPrivate,
  markCeremonyPrivateRevealed,
  patchCeremony,
  saveCeremonyPrivate,
} from '../../data/ceremony';
import type { Member } from '../../data/groups';

/**
 * Pantalla de la entrega de regalos en vivo: un solo documento (`state/ceremony`) escuchado por
 * todos los móviles. El gestor lleva el turno y marca aperturas; el que abre ve sus regalos; el
 * resto mira. En amigo invisible nunca se enseñan títulos ni autores.
 */
const CONFETTI_BITS = Array.from({ length: 26 }, (_, index) => {
  const angle = (Math.PI * 2 * index) / 26 + ((index % 3) - 1) * 0.18;
  const distance = 70 + ((index * 37) % 90);
  return {
    dx: Math.round(Math.cos(angle) * distance),
    dy: Math.round(Math.sin(angle) * distance - 20),
    rot: 180 + ((index * 53) % 540),
    delay: (index % 5) * 0.03,
    tone: ['bg-tertiary', 'bg-primary', 'bg-success', 'bg-secondary'][index % 4],
  };
});

/** Estallido de confeti que sale del botón pulsado (esquina/centro del elemento). */
function CeremonyConfetti({ x, y }: { x: number; y: number }) {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {CONFETTI_BITS.map((bit, index) => (
        <span
          key={index}
          className={`confetti-burst-bit absolute h-2.5 w-1.5 rounded-sm ${bit.tone ?? ''}`}
          style={
            {
              left: x,
              top: y,
              '--delay': `${bit.delay}s`,
              '--dx': `${bit.dx}px`,
              '--dy': `${bit.dy}px`,
              '--rot': `${bit.rot}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}


/** Pestaña Entrega cuando no hay ceremonia en directo: fecha prevista, o entrega finalizada. */
export function CeremonyIdle({
  groupId,
  openingAt,
  hasRevealed,
  finished = false,
  members = [],
  mode = 'reyes',
  onStart,
  onShowScore,
}: {
  groupId: string;
  openingAt: number | null;
  hasRevealed: boolean;
  /** Hay una entrega cerrada con datos: la vista enseña «finalizada» y reiniciar, no la fecha. */
  finished?: boolean;
  members?: Member[];
  mode?: 'reyes' | 'amigo_invisible';
  onStart?: (openerUid: string, giftCount?: number) => Promise<void>;
  onShowScore?: () => void;
}) {
  const { t, locale } = useI18n();
  const [restartOpen, setRestartOpen] = useState(false);
  const [openerUid, setOpenerUid] = useState('');
  const [giftCount, setGiftCount] = useState(1);
  const [starting, setStarting] = useState(false);
  const dateLabel =
    openingAt !== null
      ? new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', {
          dateStyle: 'full',
          timeStyle: 'short',
        }).format(new Date(openingAt))
      : '';

  const restart = async () => {
    const opener = openerUid || members[0]?.uid;
    if (!opener || !onStart || starting) return;
    setStarting(true);
    try {
      await onStart(opener, mode === 'amigo_invisible' ? Math.max(1, Math.min(20, giftCount)) : undefined);
      setRestartOpen(false);
    } finally {
      setStarting(false);
    }
  };

  if (finished) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <section className="space-y-3 rounded-3xl border border-border bg-surface p-6 text-center">
          <BrandMark variant="gift" size={56} className="mx-auto size-14" />
          <p className="text-xs font-bold uppercase tracking-wide text-muted">{t('tab.ceremony')}</p>
          <h2 className="font-display text-xl font-bold">{t('ceremony.idle.finishedTitle')}</h2>
          <p className="inline-flex rounded-full bg-success/15 px-3 py-1 text-xs font-semibold text-success">
            {t('ceremony.idle.finished')}
          </p>
          <p className="text-sm text-muted">{t('ceremony.idle.finishedHint')}</p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {onShowScore ? (
              <button
                type="button"
                onClick={onShowScore}
                className="touch-target inline-flex items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-surface"
              >
                {t('ceremony.idle.seeScore')}
              </button>
            ) : null}
            {hasRevealed ? (
              <a
                href={`#/g/${groupId}/wishes`}
                className="touch-target inline-flex items-center rounded-xl border border-border px-4 py-2 text-sm font-semibold text-secondary"
              >
                {t('ceremony.idle.seeRevealed')}
              </a>
            ) : null}
          </div>
          {onStart ? (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setOpenerUid(members[0]?.uid ?? '');
                  setGiftCount(1);
                  setRestartOpen(true);
                }}
                className="touch-target inline-flex items-center rounded-xl border border-danger/60 px-3 py-1.5 text-xs font-semibold text-danger"
              >
                {t('ceremony.idle.restart')}
              </button>
            </div>
          ) : null}
        </section>
        {onStart ? (
          <Sheet
            open={restartOpen}
            title={t('ceremony.restartTitle')}
            onClose={() => setRestartOpen(false)}
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setRestartOpen(false)}
                  className="touch-target flex-1 rounded-xl border border-border px-4 text-sm font-semibold text-muted"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={starting || !members.some((member) => member.uid === openerUid)}
                  onClick={() => void restart()}
                  className="touch-target flex-1 rounded-xl bg-primary px-4 text-sm font-semibold text-surface disabled:opacity-50"
                >
                  {t('ceremony.restartConfirm')}
                </button>
              </>
            }
          >
            <p className="text-sm text-muted">{t('ceremony.restartHint')}</p>
            <label className="mt-3 block text-sm font-semibold">
              {t('ceremony.startOpener')}
              <select
                value={openerUid}
                onChange={(event) => setOpenerUid(event.target.value)}
                className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm"
              >
                {members.map((member) => (
                  <option key={member.uid} value={member.uid}>
                    {member.displayName}
                  </option>
                ))}
              </select>
            </label>
            {mode === 'amigo_invisible' ? (
              <label className="mt-3 block text-sm font-semibold">
                {t('ceremony.startGiftCount')}
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={giftCount}
                  onChange={(event) => setGiftCount(Number(event.target.value) || 1)}
                  className="mt-1 w-28 rounded-xl border border-border bg-surface px-3 py-2 text-sm"
                />
                <span className="mt-1 block text-xs font-normal text-muted">
                  {t('ceremony.startGiftCountHint')}
                </span>
              </label>
            ) : null}
          </Sheet>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <section className="space-y-3 rounded-3xl border border-border bg-surface p-6 text-center">
        <BrandMark variant="gift" size={56} className="mx-auto size-14" />
        <p className="text-xs font-bold uppercase tracking-wide text-muted">{t('tab.ceremony')}</p>
        <h2 className="font-display text-xl font-bold">{t('ceremony.idle.title')}</h2>
        <p className="inline-flex rounded-full bg-neutral px-3 py-1 text-xs font-semibold text-muted">
          {t('ceremony.idle.notStarted')}
        </p>
        {openingAt !== null ? (
          <p className="text-sm font-semibold">{t('ceremony.idle.scheduled', { date: dateLabel })}</p>
        ) : (
          <p className="text-sm text-muted">{t('ceremony.idle.noDate')}</p>
        )}
        <p className="text-sm text-muted">{t('ceremony.idle.hint')}</p>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <a
            href={`#/g/${groupId}/members`}
            className="touch-target inline-flex items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-surface"
          >
            {t('ceremony.idle.goMembers')}
          </a>
          {hasRevealed ? (
            <a
              href={`#/g/${groupId}/wishes`}
              className="touch-target inline-flex items-center rounded-xl border border-border px-4 py-2 text-sm font-semibold text-secondary"
            >
              {t('ceremony.idle.seeRevealed')}
            </a>
          ) : null}
        </div>
      </section>
    </div>
  );
}

/**
 * Pantalla de «pasa el móvil»: al cambiar de abridor o pasar la gestión a otra persona en el
 * mismo dispositivo, tapa la entrega hasta que esa persona coge el teléfono. Solo la ve el
 * dispositivo que hizo el cambio.
 */
function PassPhone({
  member,
  role,
  onContinue,
}: {
  member: Member | null;
  role: 'opener' | 'manager';
  onContinue: () => void;
}) {
  const { t } = useI18n();
  const name = member?.displayName ?? '—';
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('ceremony.passPhone.title', { name })}
      className="pass-phone fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-surface p-6 text-center"
    >
      <span className="pass-phone-avatar relative inline-block">
        <Avatar name={name} photoURL={member?.photoURL ?? ''} className="size-28 text-4xl" />
      </span>
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">
          {t('ceremony.passPhone.eyebrow')}
        </p>
        <h2 className="font-display text-3xl font-bold">{t('ceremony.passPhone.title', { name })}</h2>
        <p className="mx-auto max-w-sm text-sm text-muted">
          {t(role === 'opener' ? 'ceremony.passPhone.opener' : 'ceremony.passPhone.manager', {
            name,
          })}
        </p>
      </div>
      <button
        type="button"
        autoFocus
        onClick={onContinue}
        className="pass-phone-button touch-target rounded-2xl bg-primary px-8 py-3 text-lg font-bold text-surface shadow-sm"
      >
        {t('ceremony.passPhone.continue', { name })}
      </button>
    </div>,
    document.body,
  );
}

export function CeremonyScreen({
  groupId,
  ceremony,
  members,
  wishes,
  viewerUid,
  isAdmin,
  assignmentsId,
  onError,
}: {
  groupId: string;
  ceremony: CeremonyState;
  members: Member[];
  wishes: Wish[];
  viewerUid: string;
  isAdmin: boolean;
  assignmentsId: string;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [extraTitle, setExtraTitle] = useState('');
  const [switchOpen, setSwitchOpen] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [passPhone, setPassPhone] = useState<{
    toUid: string;
    role: 'opener' | 'manager';
  } | null>(null);
  const [aiGuessPhase, setAiGuessPhase] = useState(false);
  const [nextOpen, setNextOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [rouletteName, setRouletteName] = useState('');
  const [burst, setBurst] = useState<{ key: number; x: number; y: number } | null>(null);
  const [myRecipients, setMyRecipients] = useState<string[]>([]);
  const spinTimer = useRef<number | null>(null);
  const lastGuessElRef = useRef<Element | null>(null);
  const seenCorrectRef = useRef<Set<string>>(new Set());

  function fireConfettiFrom(el?: Element | null) {
    const rect = el?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    setBurst({ key: Date.now(), x, y });
  }

  const opener = members.find((member) => member.uid === ceremony.openerId) ?? null;
  const manager = members.find((member) => member.uid === ceremony.managerId) ?? null;
  const canManage = ceremonyCanManage(ceremony, viewerUid, isAdmin);
  const isOpener = viewerUid === ceremony.openerId;
  const canToggle = ceremonyMayToggleOpened(ceremony, viewerUid, isAdmin);
  const progress = ceremonyProgress(ceremony.gifts);
  const nameOf = (uid: string | null) =>
    members.find((member) => member.uid === uid)?.displayName ?? '—';

  async function run(patch: Partial<Omit<CeremonyState, 'updatedAt'>>): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      await patchCeremony(groupId, patch);
      return true;
    } catch {
      onError(t('error.generic'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /**
   * Veredicto de la apuesta en Reyes: quien puede leer el subdoc privado del regalo (su autor o
   * un owner/admin) comprueba si la conjetura coincide y escribe `correct` + `giverId`.
   */
  useEffect(() => {
    if (!ceremony.active || ceremony.mode !== 'reyes') return;
    const pending = ceremony.gifts.filter((gift) => gift.guessedById && gift.correct == null);
    if (pending.length === 0) return;
    let cancelled = false;
    void (async () => {
      const verdicts = { ...(ceremony.verdicts ?? {}) };
      let changed = false;
      for (const gift of pending) {
        const priv = await getCeremonyPrivate(groupId, gift.id);
        const verdict = guessVerdict(gift.guessedById, priv?.fromId);
        if (verdict) {
          verdicts[gift.id] = verdict;
          changed = true;
        }
      }
      if (changed && !cancelled) {
        await patchCeremony(groupId, { verdicts }).catch(() => undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ceremony, groupId]);

  async function toggleGift(gift: CeremonyGift) {
    await run({ gifts: setGiftOpened(ceremony.gifts, gift.id, !gift.opened) });
  }

  async function guess(gift: CeremonyGift, uid: string, el?: Element | null) {
    lastGuessElRef.current = el ?? null;
    const guesses = { ...(ceremony.guesses ?? {}), [gift.id]: uid };
    const verdicts = { ...(ceremony.verdicts ?? {}) };
    delete verdicts[gift.id];
    await run({ guesses, verdicts });
  }

  async function addGift() {
    const title = ceremony.mode === 'reyes' ? extraTitle.trim() : '';
    if (ceremony.mode === 'reyes' && !title) return;
    const id = `extra-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setExtraTitle('');
    await run({ gifts: addExtraGift(ceremony.gifts, ceremony.mode === 'reyes' ? title : null, id) });
  }

  useEffect(
    () => () => {
      if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(() => setBurst(null), 1300);
    return () => window.clearTimeout(timer);
  }, [burst]);

  // Confeti cuando la apuesta de un regalo queda confirmada como acertada, saliendo del botón
  // que se pulsó para apostar (solo si este móvil hizo la apuesta).
  useEffect(() => {
    for (const gift of ceremony.gifts) {
      if (gift.correct === true) {
        if (!seenCorrectRef.current.has(gift.id)) {
          seenCorrectRef.current.add(gift.id);
          if (lastGuessElRef.current) {
            fireConfettiFrom(lastGuessElRef.current);
            lastGuessElRef.current = null;
          }
        }
      } else {
        seenCorrectRef.current.delete(gift.id);
      }
    }
  }, [ceremony.gifts]);

  // En amigo invisible el regalante sabe a quién le toca por su asignación secreta: es quien
  // puede confirmar si la apuesta final de quien abre acertó.
  useEffect(() => {
    if (!db || ceremony.mode !== 'amigo_invisible' || !ceremony.active || !assignmentsId) {
      setMyRecipients([]);
      return;
    }
    let cancelled = false;
    void getMyRecipients(db, groupId, viewerUid, assignmentsId)
      .then((recipients) => {
        if (!cancelled) setMyRecipients(recipients);
      })
      .catch(() => {
        if (!cancelled) setMyRecipients([]);
      });
    return () => {
      cancelled = true;
    };
  }, [groupId, viewerUid, assignmentsId, ceremony.mode, ceremony.active]);

  async function finishCeremony() {
    if (busy) return;
    if (!window.confirm(t('ceremony.finishConfirm'))) return;
    setBusy(true);
    try {
      let gifts = ceremony.gifts;
      const revealIds: string[] = [];
      // Si quien cierra está abriendo su propio turno, las reglas le dejan leer el estado de
      // sus deseos mientras la ceremonia sigue activa: de ahí salen los autores que no puede
      // resolver el subdoc privado (que solo leen el autor y un admin).
      let selfStates: Map<string, WishPrivate> | null = null;
      if (ceremony.mode === 'reyes' && ceremony.openerId === viewerUid) {
        selfStates = await fetchWishStates(
          groupId,
          ceremony.gifts.map((gift) => gift.id),
        );
      }
      if (ceremony.mode === 'reyes') {
        // Antes de cerrar, completa el autor que falte para que el resumen público lo enseñe.
        // Si el regalo lo compraron entre varios, se guardan todos para que la apuesta acierte
        // con cualquiera de ellos.
        for (const gift of ceremony.gifts) {
          const priv = await getCeremonyPrivate(groupId, gift.id);
          const ownState = selfStates?.get(gift.id);
          const fallbackFromId =
            priv?.fromId ??
            ownState?.buyerUids?.[0] ??
            ownState?.boughtByUid ??
            ownState?.reservedByUid ??
            null;
          if (!fallbackFromId) continue;
          revealIds.push(gift.id);
          const wish = wishes.find((entry) => entry.id === gift.id);
          const stateBuyers = wish?.state?.buyerUids ?? ownState?.buyerUids ?? [];
          const givers = stateBuyers.length > 0 ? stateBuyers : [fallbackFromId];
          gifts = gifts.map((entry) =>
            entry.id === gift.id
              ? {
                  ...entry,
                  giverId: givers[0] ?? entry.giverId ?? null,
                  ...(givers.length > 0 ? { giverUids: givers } : {}),
                }
              : entry,
          );
        }
      }
      // El último turno se guarda también en el historial: la pestaña Revelación puntúa todos
      // los turnos, no solo el que quedó en pantalla al cerrar.
      const currentTurn = turnFromCeremony(ceremony, gifts);
      const history = turnHasContent(currentTurn)
        ? [...(ceremony.history ?? []), currentTurn]
        : (ceremony.history ?? []);
      await patchCeremony(groupId, { active: false, gifts, history });
      if (revealIds.length > 0) {
        await markCeremonyPrivateRevealed(groupId, revealIds).catch(() => undefined);
      }
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function setOpener(nextUid: string, markPlayed = false): Promise<boolean> {
    if (!nextUid || nextUid === ceremony.openerId) return false;
    const playedUids = Array.from(
      new Set([
        ...(ceremony.playedUids ?? []),
        ...(markPlayed ? [ceremony.openerId] : []),
      ]),
    );
    const selfOpener = ceremony.mode === 'reyes' && nextUid === viewerUid;
    let gifts = selfOpener ? [] : buildCeremonyGifts(wishes, nextUid, ceremony.mode);
    if (ceremony.mode === 'amigo_invisible') {
      const count = Math.max(1, ceremony.gifts.length);
      gifts = Array.from({ length: count }, (_, index) => ({
        id: `gift-${Date.now()}-${index + 1}`,
        opened: false,
        guessedById: null,
      }));
    }
    // Guarda el turno que se acaba en el historial antes de cambiar de abridor.
    const currentTurn = turnFromCeremony(ceremony);
    const history = turnHasContent(currentTurn)
      ? [...(ceremony.history ?? []), currentTurn]
      : (ceremony.history ?? []);
    const ok = await run({
      openerId: nextUid,
      gifts,
      playedUids,
      history,
      guesses: {},
      verdicts: {},
      aiFinalGuessId: null,
      aiFinalRevealed: false,
      aiFinalCorrect: null,
    });
    if (!ok) return false;
    if (selfOpener) {
      // El gestor abre su propio turno: ya es el abridor activo, así que puede leer el estado
      // de sus deseos (regla `ceremonyOpenerReyes`) y con eso se construyen sus regalos y sus
      // subdocs privados.
      const ownStates = await fetchWishStates(
        groupId,
        wishes.filter((wish) => wish.recipientUid === viewerUid).map((wish) => wish.id),
      );
      const hydrated = wishes.map((wish) =>
        wish.recipientUid === viewerUid ? { ...wish, state: ownStates.get(wish.id) ?? null } : wish,
      );
      const built = buildCeremonyGifts(hydrated, viewerUid, 'reyes');
      if (built.length > 0) {
        await run({ gifts: built });
      }
      await saveCeremonyPrivate(
        groupId,
        buildCeremonyPrivateGifts(hydrated, viewerUid, 'reyes'),
      ).catch(() => undefined);
      return true;
    }
    await saveCeremonyPrivate(
      groupId,
      buildCeremonyPrivateGifts(wishes, nextUid, ceremony.mode),
    ).catch(() => undefined);
    return true;
  }

  async function switchOpener(nextUid: string) {
    if (!nextUid || nextUid === ceremony.openerId) return;
    setSwitchOpen(false);
    const ok = await setOpener(nextUid);
    if (ok && nextUid !== viewerUid) setPassPhone({ toUid: nextUid, role: 'opener' });
  }

  async function chooseNext(nextUid: string, originEl?: Element | null) {
    if (!nextUid || nextUid === ceremony.openerId) return;
    setNextOpen(false);
    setSpinning(false);
    setRouletteName('');
    if (originEl) fireConfettiFrom(originEl);
    const ok = await setOpener(nextUid, true);
    if (ok && nextUid !== viewerUid) setPassPhone({ toUid: nextUid, role: 'opener' });
  }

  function spinRoulette() {
    if (spinning || nextCandidates.length === 0) return;
    const fresh = nextCandidates.filter((member) => !playedUids.has(member.uid));
    const pool = fresh.length > 0 ? fresh : nextCandidates;
    const winner = pool[Math.floor(Math.random() * pool.length)];
    if (!winner) return;
    setSpinning(true);
    let tick = 0;
    const total = 22;
    const step = () => {
      tick += 1;
      if (tick >= total) {
        setRouletteName(winner.displayName);
        spinTimer.current = window.setTimeout(() => {
          setSpinning(false);
          void chooseNext(winner.uid);
        }, 700);
        return;
      }
      const candidate = pool[tick % pool.length];
      if (candidate) setRouletteName(candidate.displayName);
      spinTimer.current = window.setTimeout(step, 55 + tick * 9);
    };
    step();
  }

  /**
   * El gestor, un admin y el propio abridor ven los títulos de todos los regalos del turno
   * (el abridor para saber qué le toca abrir; el gestor/admin para coordinar). El resto ve el
   * título solo cuando el regalo ya está abierto.
   */
  const seesAllTitles =
    viewerUid === ceremony.managerId || viewerUid === ceremony.openerId || isAdmin;
  const titleFor = (gift: CeremonyGift, index: number) => {
    if (ceremony.mode === 'amigo_invisible') return t('ceremony.giftNumber', { n: index + 1 });
    if (gift.title && (gift.opened || seesAllTitles)) return gift.title;
    return t('ceremony.giftHidden');
  };
  const handoverCandidates = members.filter(
    (member) => member.uid !== ceremony.managerId,
  );
  /** Posibles siguientes abridores: cualquiera menos quien está abriendo ahora (gestor incluido). */
  const nextCandidates = members.filter(
    (member) => member.uid !== ceremony.openerId,
  );
  const playedUids = new Set(ceremony.playedUids ?? []);

  const candidates = guessCandidates(members, ceremony.openerId);
  const aiGuessAvailable = progress.allOpened || aiGuessPhase;
  const isOpenerGiver = myRecipients.includes(ceremony.openerId) && viewerUid !== ceremony.openerId;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      {burst ? <CeremonyConfetti key={burst.key} x={burst.x} y={burst.y} /> : null}
      {passPhone ? (
        <PassPhone
          member={members.find((member) => member.uid === passPhone.toUid) ?? null}
          role={passPhone.role}
          onContinue={() => setPassPhone(null)}
        />
      ) : null}
      <header className="space-y-3 rounded-3xl border border-success/40 bg-success/10 p-4">
        <div className="flex items-center gap-3">
          <BrandMark variant="gift" size={44} className="size-11 shrink-0" />
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-success">
              <span className="inline-block size-2 rounded-full bg-success" aria-hidden="true" />
              {t('ceremony.live')}
            </p>
            <h2 className="font-display text-xl font-bold">
              {canManage
                ? t('ceremony.managing', { name: opener?.displayName ?? '—' })
                : isOpener
                  ? t('ceremony.yourTurn')
                  : t('ceremony.watching', { name: opener?.displayName ?? '—' })}
            </h2>
          </div>
        </div>
        <div className="text-center">
          <p className="numeric text-2xl font-bold">
            {progress.opened} / {progress.total}
          </p>
          <p className="text-xs text-muted">{t('ceremony.giftsOpened')}</p>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-border">
          <div
            className="h-full rounded-full bg-success transition-all"
            style={{
              width: `${progress.total > 0 ? Math.round((progress.opened / progress.total) * 100) : 0}%`,
            }}
          />
        </div>
        {ceremony.playedUids && ceremony.playedUids.length > 0 ? (
          <p className="text-center text-xs text-muted">
            {t('ceremony.alreadyOpened', {
              names: ceremony.playedUids.map((uid) => nameOf(uid)).join(', '),
            })}
          </p>
        ) : null}
      </header>

      <p className="text-sm text-muted">
        {t('ceremony.managerLine', { name: manager?.displayName ?? '—' })}
      </p>

      <section className="space-y-3">
        {ceremony.gifts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-center text-sm text-muted">
            {t('ceremony.noGifts')}
          </p>
        ) : (
          <ul className="space-y-3">
            {ceremony.gifts.map((gift, index) => (
              <li
                key={gift.id}
                className={`rounded-2xl border p-4 transition-colors ${
                  gift.opened ? 'border-success/50 bg-success/5' : 'border-border bg-surface'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                      {t('ceremony.giftNumber', { n: index + 1 })}
                    </p>
                    <p
                      className={`mt-0.5 font-semibold ${
                        gift.opened || (canManage && ceremony.mode === 'reyes') ? '' : 'text-muted'
                      }`}
                    >
                      {titleFor(gift, index)}
                    </p>
                  </div>
                  {canToggle ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void toggleGift(gift)}
                      className={`touch-target rounded-xl px-4 text-sm font-semibold ${
                        gift.opened
                          ? 'border border-border text-muted'
                          : 'bg-primary text-surface'
                      }`}
                    >
                      {gift.opened
                        ? t('ceremony.markClosed')
                        : isOpener
                          ? t('ceremony.openGift')
                          : ceremony.mode === 'amigo_invisible'
                            ? t('ceremony.markNextPack')
                            : t('ceremony.markOpened')}
                    </button>
                  ) : (
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        gift.opened ? 'bg-success/15 text-success' : 'bg-neutral text-muted'
                      }`}
                    >
                      {gift.opened ? t('ceremony.opened') : t('ceremony.pending')}
                    </span>
                  )}
                </div>

                {ceremony.mode === 'reyes' && gift.opened ? (
                  <div className="mt-3 border-t border-border pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                      {isOpener
                        ? t('ceremony.guessTitle')
                        : t('ceremony.guessTitleOther', { name: opener?.displayName ?? '—' })}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {candidates.map((member) => (
                        <button
                          key={member.uid}
                          type="button"
                          disabled={busy}
                          onClick={(event) => void guess(gift, member.uid, event.currentTarget)}
                          aria-pressed={gift.guessedById === member.uid}
                          className={`touch-target rounded-full border px-3 py-1.5 text-sm font-semibold ${
                            gift.guessedById === member.uid
                              ? 'border-primary bg-primary-soft text-primary'
                              : 'border-border text-muted hover:border-secondary'
                          }`}
                        >
                          {member.displayName}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {ceremony.mode === 'reyes' && gift.guessedById ? (
                  gift.correct == null ? (
                    <p className="mt-2 text-xs text-muted">
                      {t('ceremony.guessRecorded', { name: nameOf(gift.guessedById) })}
                    </p>
                  ) : (
                    <p
                      className={`mt-2 text-xs font-semibold ${
                        gift.correct ? 'text-success' : 'text-danger'
                      }`}
                    >
                      {gift.correct
                        ? t('ceremony.guessCorrect', { name: nameOf(gift.giverId ?? null) })
                        : t('ceremony.guessWrong', { name: nameOf(gift.giverId ?? null) })}
                    </p>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {progress.allOpened && (isOpener || canManage) ? (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={busy || nextCandidates.length === 0}
            onClick={() => {
              setRouletteName('');
              setSpinning(false);
              setNextOpen(true);
            }}
            className="touch-target inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 text-base font-bold text-surface disabled:opacity-50"
          >
            {t('ceremony.next')}
            <Icon name="chevron_right" size={20} />
          </button>
        </div>
      ) : null}

      {ceremony.mode === 'amigo_invisible' ? (
        <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('ceremony.aiFinalTitle')}</p>
          {ceremony.active && (isOpener || canManage) && !aiGuessAvailable ? (
            <button
              type="button"
              onClick={() => setAiGuessPhase(true)}
              className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-secondary"
            >
              {t('ceremony.aiPassToGuess')}
            </button>
          ) : null}
          {ceremony.active && aiGuessAvailable ? (
            <>
              {!isOpener ? (
                <p className="text-xs text-muted">
                  {t('ceremony.guessForOpener', { name: opener?.displayName ?? '—' })}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {candidates.map((member) => (
                  <button
                    key={member.uid}
                    type="button"
                    disabled={busy || ceremony.aiFinalRevealed}
                    onClick={() => void run({ aiFinalGuessId: member.uid })}
                    aria-pressed={ceremony.aiFinalGuessId === member.uid}
                    className={`touch-target rounded-full border px-3 py-1.5 text-sm font-semibold ${
                      ceremony.aiFinalGuessId === member.uid
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border text-muted hover:border-secondary'
                    }`}
                  >
                    {member.displayName}
                  </button>
                ))}
              </div>
              {ceremony.aiFinalGuessId ? (
                <p className="text-sm">
                  {t('ceremony.aiGuessRecorded', { name: nameOf(ceremony.aiFinalGuessId) })}
                </p>
              ) : null}
            </>
          ) : ceremony.aiFinalGuessId ? (
            <p className="text-sm">
              {t('ceremony.aiGuessRecorded', { name: nameOf(ceremony.aiFinalGuessId) })}
            </p>
          ) : (
            <p className="text-sm text-muted">{t('ceremony.aiGuessPending')}</p>
          )}
          {ceremony.aiFinalGuessId && !ceremony.aiFinalRevealed && isOpenerGiver ? (
            <div className="space-y-2 rounded-xl border border-primary/30 bg-primary-soft p-3">
              <p className="text-sm font-semibold">
                {t('ceremony.aiVerdictAsk', { name: opener?.displayName ?? '—' })}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run({
                      aiFinalRevealed: true,
                      aiFinalCorrect: ceremony.aiFinalGuessId === viewerUid,
                    })
                  }
                  className="touch-target rounded-xl bg-success px-4 text-sm font-semibold text-surface"
                >
                  {t('ceremony.aiVerdictYes')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run({ aiFinalRevealed: true, aiFinalCorrect: false })}
                  className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-muted"
                >
                  {t('ceremony.aiVerdictNo')}
                </button>
              </div>
            </div>
          ) : null}
          {canManage &&
          ceremony.aiFinalGuessId &&
          !ceremony.aiFinalRevealed &&
          !isOpenerGiver ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run({ aiFinalRevealed: true })}
              className="touch-target rounded-xl bg-primary px-4 text-sm font-semibold text-surface"
            >
              {t('ceremony.aiReveal')}
            </button>
          ) : null}
          {ceremony.aiFinalGuessId && ceremony.aiFinalRevealed ? (
            <p className="rounded-xl bg-primary-soft px-3 py-2 text-sm">
              {ceremony.aiFinalCorrect === true
                ? t('ceremony.aiGuessCorrect', {
                    name: opener?.displayName ?? '—',
                    guess: nameOf(ceremony.aiFinalGuessId),
                  })
                : ceremony.aiFinalCorrect === false
                  ? t('ceremony.aiGuessWrong', {
                      name: opener?.displayName ?? '—',
                      guess: nameOf(ceremony.aiFinalGuessId),
                    })
                  : t('ceremony.aiGuessPublic', {
                      name: opener?.displayName ?? '—',
                      guess: nameOf(ceremony.aiFinalGuessId),
                    })}
            </p>
          ) : null}
        </section>
      ) : null}

      {canManage ? (
        <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('ceremony.managerControls')}</p>
          {ceremony.mode === 'reyes' ? (
            <div className="flex flex-wrap gap-2">
              <input
                value={extraTitle}
                onChange={(event) => setExtraTitle(event.target.value)}
                maxLength={120}
                placeholder={t('ceremony.extraPlaceholder')}
                className="min-w-0 flex-1 rounded-xl border border-border px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={busy || extraTitle.trim() === ''}
                onClick={() => void addGift()}
                className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-secondary disabled:opacity-50"
              >
                {t('ceremony.addExtra')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void addGift()}
              className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-secondary"
            >
              {t('ceremony.addExtraAi')}
            </button>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || members.length < 2}
              onClick={() => setSwitchOpen(true)}
              className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-secondary"
            >
              {t('ceremony.switchOpener')}
            </button>
            <button
              type="button"
              disabled={busy || handoverCandidates.length === 0}
              onClick={() => setHandoverOpen(true)}
              className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-secondary disabled:opacity-50"
            >
              {t('ceremony.handover')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void finishCeremony()}
              className="touch-target rounded-xl border border-danger px-4 text-sm font-semibold text-danger"
            >
              {t('ceremony.finish')}
            </button>
          </div>
        </section>
      ) : null}

      <Sheet open={nextOpen} title={t('ceremony.nextTitle')} onClose={() => { if (!spinning) setNextOpen(false); }}>
        <p className="text-sm text-muted">{t('ceremony.nextHint')}</p>
        <div className="my-4 flex flex-col items-center gap-3">
          <div
            className={`relative grid size-44 place-items-center rounded-full border-8 border-primary/20 ${
              spinning ? 'shadow-[0_0_0_6px_rgba(212,168,90,.18)]' : ''
            }`}
          >
            <div
              aria-hidden="true"
              className={`absolute inset-2 rounded-full border-4 border-dashed border-secondary/60 ${
                spinning ? 'motion-safe:animate-spin' : ''
              }`}
            />
            <span className="px-4 text-center text-lg font-bold">
              {rouletteName || t('ceremony.nextRouletteReady')}
            </span>
          </div>
          <button
            type="button"
            disabled={busy || spinning || nextCandidates.length === 0}
            onClick={() => spinRoulette()}
            className="touch-target w-full rounded-2xl bg-primary px-5 py-3 font-semibold text-surface disabled:opacity-50"
          >
            {spinning ? t('ceremony.nextSpinning') : t('ceremony.nextRandom')}
          </button>
        </div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
          {t('ceremony.nextPick')}
        </p>
        <div className="space-y-2">
          {nextCandidates.map((member) => {
            const already = playedUids.has(member.uid);
            return (
              <button
                key={member.uid}
                type="button"
                disabled={busy || spinning}
                onClick={(event) => {
                  if (already && !window.confirm(t('ceremony.repeatConfirm', { name: member.displayName }))) {
                    return;
                  }
                  void chooseNext(member.uid, event.currentTarget);
                }}
                className={`touch-target flex w-full items-center justify-between rounded-xl border px-4 text-left text-sm font-semibold disabled:opacity-50 ${
                  already ? 'border-border text-muted' : 'border-border text-secondary'
                }`}
              >
                <span>{member.displayName}</span>
                {already ? (
                  <span className="rounded-full bg-neutral px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">
                    {t('ceremony.alreadyOpenedBadge')}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Sheet>

      <Sheet
        open={handoverOpen}
        title={t('ceremony.handoverTitle')}
        onClose={() => setHandoverOpen(false)}
      >
        <p className="mb-3 text-sm text-muted">{t('ceremony.handoverHint')}</p>
        <div className="space-y-2">
          {handoverCandidates.map((member) => (
            <button
              key={member.uid}
              type="button"
              disabled={busy}
              onClick={() => {
                setHandoverOpen(false);
                void (async () => {
                  const ok = await run({ managerId: member.uid });
                  if (ok && member.uid !== viewerUid) {
                    setPassPhone({ toUid: member.uid, role: 'manager' });
                  }
                })();
              }}
              className="touch-target flex w-full items-center justify-between rounded-xl border border-border px-4 text-left text-sm font-semibold text-secondary"
            >
              {member.displayName}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet
        open={switchOpen}
        title={t('ceremony.switchTitle')}
        onClose={() => setSwitchOpen(false)}
      >
        <p className="mb-3 text-sm text-muted">{t('ceremony.switchHint')}</p>
        <div className="space-y-2">
          {members.map((member) => (
            <button
              key={member.uid}
              type="button"
              disabled={busy}
              onClick={() => void switchOpener(member.uid)}
              aria-pressed={member.uid === ceremony.openerId}
              className={`touch-target flex w-full items-center justify-between rounded-xl border px-4 text-left text-sm font-semibold ${
                member.uid === ceremony.openerId
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border text-secondary'
              }`}
            >
              {member.displayName}
              {member.uid === ceremony.openerId ? <Icon name="check" size={18} /> : null}
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
