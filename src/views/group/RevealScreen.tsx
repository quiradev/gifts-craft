import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/ProfilePanel';
import { Sheet } from '../../components/Sheet';
import { patchCeremony } from '../../data/ceremony';
import type { Member } from '../../data/groups';
import { giftGivers } from '../../lib/ceremony';
import type {
  CeremonyGift,
  CeremonyPrizeMode,
  CeremonyState,
  CeremonyTurn,
} from '../../lib/ceremony';
import type { Wish, WishPrivate } from '../../lib/wishes';
import { fetchWishStates } from '../../data/wishes';
import {
  addRevealSurprise,
  computeRevealScores,
  giftOutcome,
  patchRevealFinalVerdict,
  patchRevealGift,
  pickWinnerLoser,
  rankRevealScores,
  revealTurns,
} from '../../lib/reveal';
import type { RevealOutcome, RevealScore, RevealTeam } from '../../lib/reveal';

const FLOAT_BITS = Array.from({ length: 14 }, (_, index) => {
  const angle = (Math.PI * 2 * index) / 14 + (index % 3) * 0.2;
  const distance = 52 + ((index * 31) % 70);
  return {
    dx: Math.round(Math.cos(angle) * distance),
    dy: Math.round(Math.sin(angle) * distance - 16),
    rot: 160 + ((index * 47) % 420),
    delay: (index % 4) * 0.03,
    tone: ['bg-tertiary', 'bg-primary', 'bg-success', 'bg-secondary'][index % 4],
  };
});

