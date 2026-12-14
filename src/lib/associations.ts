/**
 * Gift-exchange graph: feasibility diagnostics, validation and a constrained draw.
 *
 * Implements docs/RULES-ENGINE.md §5 (sorteo con exclusiones) plus the k > 1 extension from §5.5
 * (`maxGifts > 1`). A closed draw is one single Hamiltonian chain per layer; it never presents
 * disjoint cycles as if they were a single chain. When no single chain exists the draw falls back
 * to a perfect matching and says so with `warnings: ['multiple_cycles']`. It never returns an
 * assignment that violates an exclusion.
 *
 * Costs are bounded: `attempts` restarts (default 40) and `nodeBudget` search nodes (default
 * 200,000), both overridable, so a hostile exclusion set cannot hang the UI.
 */
export type AssociationExclusion = { uidA: string; uidB: string };
export type Team = { id: string; name: string; memberUids: string[]; spendMode: 'even' | 'wallet' };
export type Association = { id: string; fromUnitId: string; toUnitId: string; mode: 'manual' | 'draw' | 'mixed'; active: boolean };
export type TeamValidation = { ok: boolean; problems: string[] };

/**
 * A team is a group of people that can share one wallet or split a gift evenly. Names are
 * cosmetic, but every member must be known and the uid list cannot contain a duplicate:
 * duplicates would silently double the wallet and make an even split divide the same person
 * twice.
 */
export function validateTeamMembership(
  team: Pick<Team, 'id' | 'memberUids'>,
  knownUids: Iterable<string>,
): TeamValidation {
  const known = new Set(knownUids);
  const problems: string[] = [];
  if (!team.id) problems.push('team_id');
  if (team.memberUids.length === 0) problems.push('team_empty');
  if (new Set(team.memberUids).size !== team.memberUids.length) problems.push('team_duplicate_member');
  for (const uid of team.memberUids) {
    if (!uid) problems.push('team_empty_member');
    else if (!known.has(uid)) problems.push(`team_unknown_member:${uid}`);
  }
  return { ok: problems.length === 0, problems };
}

/**
 * How a draw was satisfied:
 * - `cycle`: one single chain per layer (the shape the spec prefers).
 * - `matching`: exclusions make a single chain impossible, so several short chains remain.
 * - `open`: the caller explicitly asked for an open draw.
 */
export type DrawMode = 'cycle' | 'matching' | 'open';

export type DrawFailureReason =
  | 'too_few_members'
  | 'invalid_target_count'
  | 'insufficient_candidates'
  | 'no_outgoing_edge'
  | 'no_incoming_edge'
  | 'unsatisfiable_or_budget';

/** Cheap pre-check result: who is blocked and which exclusions are to blame (§5.2). */
export type Feasibility = {
  ok: boolean;
  isolated: string[];
  reasons: DrawFailureReason[];
  culprits: AssociationExclusion[];
};

export type DrawConstraints = {
  exclusions?: AssociationExclusion[];
  history?: Record<string, string[]>;
  avoidHistoricalRepeats?: boolean;
  targetsPerGiver?: number;
  usedEdges?: Array<[string, string]>;
  /** Mirrors the draw: `open` allows the smallest group of 2, `closed` needs 3. */
  cycles?: 'closed' | 'open';
};

export type AssociationOptions = {
  /** Directed targets each giver must hand a gift to: `1` classic, up to `members.length - 1`. */
  targetsPerGiver: number;
  /** `closed` (default) demands one chain per layer; `open` allows a matching. */
  cycles?: 'closed' | 'open';
  /** Forbidden directed pairs; the reverse direction is forbidden too. */
  exclusions?: AssociationExclusion[];
  /** Previous draw(s) keyed by giver: these pairs are avoided when `avoidHistoricalRepeats`. */
  history?: Record<string, string[]>;
  avoidHistoricalRepeats?: boolean;
  /** Injected randomness for deterministic tests. Takes precedence over `seed`. */
  rng?: () => number;
  /** Seed for the built-in mulberry32 generator. */
  seed?: number;
  /** Random restarts before giving up. Default 40. */
  attempts?: number;
  /** Search nodes allowed for the whole draw, shared across layers. Default 200,000. */
  nodeBudget?: number;
  /** Manual/mixed edges that must survive the draw, keyed by giver. */
  fixed?: Record<string, string[]>;
};

