import type { Wish } from './wishes';
import type { GroupSettings } from './settings';

/**
 * Entrega de regalos en vivo (docs/specs/amigo-invisible-celebracion.md).
 *
 * Un solo documento público por grupo (`groups/{gid}/state/ceremony`) con el estado que miran
 * todos los móviles. En amigo invisible el doc no lleva títulos ni autores; en Reyes lleva el
 * título de cada regalo (el autor nunca se guarda aquí) y se enseña al abrirlo.
 */
export type CeremonyMode = 'reyes' | 'amigo_invisible';

export type CeremonyGift = {
  id: string;
  /** Solo en Reyes; en amigo invisible no viaja. */
  title?: string;
  opened: boolean;
  guessedById: string | null;
  correct?: boolean | null;
  /** Solo se escribe cuando hay veredicto de la apuesta (Reyes); nunca en amigo invisible. */
  giverId?: string | null;
  /** Varios compradores del mismo regalo: la apuesta acierta si coincide con cualquiera. */
  giverUids?: string[];
  /** Regalo no listado (sorpresa), añadido en la entrega o en la revelación. */
  surprise?: boolean;
};

/** Un turno ya jugado de la ceremonia: quién abrió, sus regalos y su apuesta final en AI. */
export type CeremonyTurn = {
  openerId: string;
  gifts: CeremonyGift[];
  aiFinalGuessId?: string | null;
  aiFinalCorrect?: boolean | null;
};

export type CeremonyPrizes = {
  winner: string;
  loser: string;
  /** Clasificación: premios de 2º y 3º puesto (el 1º usa `winner`). */
  second: string;
  third: string;
};

/** Modalidad de premio de la puntuación: trofeo al ganador, castigo al último o podio 1º-2º-3º. */
export type CeremonyPrizeMode = 'winner' | 'punish' | 'podium';

export type CeremonyPrivateGift = {
  giftId: string;
  fromId: string;
  title?: string;
};

export type CeremonyState = {
  active: boolean;
  mode: CeremonyMode;
  openerId: string;
  managerId: string;
  gifts: CeremonyGift[];
  aiFinalGuessId: string | null;
  aiFinalRevealed: boolean;
  /** Veredicto del regalante en amigo invisible: true si la apuesta acertó. */
  aiFinalCorrect?: boolean | null;
  /** Personas que ya han abierto sus regalos en esta ceremonia (para el siguiente turno). */
  playedUids?: string[];
  /** Apuestas (giftId -> uid) y veredictos (giftId -> resultado), mutables por cualquier miembro. */
  guesses?: Record<string, string>;
  verdicts?: Record<string, { correct: boolean; giverId: string }>;
  /** Turnos ya cerrados de la ceremonia (para la revelación y la puntuación). */
  history?: CeremonyTurn[];
  /** Premios de la revelación (los configura un admin/owner). */
  prizes?: CeremonyPrizes;
  prizeMode?: CeremonyPrizeMode;
  /** Puntuar por colectivos en la revelación (si hay colectivos). */
  revealByTeams?: boolean;
  updatedAt?: unknown;
};

export function ceremonyModeFor(
  settings: Pick<GroupSettings, 'mode' | 'topology'> & {
    ceremonyMode?: 'reyes' | 'amigo_invisible' | null;
  },
): CeremonyMode {
  if (settings.ceremonyMode === 'reyes' || settings.ceremonyMode === 'amigo_invisible') {
    return settings.ceremonyMode;
  }
  return settings.mode === 'secret_santa' || settings.topology === 'one_to_one'
    ? 'amigo_invisible'
    : 'reyes';
}

/**
 * Los regalos que abre una persona salen de sus deseos ya comprados o reservados. En amigo
 * invisible solo se lleva la cuenta (sin título) para que el doc público no filtre nada.
 */
export function buildCeremonyGifts(
  wishes: readonly Wish[],
  openerUid: string,
  mode: CeremonyMode,
): CeremonyGift[] {
  return wishes
    .filter(
      (wish) =>
        wish.recipientUid === openerUid &&
        (wish.type ?? 'wish') === 'wish' &&
        (wish.state?.status === 'bought' || wish.state?.status === 'reserved'),
    )
    .map((wish) => ({
      id: wish.id,
      ...(mode === 'reyes' ? { title: wish.title } : {}),
      opened: false,
      guessedById: null,
    }));
}

/**
 * Subdocumentos privados (`state/ceremony/private/{giftId}`): el autor y el título viven aquí
 * para que el documento público no los filtre. Solo Reyes tiene autores conocidos de antemano;
 * en amigo invisible no se crean (ni título ni autor viajan).
 */
export function buildCeremonyPrivateGifts(
  wishes: readonly Wish[],
  openerUid: string,
  mode: CeremonyMode,
): CeremonyPrivateGift[] {
  if (mode !== 'reyes') return [];
  const out: CeremonyPrivateGift[] = [];
  for (const wish of wishes) {
    if (
      wish.recipientUid !== openerUid ||
      (wish.type ?? 'wish') !== 'wish' ||
      !(wish.state?.status === 'bought' || wish.state?.status === 'reserved')
    ) {
      continue;
    }
    const fromId =
      wish.state?.buyerUids?.[0] ??
      wish.state?.boughtByUid ??
      wish.state?.reservedByUid ??
      null;
    if (!fromId) continue;
    out.push({ giftId: wish.id, fromId, title: wish.title });
  }
  return out;
}

