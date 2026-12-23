/**
 * Draw engine for Secret Santa style assignments.
 *
 * Constraint: a single cycle (everybody gives to one person, everybody receives from one
 * person, no fixed points, exclusions respected). Finding it is a Hamiltonian cycle in
 * the "allowed" graph — NP-hard in general, trivial in practice for 3–60 people because
 * the graph is dense and we only forbid a handful of pairs.
 */

import { possibleRecipients, requiredOptions } from './exclusions';

export type Exclusion = { uidA: string; uidB: string };

export type DrawResult =
  | { ok: true; assignments: Record<string, string[]>; attempts: number }
  | { ok: false; reason: DrawFailure; blocked: string[] };

export type DrawFailure =
  | 'too_few_members'
  | 'no_outgoing_edge'
  | 'no_incoming_edge'
  | 'too_few_options'
  | 'unsatisfiable'
  | 'budget_exhausted';

/**
 * Two is the floor: with two people the only legal cycle is each gifting the other, which is a
 * real (if degenerate) way for a couple to play, and refusing it was blocking them for nothing.
 */
const MIN_MEMBERS = 2;

function pairKey(a: string, b: string): string {
  return `${a}|${b}`;
}

function buildBlockedSet(exclusions: Exclusion[]): Set<string> {
  const blocked = new Set<string>();
  for (const { uidA, uidB } of exclusions) {
    blocked.add(pairKey(uidA, uidB));
    blocked.add(pairKey(uidB, uidA));
  }
  return blocked;
}

/** Deterministic PRNG so tests and re-draws are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i];
    const b = out[j];
    if (a !== undefined && b !== undefined) {
      out[i] = b;
      out[j] = a;
    }
  }
  return out;
}

/** Cheap diagnosis before the expensive search: who has no legal giver or receiver. */
export function analyzeFeasibility(
  members: string[],
  exclusions: Exclusion[],
): { ok: boolean; reason: DrawFailure | null; isolated: string[] } {
  if (members.length < MIN_MEMBERS) {
    return { ok: false, reason: 'too_few_members', isolated: [] };
  }
  const blocked = buildBlockedSet(exclusions);
  const noOut = members.filter(
    (u) => !members.some((v) => v !== u && !blocked.has(pairKey(u, v))),
  );
  const noIn = members.filter(
    (u) => !members.some((v) => v !== u && !blocked.has(pairKey(v, u))),
  );
  const isolated = [...new Set([...noOut, ...noIn])];
  if (noOut.length > 0) return { ok: false, reason: 'no_outgoing_edge', isolated };
  if (noIn.length > 0) return { ok: false, reason: 'no_incoming_edge', isolated };

  // Una sola pareja posible ya no es azar: el sorteo asignaría a esa persona de forma fija.
  // (Con dos miembros el otro es la única pareja y eso sí es un ciclo de dos legal.)
  if (members.length >= 2) {
    const required = requiredOptions(members.length);
    const thin = members.filter(
      (uid) => possibleRecipients(members, exclusions, uid).length < required,
    );
    if (thin.length > 0) return { ok: false, reason: 'too_few_options', isolated: thin };
  }
  return { ok: true, reason: null, isolated: [] };
}

function cycleToAssignments(cycle: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  cycle.forEach((giver, index) => {
    const recipient = cycle[(index + 1) % cycle.length];
    if (recipient) out[giver] = [recipient];
  });
  return out;
}

export function drawAssignments(
  members: string[],
  exclusions: Exclusion[],
  options: { attempts?: number; nodeBudget?: number; seed?: number } = {},
): DrawResult {
  const { attempts = 40, nodeBudget = 200_000, seed = Date.now() } = options;

  const feasibility = analyzeFeasibility(members, exclusions);
  if (!feasibility.ok) {
    return {
      ok: false,
      reason: feasibility.reason ?? 'unsatisfiable',
      blocked: feasibility.isolated,
    };
  }

  const blocked = buildBlockedSet(exclusions);
  const rng = mulberry32(seed);

  const outDegree = (u: string, left: string[]): number =>
    left.filter((v) => v !== u && !blocked.has(pairKey(u, v))).length;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const order = shuffle(members, rng);
    const first = order[0];
    if (!first) break;

    const path: string[] = [first];
    const used = new Set<string>(path);
    let nodes = 0;

    const search = (): string[] | null => {
      nodes += 1;
      if (nodes > nodeBudget) return null;

      const last = path[path.length - 1];
      if (last === undefined) return null;

      if (path.length === members.length) {
        return blocked.has(pairKey(last, first)) ? null : [...path];
      }

      const left = order.filter((u) => !used.has(u));
      const candidates = left
        .filter((u) => !blocked.has(pairKey(last, u)))
        .sort((a, b) => outDegree(a, left) - outDegree(b, left));

      for (const candidate of candidates) {
        path.push(candidate);
        used.add(candidate);
        const found = search();
        if (found) return found;
        path.pop();
        used.delete(candidate);
      }
      return null;
    };

    const cycle = search();
    if (cycle) return { ok: true, assignments: cycleToAssignments(cycle), attempts: attempt + 1 };
    if (nodes > nodeBudget) break;
  }

  return { ok: false, reason: 'unsatisfiable', blocked: [] };
}

export type TeamUnit = { id: string; memberUids: string[] };

export type TeamDiagnosis = {
  ok: boolean;
  missing: string[];
  duplicate: string[];
  empty: string[];
  tooFewTeams: boolean;
};

/**
 * Reparto válido de colectivos para el sorteo: cada miembro en exactamente un colectivo, ningún
 * colectivo vacío y al menos tres colectivos. Con dos, cada colectivo tendría una única pareja
 * posible y el sorteo dejaría de ser aleatorio (elegiría la pareja, no la sortearía).
 */