export type AssociationResult =
  | {
      ok: true;
      mode: DrawMode;
      assignments: Record<string, string[]>;
      /** `multiple_cycles` when the draw degraded from one chain to a matching. */
      warnings: string[];
      attempts: number;
      nodes: number;
    }
  | {
      ok: false;
      reason: DrawFailureReason;
      /** Members with no admissible target (or source) left. */
      isolated: string[];
      /** Same identifiers as `isolated`, kept for callers that render a plain blocked list. */
      blocked: string[];
      /**
       * Smallest set of exclusions whose removal restores a solution, verified by re-solving.
       * Empty when the cause is not a small exclusion set (history, fixed edges, budget) or when
       * the bounded search could not isolate one; `isolated` still names the stuck members.
       */
      blockedExclusions: AssociationExclusion[];
      attempts: number;
      nodes: number;
    };

const key = (from: string, to: string) => `${from}\u0000${to}`;
const samePair = (a: AssociationExclusion, b: AssociationExclusion) =>
  (a.uidA === b.uidA && a.uidB === b.uidB) || (a.uidA === b.uidB && a.uidB === b.uidA);

function buildBlocked(exclusions: AssociationExclusion[] = []): Set<string> {
  const blocked = new Set<string>();
  for (const exclusion of exclusions) {
    blocked.add(key(exclusion.uidA, exclusion.uidB));
    blocked.add(key(exclusion.uidB, exclusion.uidA));
  }
  return blocked;
}

/** mulberry32: small deterministic generator, safe for reproducible draws. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = items.slice();
  for (let index = out.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(rng() * (index + 1));
    const swap = out[index] as T;
    out[index] = out[swapWith] as T;
    out[swapWith] = swap;
  }
  return out;
}

/**
 * Cheap feasibility probe: does every member still have `targetsPerGiver` allowed outgoing and
 * incoming edges? Reports the offending identifiers plus the exclusions touching them, so the UI
 * can say "Marta cannot gift anyone: the exclusion with Luis blocks it" instead of "impossible".
 */
export function analyzeFeasibility(members: string[], constraints: DrawConstraints = {}): Feasibility {
  const targets = constraints.targetsPerGiver ?? 1;
  const exclusions = constraints.exclusions ?? [];
  const blocked = buildBlocked(exclusions);
  const used = new Set((constraints.usedEdges ?? []).map(([from, to]) => key(from, to)));
  const history = constraints.avoidHistoricalRepeats ? constraints.history ?? {} : {};
  const allows = (from: string, to: string) =>
    from !== to && !blocked.has(key(from, to)) && !used.has(key(from, to)) && !(history[from] ?? []).includes(to);

  const noOut = members.filter((uid) => members.filter((other) => allows(uid, other)).length < targets);
  const noIn = members.filter((uid) => members.filter((other) => allows(other, uid)).length < targets);
  const isolated = [...new Set([...noOut, ...noIn])];

  const reasons: DrawFailureReason[] = [];
  if (members.length < (constraints.cycles === 'open' ? 2 : 3)) reasons.push('too_few_members');
  if (noOut.length > 0) reasons.push('no_outgoing_edge');
  if (noIn.length > 0) reasons.push('no_incoming_edge');

  const culprits: AssociationExclusion[] = [];
  for (const uid of isolated) {
    for (const exclusion of exclusions) {
      const touches = exclusion.uidA === uid || exclusion.uidB === uid;
      if (touches && !culprits.some((known) => samePair(known, exclusion))) culprits.push(exclusion);
    }
  }
  return { ok: reasons.length === 0, isolated, reasons, culprits };
}

type SolveOutcome =
  | { ok: true; mode: DrawMode; assignments: Record<string, string[]>; warnings: string[]; attempts: number; nodes: number }
  | { ok: false; reason: DrawFailureReason; isolated: string[]; attempts: number; nodes: number };