export function guessVerdict(
  guessedById: string | null,
  fromId: string | null | undefined,
  fromIds?: readonly string[],
): { correct: boolean; giverId: string } | null {
  const givers = fromIds && fromIds.length > 0 ? fromIds : fromId ? [fromId] : [];
  const first = givers[0];
  if (!guessedById || !first) return null;
  return { correct: givers.includes(guessedById), giverId: first };
}

/** Quiénes regalaron un regalo (uno o varios compradores). */
export function giftGivers(gift: Pick<CeremonyGift, 'giverId' | 'giverUids'>): string[] {
  if (gift.giverUids && gift.giverUids.length > 0) return gift.giverUids;
  return gift.giverId ? [gift.giverId] : [];
}

export function startCeremonyState(input: {
  mode: CeremonyMode;
  managerId: string;
  openerId: string;
  gifts: CeremonyGift[];
}): CeremonyState {
  return {
    active: true,
    mode: input.mode,
    openerId: input.openerId,
    managerId: input.managerId,
    gifts: input.gifts,
    aiFinalGuessId: null,
    aiFinalRevealed: false,
    aiFinalCorrect: null,
    playedUids: [],
    guesses: {},
    verdicts: {},
    history: [],
    prizes: { winner: '', loser: '', second: '', third: '' },
    prizeMode: 'winner',
    revealByTeams: false,
  };
}

export function ceremonyProgress(gifts: readonly CeremonyGift[]): {
  opened: number;
  total: number;
  allOpened: boolean;
} {
  const total = gifts.length;
  const opened = gifts.filter((gift) => gift.opened).length;
  return { opened, total, allOpened: total > 0 && opened === total };
}

export function setGiftOpened(
  gifts: readonly CeremonyGift[],
  giftId: string,
  opened: boolean,
): CeremonyGift[] {
  return gifts.map((gift) => (gift.id === giftId ? { ...gift, opened } : gift));
}

export function setGiftGuess(
  gifts: readonly CeremonyGift[],
  giftId: string,
  memberUid: string,
): CeremonyGift[] {
  return gifts.map((gift) =>
    gift.id === giftId
      ? { ...gift, guessedById: memberUid, correct: null, giverId: null }
      : gift,
  );
}

export function applyVerdict(
  gifts: readonly CeremonyGift[],
  giftId: string,
  verdict: { correct: boolean; giverId: string },
): CeremonyGift[] {
  return gifts.map((gift) => (gift.id === giftId ? { ...gift, ...verdict } : gift));
}

export function addExtraGift(
  gifts: readonly CeremonyGift[],
  title: string | null,
  id: string,
): CeremonyGift[] {
  const clean = title?.trim();
  return [
    ...gifts,
    {
      id,
      ...(clean ? { title: clean.slice(0, 120) } : {}),
      opened: false,
      guessedById: null,
      surprise: true,
    },
  ];
}

/** El turno que está en curso, tal como se guardará en el historial. */
export function turnFromCeremony(
  ceremony: Pick<CeremonyState, 'openerId' | 'gifts' | 'aiFinalGuessId' | 'aiFinalCorrect'>,
  gifts: CeremonyGift[] = ceremony.gifts,
): CeremonyTurn {
  return {
    openerId: ceremony.openerId,
    gifts,
    aiFinalGuessId: ceremony.aiFinalGuessId ?? null,
    aiFinalCorrect: ceremony.aiFinalCorrect ?? null,
  };
}

export function turnHasContent(turn: CeremonyTurn): boolean {
  return (
    turn.gifts.some((gift) => gift.opened || !!gift.guessedById || gift.surprise === true) ||
    turn.aiFinalGuessId != null ||
    turn.aiFinalCorrect != null
  );
}

/** Normaliza un regalo tal como se lee de Firestore (documento público o turno del historial). */
function parseCeremonyGift(
  entry: unknown,
  mode: CeremonyMode,
  allowTitle: boolean,
  guesses?: Record<string, string>,
  verdicts?: Record<string, { correct: boolean; giverId: string }>,
): CeremonyGift | null {
  if (!entry || typeof entry !== 'object') return null;
  const record = entry as Record<string, unknown>;
  if (typeof record.id !== 'string') return null;
  const guess = guesses?.[record.id];
  const verdict = verdicts?.[record.id];
  const giverUids = Array.isArray(record.giverUids)
    ? record.giverUids.filter((uid): uid is string => typeof uid === 'string' && uid.length > 0)
    : [];
  const titleAllowed = mode === 'reyes' || allowTitle;
  return {
    id: record.id,
    ...(typeof record.title === 'string' && titleAllowed ? { title: record.title } : {}),
    opened: record.opened === true,
    guessedById: guess ?? (typeof record.guessedById === 'string' ? record.guessedById : null),
    ...(verdict
      ? { correct: verdict.correct, giverId: verdict.giverId }
      : {
          ...(typeof record.correct === 'boolean' ? { correct: record.correct } : {}),
          ...(typeof record.giverId === 'string' ? { giverId: record.giverId } : {}),
        }),
    ...(giverUids.length > 0 ? { giverUids } : {}),
    ...(record.surprise === true ? { surprise: true } : {}),
  };
}

