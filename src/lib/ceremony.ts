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
};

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
): { correct: boolean; giverId: string } | null {
  if (!guessedById || !fromId) return null;
  return { correct: guessedById === fromId, giverId: fromId };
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
    },
  ];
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
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.id !== 'string') continue;
    const guess = guesses[record.id];
    const verdict = verdicts[record.id];
    gifts.push({
      id: record.id,
      ...(typeof record.title === 'string' && mode === 'reyes' ? { title: record.title } : {}),
      opened: record.opened === true,
      guessedById:
        guess ?? (typeof record.guessedById === 'string' ? record.guessedById : null),
      ...(verdict
        ? { correct: verdict.correct, giverId: verdict.giverId }
        : {
            ...(typeof record.correct === 'boolean' ? { correct: record.correct } : {}),
            ...(typeof record.giverId === 'string' ? { giverId: record.giverId } : {}),
          }),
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