/**
 * One layer as a single chain: every member appears exactly once and the last links back to the
 * first. Manual (fixed) edges seed the mandatory links, so `mixed` mode keeps the owner's choices
 * and completes the chain around them.
 *
 * Backtracking merges the fixed chains into one cycle. Warnsdorff ordering (the chain whose tail
 * has the fewest exits continues first) plus random restarts is what keeps 20–40 members fast.
 */
function singleCycleLayer(
  members: string[],
  allows: (from: string, to: string) => boolean,
  rng: () => number,
  attempts: number,
  nodeBudget: number,
  fixedEdges: Array<[string, string]>,
): { cycle: string[] | null; nodes: number; attempts: number } {
  const succ = new Map<string, string>();
  const pred = new Map<string, string>();
  for (const [from, to] of fixedEdges) {
    if (from === to || succ.has(from) || pred.has(to)) return { cycle: null, nodes: 0, attempts: 0 };
    succ.set(from, to);
    pred.set(to, from);
  }

  // Follow mandatory links into maximal chains (a chain starts where nothing points to it).
  const chains: string[][] = [];
  for (const member of members) {
    if (pred.has(member)) continue;
    const chain: string[] = [member];
    let current = member;
    for (;;) {
      const next = succ.get(current);
      if (next === undefined) break;
      if (chain.length >= members.length) return { cycle: null, nodes: 0, attempts: 0 };
      chain.push(next);
      current = next;
    }
    chains.push(chain);
  }

  if (chains.length === 0) {
    // Every member already has a fixed successor. Valid only if those links close one cycle over
    // everybody: a fixed sub-cycle can never be extended into a full chain.
    const cycle: string[] = [];
    let current: string | undefined = members[0];
    while (current !== undefined && cycle.length <= members.length) {
      cycle.push(current);
      current = succ.get(current);
    }
    const closed = cycle.length === members.length && current === members[0];
    return { cycle: closed ? cycle : null, nodes: 0, attempts: 0 };
  }
  const covered = new Set(chains.flat());
  if (covered.size !== members.length) {
    // A fixed sub-cycle sits next to free members: no single chain can include everybody.
    return { cycle: null, nodes: 0, attempts: 0 };
  }

  const exits = new Map<string, number>();
  for (const member of members) {
    exits.set(member, members.filter((other) => allows(member, other)).length);
  }
  const fewestExits = (chain: string[]) => exits.get(chain[chain.length - 1] as string) ?? 0;

  let nodes = 0;
  let attemptsUsed = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    attemptsUsed = attempt + 1;
    const start = Math.floor(rng() * chains.length);
    const order: string[][] = [chains[start] as string[]];
    const chosen = new Set<number>([start]);

    const search = (): boolean => {
      nodes += 1;
      if (nodes > nodeBudget) return false;
      if (order.length === chains.length) {
        const tail = order[order.length - 1] as string[];
        return allows(tail[tail.length - 1] as string, (order[0] as string[])[0] as string);
      }
      const tail = order[order.length - 1] as string[];
      const tailEnd = tail[tail.length - 1] as string;
      const candidates = chains
        .map((chain, index) => ({ chain, index }))
        .filter(({ chain, index }) => !chosen.has(index) && allows(tailEnd, chain[0] as string));
      const ordered = shuffle(candidates, rng).sort((a, b) => fewestExits(a.chain) - fewestExits(b.chain));
      for (const { chain, index } of ordered) {
        order.push(chain);
        chosen.add(index);
        if (search()) return true;
        chosen.delete(index);
        order.pop();
      }
      return false;
    };

    if (search()) return { cycle: order.flat(), nodes, attempts: attemptsUsed };
    if (nodes > nodeBudget) break;
  }
  return { cycle: null, nodes, attempts: attemptsUsed };
}

/**
 * One layer as a perfect matching (Kuhn's algorithm): each member gives once and receives once,
 * but chains may split. This is the documented fallback for exclusions that rule out a chain.
 */