export function diagnoseTeams(teams: TeamUnit[], members: string[]): TeamDiagnosis {
  const counts = new Map<string, number>();
  for (const team of teams) {
    for (const uid of team.memberUids) counts.set(uid, (counts.get(uid) ?? 0) + 1);
  }
  const missing = members.filter((uid) => !counts.has(uid));
  const duplicate = [...counts.entries()].filter(([, count]) => count > 1).map(([uid]) => uid);
  const empty = teams.filter((team) => team.memberUids.length === 0).map((team) => team.id);
  const tooFewTeams = teams.length < 3;
  return {
    ok: missing.length === 0 && duplicate.length === 0 && empty.length === 0 && !tooFewTeams,
    missing,
    duplicate,
    empty,
    tooFewTeams,
  };
}

export type TeamDrawResult =
  | { ok: true; assignments: Record<string, string[]> }
  | { ok: false; reason: 'teams_invalid' | 'team_draw_impossible'; blocked: string[] };

/** Shuffles a copy with an injected RNG so a seeded draw stays reproducible. */
function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

/**
 * Amigo invisible por colectivos: el sorteo empareja colectivos (un ciclo entre ellos).
 *
 * - `giftMode: 'collective'` (un present para todo el colectivo): cada miembro del colectivo
 *   emisor recibe como destinatarios a todos los miembros del colectivo que le tocó, para que
 *   todo el equipo vea las listas del destino y entre todos elija un solo regalo.
 * - `giftMode: 'per_member'` (uno a uno entre colectivos): los colectivos se emparejan igual,
 *   pero dentro de la pareja cada persona regala a una persona concreta del otro colectivo.
 *   Si el emisor tiene más gente que el destino, varias personas regalan a la misma; si tiene
 *   menos, alguna persona del emisor cubre a más de una para que nadie del destino se quede sin
 *   regalo. Cada uno ve solo la lista de a quien regala.
 *
 * Las exclusiones entre personas se traducen a exclusiones entre sus colectivos; las de dentro
 * del mismo colectivo se ignoran.
 */
export function drawTeamAssignments(
  teams: TeamUnit[],
  members: string[],
  exclusions: Exclusion[],
  options: { attempts?: number; seed?: number; giftMode?: 'per_member' | 'collective' } = {},
): TeamDrawResult {
  if (!diagnoseTeams(teams, members).ok) {
    return { ok: false, reason: 'teams_invalid', blocked: [] };
  }
  const teamOf = new Map<string, string>();
  for (const team of teams) for (const uid of team.memberUids) teamOf.set(uid, team.id);
  const teamIds = teams.map((team) => team.id);
  const teamExclusions: Exclusion[] = [];
  const seen = new Set<string>();
  for (const { uidA, uidB } of exclusions) {
    const teamA = teamOf.get(uidA);
    const teamB = teamOf.get(uidB);
    if (!teamA || !teamB || teamA === teamB) continue;
    const key = pairKey(teamA, teamB);
    if (seen.has(key)) continue;
    seen.add(key);
    teamExclusions.push({ uidA: teamA, uidB: teamB });
  }
  const result = drawAssignments(teamIds, teamExclusions, options);
  if (!result.ok) {
    return {
      ok: false,
      reason: 'team_draw_impossible',
      blocked: result.blocked.length > 0 ? result.blocked : teamIds,
    };
  }
  const membersOf = new Map(teams.map((team) => [team.id, team.memberUids]));
  const giftMode = options.giftMode ?? 'collective';
  const rng = mulberry32(((options.seed ?? 1) ^ 0x9e3779b9) >>> 0);
  const assignments: Record<string, string[]> = {};
  for (const team of teams) {
    const targetId = result.assignments[team.id]?.[0];
    const recipients = targetId ? (membersOf.get(targetId) ?? []) : [];
    if (giftMode === 'collective' || recipients.length === 0) {
      for (const uid of team.memberUids) assignments[uid] = [...recipients];
      continue;
    }
    const givers = shuffled(team.memberUids, rng);
    const targets = shuffled(recipients, rng);
    for (const uid of givers) assignments[uid] = [];
    if (givers.length >= targets.length) {
      // Each giver gets exactly one target; the targets are covered at least once.
      givers.forEach((uid, index) => {
        assignments[uid] = [targets[index % targets.length] as string];
      });
    } else {
      // Fewer givers than targets: every target is covered, some givers cover two.
      targets.forEach((target, index) => {
        (assignments[givers[index % givers.length] as string] as string[]).push(target);
      });
    }
  }
  return { ok: true, assignments };
}

/** Re-validate a stored draw: no self-assignment, exclusions honoured, full coverage. */
export function validateAssignments(
  members: string[],
  assignments: Record<string, string[]>,
  exclusions: Exclusion[],
): { ok: boolean; problems: string[] } {
  const blocked = buildBlockedSet(exclusions);
  const problems: string[] = [];

  for (const giver of members) {
    const targets = assignments[giver];
    if (!targets || targets.length === 0) {
      problems.push(`missing_assignment:${giver}`);
      continue;
    }
    for (const recipient of targets) {
      if (recipient === giver) problems.push(`self_assignment:${giver}`);
      if (!members.includes(recipient)) problems.push(`unknown_recipient:${recipient}`);
      if (blocked.has(pairKey(giver, recipient))) problems.push(`excluded_pair:${giver}>${recipient}`);
    }
  }

  const receivers = new Set(Object.values(assignments).flat());
  for (const member of members) {
    if (!receivers.has(member)) problems.push(`nobody_gifts:${member}`);
  }

  return { ok: problems.length === 0, problems };
}
