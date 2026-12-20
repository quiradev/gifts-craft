import type { Exclusion } from '../data/groups';

/**
 * Reglas de las exclusiones del sorteo ("vetos").
 *
 * Una exclusión es simétrica: `{uidA, uidB}` significa que A no puede regalar a B ni B a A
 * (parejas, hermanos, convivientes). El sorteo forma un ciclo único, así que cada persona
 * necesita al menos **dos** parejas posibles para que el resultado sea aleatorio; si solo le
 * queda una, esa persona tiene asignación fija y el sorteo deja de ser un sorteo. Con dos
 * miembros la única pareja es la del otro y no se puede vetar nada (requisito 1).
 *
 * Este módulo es la única fuente de esa regla: lo usan la interfaz (qué opciones se pueden
 * marcar) y el motor del sorteo (`analyzeFeasibility`), de modo que no pueden discrepar.
 */

export const MIN_RANDOM_OPTIONS = 2;

export type ExclusionPair = { uidA: string; uidB: string };

/** Ordena el par como lo guarda `setExclusions` (uidA < uidB) para no duplicar (A,B) y (B,A). */
export function normalizePair(a: string, b: string): ExclusionPair {
  const [first, second] = [a, b].sort();
  return { uidA: first ?? a, uidB: second ?? b };
}

export function pairKey(a: string, b: string): string {
  const { uidA, uidB } = normalizePair(a, b);
  return `${uidA}|${uidB}`;
}

export function isExcluded(exclusions: ExclusionPair[], a: string, b: string): boolean {
  const key = pairKey(a, b);
  return exclusions.some((pair) => pairKey(pair.uidA, pair.uidB) === key);
}

/** Parejas posibles de `uid`: el resto de miembros menos los vetados. */
export function possibleRecipients(members: string[], exclusions: ExclusionPair[], uid: string): string[] {
  return members.filter((other) => other !== uid && !isExcluded(exclusions, uid, other));
}

/**
 * Mínimo de parejas posibles por persona. Con dos miembros el otro es la única pareja (un
 * ciclo de dos es legal); a partir de tres, una sola pareja posible es elección directa.
 */
export function requiredOptions(memberCount: number): number {
  return memberCount <= 2 ? 1 : MIN_RANDOM_OPTIONS;
}

export type ExclusionGate =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'self' | 'not_member' | 'already' | 'too_few_options';
      /** Quiénes se quedarían sin alternativas al añadir el veto. */
      blocked: string[];
    };

/** ¿Se puede añadir esta pareja a los vetos actuales? */
export function canExcludePair(
  members: string[],
  exclusions: ExclusionPair[],
  a: string,
  b: string,
): ExclusionGate {
  if (a === b) return { allowed: false, reason: 'self', blocked: [] };
  if (!members.includes(a) || !members.includes(b)) {
    return { allowed: false, reason: 'not_member', blocked: [] };
  }
  if (isExcluded(exclusions, a, b)) return { allowed: false, reason: 'already', blocked: [] };

  const next = [...exclusions, normalizePair(a, b)];
  const required = requiredOptions(members.length);
  const blocked = [a, b].filter(
    (uid) => possibleRecipients(members, next, uid).length < required,
  );
  if (blocked.length > 0) return { allowed: false, reason: 'too_few_options', blocked };
  return { allowed: true };
}

/**
 * Miembros que con los vetos actuales tienen menos parejas de las necesarias para que el
 * sorteo sea aleatorio. Lista vacía = configuración sana. (Sirve también para detectar
 * configuraciones antiguas que ya venían así.)
 */
export function forcedMembers(members: string[], exclusions: ExclusionPair[]): string[] {
  if (members.length < 2) return [];
  const required = requiredOptions(members.length);
  return members.filter((uid) => possibleRecipients(members, exclusions, uid).length < required);
}

/** Los vetos que tocan a una persona, para pintar su contador en la lista. */
export function exclusionsFor(exclusions: Exclusion[], uid: string): Exclusion[] {
  return exclusions.filter((pair) => pair.uidA === uid || pair.uidB === uid);
}