function matchingLayer(
  members: string[],
  allows: (from: string, to: string) => boolean,
  fixedEdges: Array<[string, string]>,
): { edges: Array<[string, string]> | null; nodes: number } {
  const owner = new Map<string, string>();
  const takenGivers = new Set<string>();
  const takenRecipients = new Set<string>();
  const edges: Array<[string, string]> = [];
  for (const [from, to] of fixedEdges) {
    if (from === to || takenGivers.has(from) || takenRecipients.has(to)) return { edges: null, nodes: 0 };
    takenGivers.add(from);
    takenRecipients.add(to);
    owner.set(to, from);
    edges.push([from, to]);
  }

  const freeGivers = members.filter((member) => !takenGivers.has(member));
  const freeRecipients = members.filter((member) => !takenRecipients.has(member));
  let nodes = 0;

  const assign = (giver: string, visited: Set<string>): boolean => {
    nodes += 1;
    for (const recipient of freeRecipients) {
      if (visited.has(recipient) || !allows(giver, recipient)) continue;
      visited.add(recipient);
      const current = owner.get(recipient);
      if (current === undefined || assign(current, visited)) {
        owner.set(recipient, giver);
        return true;
      }
    }
    return false;
  };

  for (const giver of freeGivers) {
    if (!assign(giver, new Set())) return { edges: null, nodes };
  }
  for (const [recipient, giver] of owner) {
    if (!takenGivers.has(giver)) edges.push([giver, recipient]);
  }
  return edges.length === members.length ? { edges, nodes } : { edges: null, nodes };
}