function parsePrizes(raw: unknown): CeremonyPrizes {
  const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const clean = (value: unknown) =>
    typeof value === 'string' ? value.slice(0, 200) : '';
  return {
    winner: clean(data.winner),
    loser: clean(data.loser),
    second: clean(data.second),
    third: clean(data.third),
  };
}

function parsePrizeMode(raw: unknown): CeremonyPrizeMode {
  return raw === 'punish' || raw === 'podium' || raw === 'winner' ? raw : 'winner';
}

/** Normaliza el documento leído de Firestore; ausente o con forma rara = sin ceremonia. */
export function normalizeCeremony(raw: unknown): CeremonyState | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const mode = data.mode === 'amigo_invisible' ? 'amigo_invisible' : data.mode === 'reyes' ? 'reyes' : null;
  if (!mode || typeof data.managerId !== 'string' || typeof data.openerId !== 'string') return null;
  const guesses: Record<string, string> = {};
  if (data.guesses && typeof data.guesses === 'object' && !Array.isArray(data.guesses)) {
    for (const [key, value] of Object.entries(data.guesses as Record<string, unknown>)) {
      if (typeof value === 'string') guesses[key] = value;
    }
  }
  const verdicts: Record<string, { correct: boolean; giverId: string }> = {};
  if (data.verdicts && typeof data.verdicts === 'object' && !Array.isArray(data.verdicts)) {
    for (const [key, value] of Object.entries(data.verdicts as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Record<string, unknown>;
      if (typeof entry.correct === 'boolean' && typeof entry.giverId === 'string') {
        verdicts[key] = { correct: entry.correct, giverId: entry.giverId };
      }
    }
  }
  const rawGifts = Array.isArray(data.gifts) ? data.gifts : [];
  const gifts: CeremonyGift[] = [];
  for (const entry of rawGifts) {
    const gift = parseCeremonyGift(entry, mode, false, guesses, verdicts);
    if (gift) gifts.push(gift);
  }
  const rawHistory = Array.isArray(data.history) ? data.history : [];
  const history: CeremonyTurn[] = [];
  for (const rawTurn of rawHistory) {
    if (!rawTurn || typeof rawTurn !== 'object') continue;
    const turn = rawTurn as Record<string, unknown>;
    if (typeof turn.openerId !== 'string') continue;
    const turnGifts: CeremonyGift[] = [];
    if (Array.isArray(turn.gifts)) {
      for (const entry of turn.gifts) {
        // Los turnos del historial guardan el título ya revelado (en AI solo los añadidos en la
        // revelación lo traen); la ceremonia en directo sigue sin filtrarlo.
        const gift = parseCeremonyGift(entry, mode, true);
        if (gift) turnGifts.push(gift);
      }
    }
    history.push({
      openerId: turn.openerId,
      gifts: turnGifts,
      aiFinalGuessId: typeof turn.aiFinalGuessId === 'string' ? turn.aiFinalGuessId : null,
      aiFinalCorrect: typeof turn.aiFinalCorrect === 'boolean' ? turn.aiFinalCorrect : null,
    });
  }
  return {
    active: data.active === true,
    mode,
    openerId: data.openerId,
    managerId: data.managerId,
    gifts,
    aiFinalGuessId: typeof data.aiFinalGuessId === 'string' ? data.aiFinalGuessId : null,
    aiFinalRevealed: data.aiFinalRevealed === true,
    aiFinalCorrect: typeof data.aiFinalCorrect === 'boolean' ? data.aiFinalCorrect : null,
    playedUids: Array.isArray(data.playedUids)
      ? data.playedUids.filter((uid): uid is string => typeof uid === 'string')
      : [],
    guesses,
    verdicts,
    history,
    prizes: parsePrizes(data.prizes),
    prizeMode: parsePrizeMode(data.prizeMode),
    revealByTeams: data.revealByTeams === true,
    updatedAt: data.updatedAt,
  };
}

export function guessCandidates<T extends { uid: string }>(
  members: readonly T[],
  openerUid: string,
): T[] {
  return members.filter((member) => member.uid !== openerUid);
}

export function ceremonyCanManage(
  ceremony: CeremonyState,
  viewerUid: string,
  isAdmin: boolean,
): boolean {
  return isAdmin || viewerUid === ceremony.managerId;
}

export function ceremonyMayToggleOpened(
  ceremony: CeremonyState,
  viewerUid: string,
  isAdmin: boolean,
): boolean {
  return ceremonyCanManage(ceremony, viewerUid, isAdmin) || viewerUid === ceremony.openerId;
}
