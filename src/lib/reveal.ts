import { giftGivers } from './ceremony';
import type { CeremonyGift, CeremonyMode, CeremonyState, CeremonyTurn } from './ceremony';

/**
 * Puntuación de la revelación (pestaña «Revelación»).
 *
 * Cada regalo abierto es un intento de adivinar quién lo regaló. Los aciertos y fallos se
 * atribuyen a quien recibió el regalo (o a su colectivo si se puntúa por equipos), y la
 * clasificación ordena por porcentaje de acierto —«el que falle menos»— y no por número bruto de
 * puntos: quien recibe un solo regalo no puede competir contra quien recibe cinco.
 */
export type RevealOutcome = 'hit' | 'miss' | 'pending';

export type RevealTeam = {
  id: string;
  name: string;
  memberUids: string[];
};

export type RevealScore = {
  /** `uid:<uid>` o `team:<id>`. */
  key: string;
  memberUids: string[];
  attempts: number;
  hits: number;
  misses: number;
  /** 0..1; 0 cuando no hay intentos. */
  accuracy: number;
};

/** Todos los turnos de la ceremonia: el historial y, si procede, el turno en curso. */
export function revealTurns(ceremony: CeremonyState): CeremonyTurn[] {
  const history = ceremony.history ?? [];
  if (!ceremony.active && history.length > 0) return history;
  if (ceremony.gifts.length === 0) return [...history];
  const current: CeremonyTurn = {
    openerId: ceremony.openerId,
    gifts: ceremony.gifts,
    aiFinalGuessId: ceremony.aiFinalGuessId,
    aiFinalCorrect: ceremony.aiFinalCorrect,
  };
  return [...history, current];
}

/** Resultado de un regalo: acierto, fallo o pendiente de veredicto. */
export function giftOutcome(gift: CeremonyGift): RevealOutcome {
  if (gift.correct === true) return 'hit';
  if (gift.correct === false) return 'miss';
  if (gift.guessedById) {
    const givers = giftGivers(gift);
    if (givers.length > 0) return givers.includes(gift.guessedById) ? 'hit' : 'miss';
  }
  return 'pending';
}

/** ¿Hay algo que revelar o puntuar? Solo entonces aparece la pestaña. */
export function canShowReveal(ceremony: CeremonyState | null): boolean {
  if (!ceremony || ceremony.active) return false;
  return revealTurns(ceremony).some(
    (turn) =>
      turn.gifts.length > 0 ||
      turn.aiFinalGuessId != null ||
      turn.aiFinalCorrect != null,
  );
}

function emptyScore(key: string, memberUids: string[]): RevealScore {
  return { key, memberUids, attempts: 0, hits: 0, misses: 0, accuracy: 0 };
}

export function computeRevealScores(
  turns: readonly CeremonyTurn[],
  options: {
    mode: CeremonyMode;
    memberUids: readonly string[];
    teams?: readonly RevealTeam[];
    byTeams?: boolean;
  },
): RevealScore[] {
  const { mode, memberUids, teams = [], byTeams = false } = options;
  const teamOf = new Map<string, RevealTeam>();
  if (byTeams) {
    for (const team of teams) {
      for (const uid of team.memberUids) {
        if (!teamOf.has(uid)) teamOf.set(uid, team);
      }
    }
  }
  const buckets = new Map<string, RevealScore>();
  const ensure = (uid: string) => {
    const team = teamOf.get(uid);
    const key = team ? `team:${team.id}` : `uid:${uid}`;
    const existing = buckets.get(key);
    if (existing) return existing;
    const created = emptyScore(key, team ? [...team.memberUids] : [uid]);
    buckets.set(key, created);
    return created;
  };
  for (const uid of memberUids) ensure(uid);

  for (const turn of turns) {
    const row = ensure(turn.openerId);
    if (mode === 'amigo_invisible') {
      if (turn.aiFinalCorrect === true) {
        row.attempts += 1;
        row.hits += 1;
      } else if (turn.aiFinalCorrect === false) {
        row.attempts += 1;
        row.misses += 1;
      }
      // Los regalos sorpresa añadidos en la revelación también cuentan si se marcan.
      for (const gift of turn.gifts) {
        if (gift.surprise !== true) continue;
        const outcome = giftOutcome(gift);
        if (outcome === 'pending') continue;
        row.attempts += 1;
        if (outcome === 'hit') row.hits += 1;
        else row.misses += 1;
      }
      continue;
    }
    for (const gift of turn.gifts) {
      const outcome = giftOutcome(gift);
      if (outcome === 'pending') continue;
      row.attempts += 1;
      if (outcome === 'hit') row.hits += 1;
      else row.misses += 1;
    }
  }

  const rows = [...buckets.values()];
  for (const row of rows) {
    row.accuracy = row.attempts > 0 ? row.hits / row.attempts : 0;
  }
  return rows;
}