function solve(members: string[], options: AssociationOptions): SolveOutcome {
  const size = members.length;
  const targets = options.targetsPerGiver;
  // k must be a positive integer below n: nobody can gift themselves.
  if (!Number.isSafeInteger(targets) || targets < 1 || targets >= size) {
    return { ok: false, reason: 'invalid_target_count', isolated: [], attempts: 0, nodes: 0 };
  }
  const openMode = options.cycles === 'open';
  if (size < (openMode ? 2 : 3)) {
    return { ok: false, reason: 'too_few_members', isolated: [], attempts: 0, nodes: 0 };
  }
  const memberSet = new Set(members);
  if (memberSet.size !== size) {
    const duplicates = members.filter((member, index) => members.indexOf(member) !== index);
    return { ok: false, reason: 'insufficient_candidates', isolated: duplicates, attempts: 0, nodes: 0 };
  }

  const exclusions = options.exclusions ?? [];
  const blocked = buildBlocked(exclusions);
  const history = options.avoidHistoricalRepeats ? options.history ?? {} : {};
  const rng = options.rng ?? seeded(options.seed ?? 0);
  const attempts = Math.max(1, options.attempts ?? 40);
  const nodeBudget = Math.max(1, options.nodeBudget ?? 200_000);
  const used = new Set<string>();
  const usedList: Array<[string, string]> = [];
  const allows = (from: string, to: string) =>
    from !== to &&
    memberSet.has(to) &&
    !blocked.has(key(from, to)) &&
    !used.has(key(from, to)) &&
    !(history[from] ?? []).includes(to);

  // Manual edges are legal against the base graph only: they belong to no previous layer.
  const legalFixed = (from: string, to: string) =>
    from !== to && memberSet.has(to) && !blocked.has(key(from, to)) && !(history[from] ?? []).includes(to);
  const fixedPool: Array<[string, string]> = [];
  for (const giver of members) {
    for (const recipient of options.fixed?.[giver] ?? []) {
      if (!legalFixed(giver, recipient)) {
        return { ok: false, reason: 'insufficient_candidates', isolated: [giver], attempts: 0, nodes: 0 };
      }
      fixedPool.push([giver, recipient]);
    }
  }
  if (fixedPool.length > size * targets) {
    return { ok: false, reason: 'insufficient_candidates', isolated: [], attempts: 0, nodes: 0 };
  }

  // Allocate manual edges to layers up front and reserve them, so an earlier layer cannot spend
  // an edge that a later layer must deliver (spec: no edge repeats across passes).
  const fixedLayers: Array<Array<[string, string]>> = [];
  const reserved = new Set<string>();
  {
    const layerEdges = Array.from({ length: targets }, () => [] as Array<[string, string]>);
    const layerGivers = Array.from({ length: targets }, () => new Set<string>());
    const layerRecipients = Array.from({ length: targets }, () => new Set<string>());
    for (const edge of fixedPool) {
      const [from, to] = edge;
      const slot = layerEdges.findIndex(
        (_, index) => !(layerGivers[index] as Set<string>).has(from) && !(layerRecipients[index] as Set<string>).has(to),
      );
      if (slot === -1) {
        // More manual edges than k layers can hold: one giver would gift the same person twice.
        return { ok: false, reason: 'insufficient_candidates', isolated: [from], attempts: 0, nodes: 0 };
      }
      (layerEdges[slot] as Array<[string, string]>).push(edge);
      (layerGivers[slot] as Set<string>).add(from);
      (layerRecipients[slot] as Set<string>).add(to);
      reserved.add(key(from, to));
    }
    fixedLayers.push(...layerEdges);
  }

  const assignments: Record<string, string[]> = {};
  for (const member of members) assignments[member] = [];
  let nodes = 0;
  let attemptsUsed = 0;
  let mode: DrawMode = openMode ? 'open' : 'cycle';
  const warnings: string[] = [];

  for (let layer = 0; layer < targets; layer += 1) {
    const layerFixed = fixedLayers[layer] as Array<[string, string]>;
    // This layer owns its manual edges; the ones still reserved belong to later layers.
    for (const [from, to] of layerFixed) reserved.delete(key(from, to));
    const allowsThisLayer = (from: string, to: string) => allows(from, to) && !reserved.has(key(from, to));
    const reservedEdges = (): Array<[string, string]> =>
      [...reserved].map((entry) => entry.split('\u0000') as [string, string]);

    const feasibility = analyzeFeasibility(members, {
      exclusions,
      history,
      avoidHistoricalRepeats: options.avoidHistoricalRepeats,
      targetsPerGiver: 1,
      usedEdges: [...usedList, ...reservedEdges()],
      cycles: options.cycles,
    });
    if (!feasibility.ok) {
      if (layer === 0) {
        return {
          ok: false,
          reason: feasibility.reasons[0] ?? 'insufficient_candidates',
          isolated: feasibility.isolated,
          attempts: attemptsUsed,
          nodes,
        };
      }
      warnings.push(`partial_layers:${layer}/${targets}`);
      break;
    }

    let layerEdges: Array<[string, string]> | null = null;
    if (mode === 'cycle') {
      const cycle = singleCycleLayer(members, allows, rng, attempts, nodeBudget - nodes, layerFixed);
      nodes += cycle.nodes;
      attemptsUsed += cycle.attempts;
      const order = cycle.cycle;
      if (order) {
        layerEdges = order.map((giver, index) => [giver, order[(index + 1) % size] as string] as [string, string]);
      }
    }
    if (!layerEdges) {
      const matching = matchingLayer(members, allowsThisLayer, layerFixed);
      nodes += matching.nodes;
      if (matching.edges) {
        layerEdges = matching.edges;
        if (mode === 'cycle') mode = 'matching';
        if (!warnings.includes('multiple_cycles')) warnings.push('multiple_cycles');
      }
    }
    if (!layerEdges) {
      if (layer === 0) {
        return { ok: false, reason: 'unsatisfiable_or_budget', isolated: [], attempts: attemptsUsed, nodes };
      }
      warnings.push(`partial_layers:${layer}/${targets}`);
      break;
    }

    for (const [from, to] of layerEdges) {
      (assignments[from] as string[]).push(to);
      usedList.push([from, to]);
      used.add(key(from, to));
    }
  }

  return { ok: true, mode, assignments, warnings, attempts: attemptsUsed, nodes };
}

/**
 * Bounded re-solve for the smallest exclusion subset whose removal makes the draw possible
 * (§5.4). Singles first, then pairs, capped so a 40-member group still answers fast. Returns []
 * when the cause is not a small exclusion set instead of blaming the wrong people.
 */