/** Animación al marcar un acierto (+1 con confeti) o un fallo (−1). */
function ScoreFx({
  x,
  y,
  kind,
  label,
}: {
  x: number;
  y: number;
  kind: 'hit' | 'miss';
  label: string;
}) {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {kind === 'hit' ? (
        <>
          {FLOAT_BITS.map((bit, index) => (
            <span
              key={index}
              className={`confetti-burst-bit absolute h-2 w-1.5 rounded-sm ${bit.tone ?? ''}`}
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
        </>
      ) : null}
      <span
        className={`score-float absolute font-display text-3xl font-extrabold drop-shadow-sm ${
          kind === 'hit' ? 'text-success' : 'text-danger'
        }`}
        style={{ left: x, top: y }}
      >
        {label}
      </span>
    </div>
  );
}

/** Confeti estático que estalla alrededor de un elemento (podio, ganador). */
function Burst({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-visible ${className}`}
    >
      {FLOAT_BITS.map((bit, index) => (
        <span
          key={index}
          className={`confetti-burst-bit absolute left-1/2 top-1/2 h-2 w-1.5 rounded-sm ${bit.tone ?? ''}`}
          style={
            {
              '--delay': `${bit.delay}s`,
              '--dx': `${bit.dx}px`,
              '--dy': `${bit.dy}px`,
              '--rot': `${bit.rot}deg`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

function toggleUid(list: readonly string[], uid: string): string[] {
  return list.includes(uid) ? list.filter((entry) => entry !== uid) : [...list, uid];
}

export function RevealScreen({
  groupId,
  ceremony,
  members,
  teams,
  wishes,
  viewerUid,
  isAdmin,
  onError,
}: {
  groupId: string;
  ceremony: CeremonyState;
  members: Member[];
  teams: RevealTeam[];
  wishes: Wish[];
  viewerUid: string;
  isAdmin: boolean;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [fx, setFx] = useState<{
    key: number;
    kind: 'hit' | 'miss';
    x: number;
    y: number;
  } | null>(null);
  const [prizeWinner, setPrizeWinner] = useState(ceremony.prizes?.winner ?? '');
  const [prizeLoser, setPrizeLoser] = useState(ceremony.prizes?.loser ?? '');
  const [prizeSecond, setPrizeSecond] = useState(ceremony.prizes?.second ?? '');
  const [prizeThird, setPrizeThird] = useState(ceremony.prizes?.third ?? '');
  const [prizeMode, setPrizeMode] = useState<CeremonyPrizeMode>(ceremony.prizeMode ?? 'winner');
  const [giverEdit, setGiverEdit] = useState<{
    turnIndex: number;
    gift: CeremonyGift;
    givers: string[];
    surprise: boolean;
  } | null>(null);
  const [surpriseOpen, setSurpriseOpen] = useState(false);
  const [surpriseFor, setSurpriseFor] = useState('');
  const [surpriseTitle, setSurpriseTitle] = useState('');
  const [surpriseGivers, setSurpriseGivers] = useState<string[]>([]);
  const [surpriseOutcome, setSurpriseOutcome] = useState<RevealOutcome>('pending');
  const [ownStates, setOwnStates] = useState<Map<string, WishPrivate>>(new Map());

  useEffect(() => {
    setPrizeWinner(ceremony.prizes?.winner ?? '');
    setPrizeLoser(ceremony.prizes?.loser ?? '');
    setPrizeSecond(ceremony.prizes?.second ?? '');
    setPrizeThird(ceremony.prizes?.third ?? '');
    setPrizeMode(ceremony.prizeMode ?? 'winner');
  }, [
    ceremony.prizes?.winner,
    ceremony.prizes?.loser,
    ceremony.prizes?.second,
    ceremony.prizes?.third,
    ceremony.prizeMode,
  ]);

  useEffect(() => {
    if (!fx) return;
    const timer = window.setTimeout(() => setFx(null), 1050);
    return () => window.clearTimeout(timer);
  }, [fx]);

  // Con la entrega de Reyes cerrada, las reglas dejan leer por fin el estado de la propia
  // lista: se usa para poder cargar también los regalos propios en la clasificación final.
  useEffect(() => {
    if (ceremony.mode !== 'reyes' || ceremony.active || !viewerUid) {
      setOwnStates(new Map());
      return;
    }
    const ownIds = wishes
      .filter((wish) => wish.recipientUid === viewerUid)
      .map((wish) => wish.id);
    if (ownIds.length === 0) return;
    let cancelled = false;
    void fetchWishStates(groupId, ownIds).then((states) => {
      if (!cancelled) setOwnStates(states);
    });
    return () => {
      cancelled = true;
    };
  }, [groupId, ceremony.mode, ceremony.active, viewerUid, wishes]);

  const nameByUid = useMemo(
    () => new Map(members.map((member) => [member.uid, member.displayName])),
    [members],
  );
  const nameOf = (uid: string | null) => (uid ? nameByUid.get(uid) ?? '—' : '—');
  const turns = revealTurns(ceremony);
  const byTeams = ceremony.revealByTeams === true && teams.length > 0;
  const teamNameByKey = useMemo(
    () => new Map(teams.map((team) => [`team:${team.id}`, team.name])),
    [teams],
  );
  const rowName = (row: RevealScore) =>
    teamNameByKey.get(row.key) ??
    (row.key.startsWith('team:') ? t('score.teams') : nameOf(row.key.slice(4)));

  const ranked = rankRevealScores(
    computeRevealScores(turns, {
      mode: ceremony.mode,
      memberUids: members.map((member) => member.uid),
      teams,
      byTeams,
    }),
    rowName,
  );
  const { winner, loser } = pickWinnerLoser(ranked);
  const canScore =
    !ceremony.active &&
    (isAdmin || viewerUid === ceremony.managerId || viewerUid === ceremony.openerId);
  const memberByUid = useMemo(
    () => new Map(members.map((member) => [member.uid, member])),
    [members],
  );
  /** Miembro de una fila (o el primero de su colectivo, para el avatar del grupo). */
  const rowMember = (row: RevealScore): Member | undefined =>
    row.key.startsWith('uid:')
      ? memberByUid.get(row.key.slice(4))
      : (members.find((member) => row.memberUids.includes(member.uid)) ?? undefined);
  const mode: CeremonyPrizeMode = ceremony.prizeMode ?? 'winner';
  const prizes = ceremony.prizes;
  const modeLabel: Record<CeremonyPrizeMode, string> = {
    winner: t('score.prizeMode.winner'),
    punish: t('score.prizeMode.punish'),
    podium: t('score.prizeMode.podium'),
  };
  const placeLabel = ['', t('score.place1'), t('score.place2'), t('score.place3')] as const;
  /** Premio que le toca a un puesto (1º usa el premio del ganador). */
  const prizeForPlace = (place: number): string => {
    if (place === 1) return (prizes?.winner ?? '').trim();
    if (place === 2) return (prizes?.second ?? '').trim();
    if (place === 3) return (prizes?.third ?? '').trim();
    return '';
  };
  const eligible = ranked.filter((row) => row.attempts > 0);
  const podiumRows = eligible.slice(0, 3);
  const prizeDirty =
    prizeMode !== (ceremony.prizeMode ?? 'winner') ||
    prizeWinner.trim() !== (prizes?.winner ?? '') ||
    prizeLoser.trim() !== (prizes?.loser ?? '') ||
    prizeSecond.trim() !== (prizes?.second ?? '') ||
    prizeThird.trim() !== (prizes?.third ?? '');

  async function persistTurns(nextTurns: CeremonyTurn[]) {
    if (busy) return;
    setBusy(true);
    try {
      await patchCeremony(groupId, { history: nextTurns });
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  /** Ids de regalos que ya están en algún turno (para no duplicar al cargar de la lista). */
  const assignedGiftIds = new Set(turns.flatMap((turn) => turn.gifts.map((gift) => gift.id)));
  /** Regalos comprados/reservados de la lista de una persona, con sus compradores como regalantes. */
  const listGiftsFor = (memberUid: string): CeremonyGift[] => {
    if (ceremony.mode !== 'reyes') return [];
    const out: CeremonyGift[] = [];
    for (const wish of wishes) {
      if (wish.recipientUid !== memberUid || (wish.type ?? 'wish') !== 'wish') continue;
      const state =
        wish.state ?? (memberUid === viewerUid ? ownStates.get(wish.id) ?? null : null);
      if (state?.status !== 'bought' && state?.status !== 'reserved') continue;
      const buyers = state.buyerUids ?? [];
      const fallback = state.boughtByUid ?? state.reservedByUid ?? null;
      const givers = buyers.length > 0 ? buyers : fallback ? [fallback] : [];
      out.push({
        id: wish.id,
        title: wish.title,
        opened: true,
        guessedById: null,
        ...(givers.length > 0 ? { giverId: givers[0], giverUids: givers } : {}),
      });
    }
    return out;
  };
  const missingListGifts = (memberUid: string): CeremonyGift[] =>
    listGiftsFor(memberUid).filter((gift) => !assignedGiftIds.has(gift.id));
  function loadListGifts(memberUid: string) {
    if (busy) return;
    const gifts = missingListGifts(memberUid);
    if (gifts.length === 0) return;
    const existing = turns.findIndex((turn) => turn.openerId === memberUid);
    const nextTurns =
      existing >= 0
        ? turns.map((turn, index) =>
            index === existing ? { ...turn, gifts: [...turn.gifts, ...gifts] } : turn,
          )
        : [...turns, { openerId: memberUid, gifts }];
    void persistTurns(nextTurns);
  }
  const turnOpenerUids = new Set(turns.map((turn) => turn.openerId));
  const missingTurnMembers = members.filter((member) => !turnOpenerUids.has(member.uid));

  function fireFx(kind: 'hit' | 'miss', el?: Element | null) {
    const rect = el?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    setFx({ key: Date.now(), kind, x, y });
  }

  function markOutcome(
    turnIndex: number,
    gift: CeremonyGift,
    correct: boolean | null,
    el?: Element | null,
  ) {
    if (correct === true) fireFx('hit', el);
    else if (correct === false) fireFx('miss', el);
    void persistTurns(patchRevealGift(turns, turnIndex, gift.id, { correct }));
  }

  function markFinal(turnIndex: number, correct: boolean | null, el?: Element | null) {
    if (correct === true) fireFx('hit', el);
    else if (correct === false) fireFx('miss', el);
    void persistTurns(patchRevealFinalVerdict(turns, turnIndex, correct));
  }

  function openGiverEdit(turnIndex: number, gift: CeremonyGift) {
    setGiverEdit({
      turnIndex,
      gift,
      givers: giftGivers(gift),
      surprise: gift.surprise === true,
    });
  }

  function saveGiverEdit() {
    if (!giverEdit) return;
    const givers = giverEdit.givers;
    const next = patchRevealGift(turns, giverEdit.turnIndex, giverEdit.gift.id, {
      giverUids: givers,
      giverId: givers[0] ?? null,
      surprise: giverEdit.surprise,
    });
    setGiverEdit(null);
    void persistTurns(next);
  }

  function openSurprise(recipientUid?: string) {
    setSurpriseFor(recipientUid ?? members[0]?.uid ?? '');
    setSurpriseTitle('');
    setSurpriseGivers([]);
    setSurpriseOutcome('pending');
    setSurpriseOpen(true);
  }

  function saveSurprise() {
    if (!surpriseTitle.trim() || !surpriseFor) return;
    const next = addRevealSurprise(turns, {
      id: `surprise-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      recipientUid: surpriseFor,
      title: surpriseTitle,
      giverUids: surpriseGivers,
      outcome: surpriseOutcome,
    });
    setSurpriseOpen(false);
    void persistTurns(next);
  }

  async function savePrizes() {
    if (busy) return;
    setBusy(true);
    try {
      await patchCeremony(groupId, {
        prizes: {
          winner: prizeWinner.trim().slice(0, 200),
          loser: prizeLoser.trim().slice(0, 200),
          second: prizeSecond.trim().slice(0, 200),
          third: prizeThird.trim().slice(0, 200),
        },
        prizeMode,
      });
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleTeams() {
    if (busy) return;
    setBusy(true);
    try {
      await patchCeremony(groupId, { revealByTeams: !byTeams });
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  const outcomeBadge = (outcome: RevealOutcome) =>
    outcome === 'hit'
      ? 'bg-success/15 text-success'
      : outcome === 'miss'
        ? 'bg-danger/15 text-danger'
        : 'bg-neutral text-muted';

  const outcomeLabel = (outcome: RevealOutcome) =>
    outcome === 'hit' ? t('score.hit') : outcome === 'miss' ? t('score.miss') : t('score.pending');

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      {fx ? (
        <ScoreFx
          key={fx.key}
          x={fx.x}
          y={fx.y}
          kind={fx.kind}
          label={fx.kind === 'hit' ? t('score.plusOne') : t('score.minusOne')}
        />
      ) : null}

      <header className="space-y-2 rounded-3xl border border-border bg-surface p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
            <Icon name="emoji_events" size={24} />
          </span>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted">
              {t('ceremony.board.score')}
            </p>
            <h2 className="font-display text-xl font-bold">{t('score.title')}</h2>
          </div>
        </div>
        <p className="text-sm text-muted">{t('score.subtitle')}</p>
        <p className="text-xs text-muted">
          {t('score.manager', { name: nameOf(ceremony.managerId) })}
          {canScore ? ` ${t('score.managerHint')}` : ''}
        </p>
        {teams.length > 0 && canScore ? (
          <label className="flex items-start gap-2 rounded-xl border border-border p-3 text-sm">
            <input
              type="checkbox"
              checked={byTeams}
              disabled={busy}
              onChange={() => void toggleTeams()}
              className="mt-0.5 size-4"
            />
            <span>
              <span className="font-semibold">{t('score.teamToggle')}</span>
              <span className="block text-xs text-muted">{t('score.teamToggleHint')}</span>
            </span>
          </label>
        ) : null}
      </header>

      <>
          {mode === 'podium' ? (
            <section className="podium-card relative space-y-4 overflow-hidden rounded-3xl border border-border bg-surface p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-full bg-tertiary/20 text-tertiary">
                  <Icon name="emoji_events" size={20} />
                </span>
                <h3 className="font-display text-lg font-bold">{t('score.podiumTitle')}</h3>
              </div>
              {podiumRows.length === 0 ? (
                <p className="text-sm text-muted">{t('score.podiumEmpty')}</p>
              ) : (
                <div className="podium-stage">
                  {([2, 1, 3] as const).map((place) => {
                    const row = podiumRows[place - 1];
                    if (!row) return null;
                    const member = rowMember(row);
                    const name = rowName(row);
                    const pct = Math.round(row.accuracy * 100);
                    const prize = prizeForPlace(place);
                    return (
                      <div key={place} className={`podium-col podium-col-${place}`}>
                        <div className={`podium-figure podium-figure-${place}`}>
                          <span className="relative inline-block">
                            <Avatar
                              name={name}
                              photoURL={row.key.startsWith('team:') ? '' : (member?.photoURL ?? '')}
                              className={`podium-avatar podium-avatar-${place}`}
                            />
                            {place === 1 ? (
                              <span className="podium-crown" aria-hidden="true">
                                <Icon name="emoji_events" size={16} />
                              </span>
                            ) : null}
                            {place === 1 ? <Burst /> : null}
                          </span>
                          <p className="mt-2 w-full truncate text-center text-sm font-semibold">
                            {name}
                          </p>
                          <p className="text-[11px] text-muted">
                            {t('score.accuracy', { pct })} ·{' '}
                            {t('score.attempts', { hits: row.hits, attempts: row.attempts })}
                          </p>
                          {prize ? <p className={`podium-prize podium-prize-${place}`}>{prize}</p> : null}
                        </div>
                        <div className={`podium-bar podium-bar-${place}`}>
                          <span className="podium-place">{placeLabel[place]}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : mode === 'winner' && winner ? (
            <section className="spotlight spotlight-winner relative overflow-hidden rounded-3xl border border-success/40 bg-success/10 p-4 sm:p-5">
              <Burst />
              <div className="relative flex items-center gap-4">
                <span className="relative inline-block shrink-0">
                  <Avatar
                    name={rowName(winner)}
                    photoURL={winner.key.startsWith('team:') ? '' : (rowMember(winner)?.photoURL ?? '')}
                    className="spotlight-avatar size-16 text-xl ring-4 ring-tertiary/60 sm:size-20 sm:text-2xl"
                  />
                  <span className="spotlight-badge" aria-hidden="true">
                    <Icon name="emoji_events" size={16} />
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-success">
                    {t('score.winner')}
                  </p>
                  <p className="truncate font-display text-xl font-bold">{rowName(winner)}</p>
                  <p className="text-sm text-muted">
                    {t('score.accuracy', { pct: Math.round(winner.accuracy * 100) })} ·{' '}
                    {t('score.attempts', { hits: winner.hits, attempts: winner.attempts })}
                  </p>
                  {prizeForPlace(1) ? (
                    <p className="mt-1.5 inline-flex rounded-full bg-surface px-3 py-1 text-sm font-semibold text-success">
                      {t('score.prizeWinner')}: {prizeForPlace(1)}
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
          ) : mode === 'punish' ? (
            <section className="spotlight spotlight-loser relative overflow-hidden rounded-3xl border border-danger/40 bg-danger/5 p-4 sm:p-5">
              {loser ? (
                <div className="relative flex items-center gap-4">
                  <span className="relative inline-block shrink-0">
                    <Avatar
                      name={rowName(loser)}
                      photoURL={loser.key.startsWith('team:') ? '' : (rowMember(loser)?.photoURL ?? '')}
                      className="spotlight-avatar-loser size-16 text-xl ring-4 ring-danger/40 sm:size-20 sm:text-2xl"
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-danger">
                      {t('score.loser')}
                    </p>
                    <p className="truncate font-display text-xl font-bold">{rowName(loser)}</p>
                    <p className="text-sm text-muted">
                      {t('score.accuracy', { pct: Math.round(loser.accuracy * 100) })} ·{' '}
                      {t('score.attempts', { hits: loser.hits, attempts: loser.attempts })}
                    </p>
                    {(prizes?.loser ?? '').trim() ? (
                      <p className="mt-1.5 inline-flex rounded-full bg-surface px-3 py-1 text-sm font-semibold text-danger">
                        {t('score.prizeLoser')}: {prizes?.loser}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : (
                <p className="relative text-sm text-muted">{t('score.noLoser')}</p>
              )}
            </section>
          ) : null}

          <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
            <h3 className="font-display text-lg font-bold">{t('score.leaderboard')}</h3>
            <ol className="space-y-2">
              {ranked.map((row, index) => {
                const isWinner = winner?.key === row.key;
                const isLoser = loser?.key === row.key && winner?.key !== row.key;
                const place = placeLabel[index + 1];
                const inPodium = mode === 'podium' && index < 3 && row.attempts > 0;
                const rowPrize =
                  mode === 'podium'
                    ? inPodium
                      ? prizeForPlace(index + 1)
                      : ''
                    : mode === 'winner' && isWinner
                      ? prizeForPlace(1)
                      : mode === 'punish' && isLoser
                        ? (prizes?.loser ?? '').trim()
                        : '';
                const pct = Math.round(row.accuracy * 100);
                const member = rowMember(row);
                return (
                  <li
                    key={row.key}
                    className={`flex items-center gap-3 rounded-2xl border p-3 ${
                      mode === 'podium' && inPodium
                        ? index === 0
                          ? 'border-tertiary/60 bg-tertiary/10'
                          : index === 1
                            ? 'border-border bg-surface shadow-[inset_3px_0_0_#c7cdd1]'
                            : 'border-border bg-surface shadow-[inset_3px_0_0_#c98c63]'
                        : mode === 'winner' && isWinner
                          ? 'border-success/50 bg-success/10'
                          : mode === 'punish' && isLoser
                            ? 'border-danger/40 bg-danger/5'
                            : 'border-border bg-surface'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <Avatar
                        name={rowName(row)}
                        photoURL={row.key.startsWith('team:') ? '' : (member?.photoURL ?? '')}
                        className="size-10 text-sm"
                      />
                      <span className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full border border-border bg-surface text-[10px] font-bold">
                        {index + 1}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        <span className="truncate">{rowName(row)}</span>
                        {mode === 'podium' && inPodium ? (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              index === 0
                                ? 'bg-tertiary text-secondary'
                                : index === 1
                                  ? 'bg-[#c7cdd1] text-secondary'
                                  : 'bg-[#c98c63] text-surface'
                            }`}
                          >
                            {place}
                          </span>
                        ) : mode === 'winner' && isWinner ? (
                          <span className="rounded-full bg-success px-2 py-0.5 text-[10px] font-bold uppercase text-surface">
                            {t('score.winner')}
                          </span>
                        ) : mode === 'punish' && isLoser ? (
                          <span className="rounded-full bg-danger px-2 py-0.5 text-[10px] font-bold uppercase text-surface">
                            {t('score.loser')}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted">
                        {row.attempts > 0
                          ? `${t('score.accuracy', { pct })} · ${t('score.attempts', {
                              hits: row.hits,
                              attempts: row.attempts,
                            })}`
                          : t('score.noAttempts')}
                      </p>
                      {row.attempts > 0 ? (
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border">
                          <div
                            className="h-full rounded-full bg-success transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      ) : null}
                      {rowPrize ? (
                        <p
                          className={`mt-1 text-xs font-semibold ${
                            mode === 'punish' ? 'text-danger' : 'text-success'
                          }`}
                        >
                          {mode === 'podium'
                            ? `${place}: ${rowPrize}`
                            : mode === 'winner'
                              ? `${t('score.prizeWinner')}: ${rowPrize}`
                              : `${t('score.prizeLoser')}: ${rowPrize}`}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 text-xs font-bold">
                      {row.hits > 0 ? (
                        <span className="rounded-full bg-success/15 px-2 py-0.5 text-success">
                          +{row.hits}
                        </span>
                      ) : null}
                      {row.misses > 0 ? (
                        <span className="rounded-full bg-danger/15 px-2 py-0.5 text-danger">
                          −{row.misses}
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
            <h3 className="font-display text-lg font-bold">{t('score.turnsTitle')}</h3>
            {canScore ? (
              <button
                type="button"
                onClick={() => openSurprise()}
                className="touch-target inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-sm font-semibold text-secondary"
              >
                <Icon name="add" size={18} />
                {t('score.addSurprise')}
              </button>
            ) : null}

            {turns.map((turn, turnIndex) => {
              // En la entregada cerrada ya no hay spoilers que proteger: se muestran todos los
              // regalos del turno (abiertos o no) para poder puntuarlos. En AI solo las sorpresas
              // (los regalos genéricos no se puntúan uno a uno).
              const visibleGifts =
                ceremony.mode === 'reyes'
                  ? ceremony.active
                    ? turn.gifts.filter(
                        (gift) => gift.opened || gift.surprise === true || gift.correct != null,
                      )
                    : turn.gifts
                  : turn.gifts.filter((gift) => gift.surprise === true);
              const openedCount = turn.gifts.filter((gift) => gift.opened).length;
              const pendingListGifts =
                canScore && ceremony.mode === 'reyes' && !ceremony.active
                  ? missingListGifts(turn.openerId)
                  : [];
              const showNoGifts =
                visibleGifts.length === 0 &&
                (ceremony.mode === 'reyes' ||
                  (turn.aiFinalGuessId == null && turn.aiFinalCorrect == null));
              return (
                <div
                  key={turnIndex}
                  className={`space-y-3 rounded-2xl border p-3 ${
                    visibleGifts.length === 0 && showNoGifts
                      ? 'border-dashed border-border'
                      : 'border-border'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Avatar
                        name={nameOf(turn.openerId)}
                        photoURL={memberByUid.get(turn.openerId)?.photoURL ?? ''}
                        className="size-8 text-xs"
                      />
                      <p className="font-semibold">{nameOf(turn.openerId)}</p>
                    </div>
                    <span className="text-xs text-muted">
                      {openedCount} {t('ceremony.giftsOpened')}
                    </span>
                  </div>

                  {showNoGifts ? (
                    <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted">
                      {t('score.noTurnGifts')}
                    </p>
                  ) : null}

                  {ceremony.mode === 'amigo_invisible' ? (
                    <div className="space-y-2 rounded-xl border border-border p-3">
                      <p className="text-sm font-semibold">
                        {turn.aiFinalGuessId
                          ? t('score.finalGuess', { name: nameOf(turn.aiFinalGuessId) })
                          : t('score.finalNoGuess')}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {turn.aiFinalCorrect != null ? (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              turn.aiFinalCorrect
                                ? 'bg-success/15 text-success'
                                : 'bg-danger/15 text-danger'
                            }`}
                          >
                            {turn.aiFinalCorrect ? t('score.hit') : t('score.miss')}
                          </span>
                        ) : null}
                        {canScore ? (
                          <>
                            <span className="text-xs text-muted">{t('score.finalVerdict')}</span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(event) =>
                                markFinal(turnIndex, true, event.currentTarget)
                              }
                              aria-pressed={turn.aiFinalCorrect === true}
                              className={`touch-target rounded-full border px-3 py-1 text-xs font-semibold ${
                                turn.aiFinalCorrect === true
                                  ? 'border-success bg-success/15 text-success'
                                  : 'border-border text-secondary'
                              }`}
                            >
                              {t('score.hit')}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(event) =>
                                markFinal(turnIndex, false, event.currentTarget)
                              }
                              aria-pressed={turn.aiFinalCorrect === false}
                              className={`touch-target rounded-full border px-3 py-1 text-xs font-semibold ${
                                turn.aiFinalCorrect === false
                                  ? 'border-danger bg-danger/15 text-danger'
                                  : 'border-border text-secondary'
                              }`}
                            >
                              {t('score.miss')}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void persistTurns(
                                patchRevealFinalVerdict(turns, turnIndex, null),
                              )}
                              className="touch-target rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted"
                            >
                              {t('score.clearOutcome')}
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {visibleGifts.map((gift, giftIndex) => {
                    const outcome = giftOutcome(gift);
                    const givers = giftGivers(gift);
                    return (
                      <div key={gift.id} className="space-y-2 rounded-xl border border-border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold">
                              {gift.title ?? t('ceremony.giftNumber', { n: giftIndex + 1 })}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
                              {gift.surprise ? (
                                <span className="rounded-full bg-tertiary/15 px-2 py-0.5 text-tertiary">
                                  {t('score.surprise')}
                                </span>
                              ) : (
                                <span className="rounded-full bg-neutral px-2 py-0.5 text-muted">
                                  {t('score.fromList')}
                                </span>
                              )}
                              <span
                                className={`rounded-full px-2 py-0.5 normal-case ${outcomeBadge(
                                  outcome,
                                )}`}
                              >
                                {outcomeLabel(outcome)}
                              </span>
                            </div>
                          </div>
                          {canScore ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openGiverEdit(turnIndex, gift)}
                              className="touch-target rounded-full border border-border px-3 py-1 text-xs font-semibold text-secondary"
                            >
                              {t('score.giversLabel')}
                            </button>
                          ) : null}
                        </div>

                        <div className="space-y-0.5 text-xs text-muted">
                          <p>
                            {givers.length > 0
                              ? t('score.giftFrom', {
                                  names: givers.map((uid) => nameOf(uid)).join(', '),
                                })
                              : t('score.unknownGiver')}
                          </p>
                          <p>
                            {gift.guessedById
                              ? t('score.guess', { name: nameOf(gift.guessedById) })
                              : t('score.noGuess')}
                          </p>
                        </div>

                        {canScore ? (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(event) =>
                                markOutcome(turnIndex, gift, true, event.currentTarget)
                              }
                              aria-pressed={gift.correct === true}
                              className={`touch-target rounded-full border px-3 py-1 text-xs font-semibold ${
                                gift.correct === true
                                  ? 'border-success bg-success/15 text-success'
                                  : 'border-border text-secondary'
                              }`}
                            >
                              {t('score.hit')}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(event) =>
                                markOutcome(turnIndex, gift, false, event.currentTarget)
                              }
                              aria-pressed={gift.correct === false}
                              className={`touch-target rounded-full border px-3 py-1 text-xs font-semibold ${
                                gift.correct === false
                                  ? 'border-danger bg-danger/15 text-danger'
                                  : 'border-border text-secondary'
                              }`}
                            >
                              {t('score.miss')}
                            </button>
                            <button
                              type="button"
                              disabled={busy || gift.correct == null}
                              onClick={() => markOutcome(turnIndex, gift, null)}
                              className="touch-target rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted disabled:opacity-40"
                            >
                              {t('score.clearOutcome')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}

                  {canScore ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {pendingListGifts.length > 0 ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => loadListGifts(turn.openerId)}
                          className="touch-target rounded-xl border border-border px-3 py-1.5 text-xs font-semibold text-secondary disabled:opacity-40"
                        >
                          {t('score.loadListGifts', { count: pendingListGifts.length })}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openSurprise(turn.openerId)}
                        className="touch-target inline-flex items-center gap-1 text-xs font-semibold text-secondary disabled:opacity-40"
                      >
                        <Icon name="add" size={16} />
                        {t('score.addSurprise')}
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
            {missingTurnMembers.map((member) => {
              const pendingListGifts =
                canScore && ceremony.mode === 'reyes' && !ceremony.active
                  ? missingListGifts(member.uid)
                  : [];
              return (
                <div
                  key={`missing-${member.uid}`}
                  className="space-y-3 rounded-2xl border border-dashed border-border p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Avatar
                        name={member.displayName}
                        photoURL={member.photoURL}
                        className="size-8 text-xs"
                      />
                      <p className="font-semibold">{member.displayName}</p>
                    </div>
                    <span className="rounded-full bg-neutral px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                      {t('score.noAttempts')}
                    </span>
                  </div>
                  <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted">
                    {t('score.noTurnGifts')}
                  </p>
                  {canScore ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {pendingListGifts.length > 0 ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => loadListGifts(member.uid)}
                          className="touch-target rounded-xl border border-border px-3 py-1.5 text-xs font-semibold text-secondary disabled:opacity-40"
                        >
                          {t('score.loadListGifts', { count: pendingListGifts.length })}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openSurprise(member.uid)}
                        className="touch-target inline-flex items-center gap-1 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold text-secondary disabled:opacity-40"
                      >
                        <Icon name="add" size={16} />
                        {t('score.addSurprise')}
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </section>
      </>

      <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
        <h3 className="font-display text-lg font-bold">{t('score.prizesTitle')}</h3>
        <div role="group" aria-label={t('score.prizeMode')} className="space-y-1">
          <span className="text-sm font-semibold">{t('score.prizeMode')}</span>
          {isAdmin ? (
            <div className="flex flex-wrap gap-1.5">
              {(['winner', 'punish', 'podium'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={prizeMode === value}
                  onClick={() => setPrizeMode(value)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    prizeMode === value
                      ? 'bg-secondary text-white'
                      : 'border border-border text-muted hover:border-secondary'
                  }`}
                >
                  {modeLabel[value]}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">{modeLabel[mode]}</p>
          )}
        </div>
        {isAdmin ? (
          <>
            {prizeMode === 'winner' ? (
              <label className="block space-y-1 text-sm">
                <span className="font-semibold">{t('score.prizeWinner')}</span>
                <input
                  type="text"
                  value={prizeWinner}
                  maxLength={200}
                  onChange={(event) => setPrizeWinner(event.target.value)}
                  placeholder={t('score.prizeWinnerPlaceholder')}
                  className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm"
                />
              </label>
            ) : prizeMode === 'punish' ? (
              <label className="block space-y-1 text-sm">
                <span className="font-semibold">{t('score.prizeLoser')}</span>
                <input
                  type="text"
                  value={prizeLoser}
                  maxLength={200}
                  onChange={(event) => setPrizeLoser(event.target.value)}
                  placeholder={t('score.prizeLoserPlaceholder')}
                  className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm"
                />
              </label>
            ) : (
              <div className="space-y-3">
                <label className="block space-y-1 text-sm">
                  <span className="font-semibold">{t('score.prizeFirst')}</span>
                  <input
                    type="text"
                    value={prizeWinner}
                    maxLength={200}
                    onChange={(event) => setPrizeWinner(event.target.value)}
                    placeholder={t('score.prizeWinnerPlaceholder')}
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm"
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="font-semibold">{t('score.prizeSecond')}</span>
                  <input
                    type="text"
                    value={prizeSecond}
                    maxLength={200}
                    onChange={(event) => setPrizeSecond(event.target.value)}
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm"
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="font-semibold">{t('score.prizeThird')}</span>
                  <input
                    type="text"
                    value={prizeThird}
                    maxLength={200}
                    onChange={(event) => setPrizeThird(event.target.value)}
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm"
                  />
                </label>
              </div>
            )}
            <button
              type="button"
              disabled={busy || !prizeDirty}
              onClick={() => void savePrizes()}
              className="touch-target rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-surface disabled:opacity-40"
            >
              {t('score.savePrizes')}
            </button>
          </>
        ) : (
          <>
            {mode === 'winner' && (prizes?.winner ?? '').trim() ? (
              <p className="text-sm">
                <span className="font-semibold">{t('score.prizeWinner')}:</span>{' '}
                {prizes?.winner}
              </p>
            ) : null}
            {mode === 'punish' && (prizes?.loser ?? '').trim() ? (
              <p className="text-sm">
                <span className="font-semibold">{t('score.prizeLoser')}:</span>{' '}
                {prizes?.loser}
              </p>
            ) : null}
            {mode === 'podium'
              ? ([1, 2, 3] as const).map((place) =>
                  prizeForPlace(place) ? (
                    <p key={place} className="text-sm">
                      <span className="font-semibold">{placeLabel[place]}:</span>{' '}
                      {prizeForPlace(place)}
                    </p>
                  ) : null,
                )
              : null}
            {((mode === 'winner' && !(prizes?.winner ?? '').trim()) ||
              (mode === 'punish' && !(prizes?.loser ?? '').trim()) ||
              (mode === 'podium' &&
                !prizeForPlace(1) &&
                !prizeForPlace(2) &&
                !prizeForPlace(3))) ? (
              <p className="text-sm text-muted">{t('score.adminOnlyPrizes')}</p>
            ) : null}
          </>
        )}
      </section>

      <Sheet
        open={giverEdit !== null}
        title={t('score.giversLabel')}
        onClose={() => setGiverEdit(null)}
        dirty={
          giverEdit
            ? giverEdit.surprise !== (giverEdit.gift.surprise === true) ||
              giverEdit.givers.join(',') !== giftGivers(giverEdit.gift).join(',')
            : false
        }
        footer={(requestClose) => (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              className="touch-target rounded-xl border border-border px-4 py-2 text-sm font-semibold text-secondary"
            >
              {t('score.cancel')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={saveGiverEdit}
              className="touch-target rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-surface disabled:opacity-40"
            >
              {t('score.save')}
            </button>
          </div>
        )}
      >
        {giverEdit ? (
          <div className="space-y-3">
            <p className="text-sm font-semibold">
              {giverEdit.gift.title ?? t('ceremony.giftNumber', { n: 1 })}
            </p>
            <p className="text-xs text-muted">{t('score.multiGiversHint')}</p>
            <div className="flex flex-wrap gap-2">
              {members.map((member) => {
                const selected = giverEdit.givers.includes(member.uid);
                return (
                  <button
                    key={member.uid}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      setGiverEdit({
                        ...giverEdit,
                        givers: toggleUid(giverEdit.givers, member.uid),
                      })
                    }
                    className={`touch-target rounded-full border px-3 py-1.5 text-sm font-semibold ${
                      selected
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border text-secondary'
                    }`}
                  >
                    {member.displayName}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={giverEdit.surprise}
                onChange={(event) =>
                  setGiverEdit({ ...giverEdit, surprise: event.target.checked })
                }
                className="size-4"
              />
              {t('score.surprise')}
            </label>
          </div>
        ) : null}
      </Sheet>

      <Sheet
        open={surpriseOpen}
        title={t('score.surpriseTitle')}
        onClose={() => setSurpriseOpen(false)}
        dirty={surpriseTitle.trim().length > 0}
        footer={(requestClose) => (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              className="touch-target rounded-xl border border-border px-4 py-2 text-sm font-semibold text-secondary"
            >
              {t('score.cancel')}
            </button>
            <button
              type="button"
              disabled={busy || !surpriseTitle.trim() || !surpriseFor}
              onClick={saveSurprise}
              className="touch-target rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-surface disabled:opacity-40"
            >
              {t('score.save')}
            </button>
          </div>
        )}
      >
        <div className="space-y-4">
          <label className="block space-y-1 text-sm">
            <span className="font-semibold">{t('score.surpriseRecipient')}</span>
            <select
              value={surpriseFor}
              onChange={(event) => setSurpriseFor(event.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm"
            >
              {members.map((member) => (
                <option key={member.uid} value={member.uid}>
                  {member.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold">{t('score.surpriseName')}</span>
            <input
              type="text"
              value={surpriseTitle}
              maxLength={200}
              onChange={(event) => setSurpriseTitle(event.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm"
            />
          </label>
          <div className="space-y-1 text-sm">
            <span className="font-semibold">{t('score.surpriseGivers')}</span>
            <p className="text-xs text-muted">{t('score.multiGiversHint')}</p>
            <div className="flex flex-wrap gap-2">
              {members.map((member) => {
                const selected = surpriseGivers.includes(member.uid);
                return (
                  <button
                    key={member.uid}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSurpriseGivers(toggleUid(surpriseGivers, member.uid))}
                    className={`touch-target rounded-full border px-3 py-1.5 text-sm font-semibold ${
                      selected
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border text-secondary'
                    }`}
                  >
                    {member.displayName}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-sm font-semibold">{t('score.surpriseOutcome')}</span>
            <div className="flex flex-wrap gap-2">
              {(['pending', 'hit', 'miss'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={surpriseOutcome === value}
                  onClick={() => setSurpriseOutcome(value)}
                  className={`touch-target rounded-full border px-3 py-1 text-sm font-semibold ${
                    surpriseOutcome === value
                      ? value === 'hit'
                        ? 'border-success bg-success/15 text-success'
                        : value === 'miss'
                          ? 'border-danger bg-danger/15 text-danger'
                          : 'border-border bg-neutral text-secondary'
                      : 'border-border text-secondary'
                  }`}
                >
                  {outcomeLabel(value)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