/**
 * Ordena la clasificación: primero quienes tienen intentos y, dentro de ellos, menos fallos
 * proporcionales. Empates: menos fallos, más aciertos, más intentos y nombre.
 */
export function rankRevealScores(
  rows: readonly RevealScore[],
  nameOf: (row: RevealScore) => string,
): RevealScore[] {
  return [...rows].sort((a, b) => {
    const aHas = a.attempts > 0 ? 0 : 1;
    const bHas = b.attempts > 0 ? 0 : 1;
    if (aHas !== bHas) return aHas - bHas;
    if (a.accuracy !== b.accuracy) return b.accuracy - a.accuracy;
    if (a.misses !== b.misses) return a.misses - b.misses;
    if (a.hits !== b.hits) return b.hits - a.hits;
    if (a.attempts !== b.attempts) return b.attempts - a.attempts;
    return nameOf(a).localeCompare(nameOf(b));
  });
}

export function pickWinnerLoser(ranked: readonly RevealScore[]): {
  winner: RevealScore | null;
  loser: RevealScore | null;
} {
  const eligible = ranked.filter((row) => row.attempts > 0);
  return {
    winner: eligible[0] ?? null,
    loser: eligible.length > 1 ? (eligible[eligible.length - 1] ?? null) : null,
  };
}

/** Aplica un cambio a un regalo de un turno; recalcula el veredicto si cambian los regalantes. */
export function patchRevealGift(
  turns: readonly CeremonyTurn[],
  turnIndex: number,
  giftId: string,
  patch: Partial<CeremonyGift>,
): CeremonyTurn[] {
  return turns.map((turn, index) => {
    if (index !== turnIndex) return turn;
    return {
      ...turn,
      gifts: turn.gifts.map((gift) => {
        if (gift.id !== giftId) return gift;
        const next: CeremonyGift = { ...gift, ...patch };
        if ('giverUids' in patch || 'giverId' in patch) {
          const givers = giftGivers(next);
          if (next.guessedById && givers.length > 0) {
            next.correct = givers.includes(next.guessedById);
          }
        }
        return next;
      }),
    };
  });
}

/** Marca el veredicto de la apuesta final de un turno de amigo invisible. */
export function patchRevealFinalVerdict(
  turns: readonly CeremonyTurn[],
  turnIndex: number,
  correct: boolean | null,
): CeremonyTurn[] {
  return turns.map((turn, index) =>
    index === turnIndex ? { ...turn, aiFinalCorrect: correct } : turn,
  );
}

/** Añade un regalo sorpresa a un participante (crea su turno si aún no existe). */
export function addRevealSurprise(
  turns: readonly CeremonyTurn[],
  input: {
    id: string;
    recipientUid: string;
    title: string;
    giverUids: string[];
    outcome?: RevealOutcome;
  },
): CeremonyTurn[] {
  const title = input.title.trim().slice(0, 200) || 'Regalo sorpresa';
  const givers = input.giverUids.filter((uid) => uid.length > 0);
  const gift: CeremonyGift = {
    id: input.id,
    title,
    opened: true,
    guessedById: null,
    correct: input.outcome === 'hit' ? true : input.outcome === 'miss' ? false : null,
    giverId: givers[0] ?? null,
    ...(givers.length > 0 ? { giverUids: givers } : {}),
    surprise: true,
  };
  const existingIndex = turns.findIndex((turn) => turn.openerId === input.recipientUid);
  if (existingIndex >= 0) {
    return turns.map((turn, index) =>
      index === existingIndex ? { ...turn, gifts: [...turn.gifts, gift] } : turn,
    );
  }
  return [...turns, { openerId: input.recipientUid, gifts: [gift] }];
}