function findBlockedExclusions(members: string[], options: AssociationOptions): AssociationExclusion[] {
  const exclusions = options.exclusions ?? [];
  if (exclusions.length === 0) return [];
  const diagnosis: AssociationOptions = {
    ...options,
    rng: seeded(options.seed ?? 0),
    seed: undefined,
    attempts: 8,
    nodeBudget: 20_000,
  };
  const solvable = (removed: AssociationExclusion[]) => {
    const kept = exclusions.filter((exclusion) => !removed.some((candidate) => samePair(candidate, exclusion)));
    return solve(members, { ...diagnosis, exclusions: kept }).ok;
  };

  for (const exclusion of exclusions) {
    if (solvable([exclusion])) return [exclusion];
  }
  let examined = 0;
  for (let first = 0; first < exclusions.length; first += 1) {
    for (let second = first + 1; second < exclusions.length; second += 1) {
      examined += 1;
      if (examined > 400) return [];
      const pair = [exclusions[first] as AssociationExclusion, exclusions[second] as AssociationExclusion];
      if (solvable(pair)) return pair;
    }
  }
  return [];
}

/**
 * Draw the gift exchange. Deterministic for a given `seed` (or injected `rng`). The result always
 * honours `exclusions`, `history` and `fixed`, and every giver keeps exactly `targetsPerGiver`
 * targets unless a `partial_layers` warning reports that a later layer was infeasible.
 */
export function drawAssociations(members: string[], options: AssociationOptions): AssociationResult {
  const solved = solve(members, options);
  if (solved.ok) return solved;
  const feasibility = analyzeFeasibility(members, {
    exclusions: options.exclusions,
    history: options.history,
    avoidHistoricalRepeats: options.avoidHistoricalRepeats,
    targetsPerGiver: options.targetsPerGiver,
    cycles: options.cycles,
  });
  const isolated = solved.isolated.length > 0 ? solved.isolated : feasibility.isolated;
  return {
    ok: false,
    reason: solved.reason,
    isolated,
    blocked: isolated,
    blockedExclusions: findBlockedExclusions(members, options),
    attempts: solved.attempts,
    nodes: solved.nodes,
  };
}

/**
 * Validate a finished assignment set: directed edges only, no self-gift, no excluded pair, no
 * duplicate target, and every member with exactly `targetsPerGiver` incoming and outgoing edges.
 * With `cycles: 'closed'` and one target the edges must also form one single chain.
 */
export function validateAssociations(
  members: string[],
  assignments: Record<string, string[]>,
  options: { targetsPerGiver: number; exclusions?: AssociationExclusion[]; cycles?: 'closed' | 'open' },
): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const memberSet = new Set(members);
  const blocked = buildBlocked(options.exclusions ?? []);
  const incoming = new Map<string, number>(members.map((member) => [member, 0]));

  for (const giver of members) {
    const targets = assignments[giver] ?? [];
    if (targets.length !== options.targetsPerGiver) problems.push(`target_count:${giver}`);
    if (new Set(targets).size !== targets.length) problems.push(`duplicate_target:${giver}`);
    for (const recipient of targets) {
      if (recipient === giver) problems.push(`self_assignment:${giver}`);
      if (!memberSet.has(recipient)) problems.push(`unknown_recipient:${recipient}`);
      if (blocked.has(key(giver, recipient))) problems.push(`excluded_pair:${giver}>${recipient}`);
      if (incoming.has(recipient)) incoming.set(recipient, (incoming.get(recipient) ?? 0) + 1);
    }
  }
  for (const [member, count] of incoming) {
    if (count !== options.targetsPerGiver) problems.push(`target_count:${member}`);
  }

  if (options.cycles === 'closed' && options.targetsPerGiver === 1 && members.length > 1) {
    const seen = new Set<string>();
    let current: string | undefined = members[0];
    while (current !== undefined && !seen.has(current)) {
      seen.add(current);
      current = (assignments[current] ?? [])[0];
    }
    if (seen.size !== members.length || current !== members[0]) problems.push('not_single_cycle');
  }
  return { ok: problems.length === 0, problems };
}
