import { describe, expect, it } from 'vitest';
import {
  analyzeFeasibility,
  drawAssociations,
  validateAssociations,
  validateTeamMembership,
} from './associations';

/** A closed layer is a single chain: one cycle covering every member exactly once. */
function isSingleCycle(members: string[], assignments: Record<string, string[]>, layer = 0): boolean {
  const seen = new Set<string>();
  let current = members[0]!;
  for (let step = 0; step < members.length; step++) {
    if (seen.has(current)) return false;
    seen.add(current);
    const next = assignments[current]?.[layer];
    if (!next) return false;
    current = next;
  }
  return current === members[0] && seen.size === members.length;
}

const allEdges = (members: string[], assignments: Record<string, string[]>) =>
  members.flatMap((giver) => (assignments[giver] ?? []).map((recipient) => `${giver}>${recipient}`));

describe('association graph', () => {
  it('validates directed giver-to-recipient edges and incoming target count', () => {
    expect(validateAssociations(['a', 'b', 'c'], { a: ['b'], b: ['c'], c: ['a'] }, { targetsPerGiver: 1 }))
      .toEqual({ ok: true, problems: [] });
    expect(validateAssociations(['a', 'b'], { a: ['b'], b: [] }, { targetsPerGiver: 1 }).problems)
      .toContain('target_count:b');
    expect(validateAssociations(['a', 'b', 'c'], { a: ['b'], b: ['a'], c: ['b'] }, { targetsPerGiver: 1 }).problems)
      .toContain('target_count:c');
  });

  it('names the blocked person and the exclusion that blocks them', () => {
    const feasibility = analyzeFeasibility(['a', 'b', 'c'], {
      exclusions: [{ uidA: 'a', uidB: 'b' }, { uidA: 'a', uidB: 'c' }],
    });
    expect(feasibility.ok).toBe(false);
    expect(feasibility.isolated).toEqual(['a']);
    expect(feasibility.reasons).toEqual(expect.arrayContaining(['no_outgoing_edge']));
    expect(feasibility.culprits).toEqual(expect.arrayContaining([{ uidA: 'a', uidB: 'b' }]));
  });

  it('requires at least three members for a closed draw', () => {
    expect(drawAssociations(['a', 'b'], { targetsPerGiver: 1 })).toMatchObject({ ok: false, reason: 'too_few_members' });
  });

  it('draws a deterministic single closed cycle and respects exclusions', () => {
    const exclusions = [{ uidA: 'a', uidB: 'b' }];
    const one = drawAssociations(['a', 'b', 'c', 'd'], { targetsPerGiver: 1, seed: 7, exclusions });
    const two = drawAssociations(['a', 'b', 'c', 'd'], { targetsPerGiver: 1, seed: 7, exclusions });
    expect(one).toEqual(two);
    expect(one.ok).toBe(true);
    if (!one.ok) return;
    expect(one.mode).toBe('cycle');
    expect(one.warnings).toEqual([]);
    expect(isSingleCycle(['a', 'b', 'c', 'd'], one.assignments)).toBe(true);
    expect(validateAssociations(['a', 'b', 'c', 'd'], one.assignments, { targetsPerGiver: 1 }).ok).toBe(true);
    expect(one.assignments.a).not.toContain('b');
  });

  it('reports the node budget and attempts it used', () => {
    const result = drawAssociations(['a', 'b', 'c', 'd', 'e'], { targetsPerGiver: 1, seed: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.attempts).toBeGreaterThan(0);
    expect(Number.isSafeInteger(result.nodes)).toBe(true);
  });

  it('falls back to a matching with a multiple-cycles warning instead of faking a cycle', () => {
    // a and b may only trade with each other, same for c and d: no single chain exists.
    const exclusions = [
      { uidA: 'a', uidB: 'c' }, { uidA: 'a', uidB: 'd' },
      { uidA: 'b', uidB: 'c' }, { uidA: 'b', uidB: 'd' },
    ];
    const result = drawAssociations(['a', 'b', 'c', 'd'], { targetsPerGiver: 1, cycles: 'closed', seed: 5, exclusions });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('matching');
    expect(result.warnings).toContain('multiple_cycles');
    expect(result.assignments.a).toEqual(['b']);
    expect(validateAssociations(['a', 'b', 'c', 'd'], result.assignments, { targetsPerGiver: 1, exclusions }).ok).toBe(true);
  });

  it('diagnoses an impossible graph with the minimal set of culprit exclusions', () => {
    const exclusions = [{ uidA: 'a', uidB: 'b' }, { uidA: 'a', uidB: 'c' }];
    const result = drawAssociations(['a', 'b', 'c'], { targetsPerGiver: 1, seed: 2, exclusions });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('no_outgoing_edge');
    expect(result.isolated).toEqual(['a']);
    expect(result.blockedExclusions).toHaveLength(2);
    expect(result.blockedExclusions).toEqual(expect.arrayContaining(exclusions));
  });

  it('rejects a target count nobody can satisfy and allows k = n - 1', () => {
    expect(drawAssociations(['a', 'b', 'c'], { targetsPerGiver: 3 }))
      .toMatchObject({ ok: false, reason: 'invalid_target_count' });
    expect(drawAssociations(['a', 'b', 'c'], { targetsPerGiver: 1.5 }))
      .toMatchObject({ ok: false, reason: 'invalid_target_count' });
    // k = n - 1: everybody gifts everybody else, which is legal.
    const full = drawAssociations(['a', 'b', 'c'], { targetsPerGiver: 2, seed: 1 });
    expect(full.ok).toBe(true);
    if (!full.ok) return;
    expect(full.assignments).toEqual({ a: ['b', 'c'], b: ['c', 'a'], c: ['a', 'b'] });
  });

  it('keeps fixed edges for a mixed draw and fills the remaining targets', () => {
    const result = drawAssociations(['a', 'b', 'c', 'd'], {
      targetsPerGiver: 1,
      seed: 3,
      fixed: { a: ['b'], b: ['c'] },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assignments.a).toEqual(['b']);
    expect(result.assignments.b).toEqual(['c']);
    expect(isSingleCycle(['a', 'b', 'c', 'd'], result.assignments)).toBe(true);
  });

  it('rejects a fixed edge that would target the giver or an excluded pair', () => {
    expect(drawAssociations(['a', 'b', 'c'], { targetsPerGiver: 1, fixed: { a: ['a'] } }))
      .toMatchObject({ ok: false, reason: 'insufficient_candidates' });
    expect(drawAssociations(['a', 'b', 'c'], { targetsPerGiver: 1, fixed: { a: ['b'] }, exclusions: [{ uidA: 'a', uidB: 'b' }] }))
      .toMatchObject({ ok: false, reason: 'insufficient_candidates' });
  });

  it('draws k closed layers, each a single cycle, with no repeated edge', () => {
    const members = ['a', 'b', 'c', 'd', 'e'];
    const result = drawAssociations(members, { targetsPerGiver: 2, cycles: 'closed', seed: 11 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('cycle');
    expect(isSingleCycle(members, result.assignments, 0)).toBe(true);
    expect(isSingleCycle(members, result.assignments, 1)).toBe(true);
    const edges = allEdges(members, result.assignments);
    expect(new Set(edges).size).toBe(edges.length);
    expect(validateAssociations(members, result.assignments, { targetsPerGiver: 2 }).ok).toBe(true);
  });

  it('supports an open draw where chains may split', () => {
    const exclusions = [
      { uidA: 'a', uidB: 'c' }, { uidA: 'a', uidB: 'd' },
      { uidA: 'b', uidB: 'c' }, { uidA: 'b', uidB: 'd' },
    ];
    const result = drawAssociations(['a', 'b', 'c', 'd'], { targetsPerGiver: 1, cycles: 'open', seed: 2, exclusions });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('open');
    expect(validateAssociations(['a', 'b', 'c', 'd'], result.assignments, { targetsPerGiver: 1, exclusions }).ok).toBe(true);
  });

  it('avoids repeating a historical pair when asked', () => {
    const history = { a: ['b'], b: ['a'] };
    const result = drawAssociations(['a', 'b', 'c', 'd'], { targetsPerGiver: 1, cycles: 'open', seed: 4, history, avoidHistoricalRepeats: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assignments.a).not.toContain('b');
    expect(result.assignments.b).not.toContain('a');
  });

  it('reports insufficient candidates when history blocks every target', () => {
    const history = { a: ['b', 'c'], b: ['a', 'c'], c: ['a', 'b'] };
    const result = drawAssociations(['a', 'b', 'c'], { targetsPerGiver: 1, seed: 4, history, avoidHistoricalRepeats: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(['insufficient_candidates', 'no_outgoing_edge']).toContain(result.reason);
  });

  it('accepts an injected rng and stays deterministic', () => {
    const rng = () => 0.42;
    const first = drawAssociations(['a', 'b', 'c', 'd'], { targetsPerGiver: 1, rng });
    const second = drawAssociations(['a', 'b', 'c', 'd'], { targetsPerGiver: 1, rng });
    expect(first).toEqual(second);
    expect(first.ok).toBe(true);
  });

  it('never repeats a fixed edge across k layers', () => {
    const members = ['a', 'b', 'c', 'd', 'e'];
    const result = drawAssociations(members, { targetsPerGiver: 2, seed: 21, fixed: { a: ['b'], c: ['d'] } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assignments.a).toContain('b');
    const edges = allEdges(members, result.assignments);
    expect(new Set(edges).size).toBe(edges.length);
    expect(validateAssociations(members, result.assignments, { targetsPerGiver: 2 }).ok).toBe(true);
  });

  it('draws a 40-member exchange well inside the budget', () => {
    const members = Array.from({ length: 40 }, (_, index) => `u${index}`);
    const started = Date.now();
    const result = drawAssociations(members, { targetsPerGiver: 1, seed: 99 });
    expect(Date.now() - started).toBeLessThan(200);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(isSingleCycle(members, result.assignments)).toBe(true);
    expect(result.nodes).toBeLessThan(200_000);
  });

  it('agrees with an exhaustive search on small graphs', () => {
    // Deterministic pseudo-random exclusion sets over 5 members (5! = 120 permutations to check).
    const members = ['a', 'b', 'c', 'd', 'e'];
    let state = 12345;
    const next = () => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state / 4294967296;
    };
    const permutations = <T>(items: T[]): T[][] =>
      items.length === 0
        ? [[]]
        : items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));

    const isSingleCycleMapping = (mapping: Record<string, string>) => {
      const seen = new Set<string>();
      let current: string | undefined = members[0];
      while (current !== undefined && !seen.has(current)) {
        seen.add(current);
        current = mapping[current];
      }
      return seen.size === members.length && current === members[0];
    };

    for (let round = 0; round < 16; round += 1) {
      const exclusions: Array<{ uidA: string; uidB: string }> = [];
      for (let first = 0; first < members.length; first += 1) {
        for (let second = first + 1; second < members.length; second += 1) {
          if (next() < 0.35) exclusions.push({ uidA: members[first] as string, uidB: members[second] as string });
        }
      }
      const forbidden = new Set<string>();
      for (const exclusion of exclusions) {
        forbidden.add(`${exclusion.uidA}>${exclusion.uidB}`);
        forbidden.add(`${exclusion.uidB}>${exclusion.uidA}`);
      }
      // Exhaustive: enumerate every bijection without fixed points that avoids the exclusions,
      // then check whether any of them is a single chain.
      let chainExists = false;
      let matchingExists = false;
      for (const order of permutations(members)) {
        const mapping: Record<string, string> = {};
        let valid = true;
        for (let index = 0; index < members.length; index += 1) {
          const giver = members[index] as string;
          const recipient = order[index] as string;
          if (giver === recipient || forbidden.has(`${giver}>${recipient}`)) {
            valid = false;
            break;
          }
          mapping[giver] = recipient;
        }
        if (!valid) continue;
        matchingExists = true;
        if (isSingleCycleMapping(mapping)) chainExists = true;
      }

      const result = drawAssociations(members, { targetsPerGiver: 1, seed: 7, cycles: 'closed', exclusions });
      if (!matchingExists) {
        expect({ ok: result.ok, round, exclusions }).toMatchObject({ ok: false });
        continue;
      }
      expect({ ok: result.ok, round }).toMatchObject({ ok: true });
      if (!result.ok) continue;
      expect({ mode: result.mode, round, exclusions }).toMatchObject({ mode: chainExists ? 'cycle' : 'matching' });
      expect(validateAssociations(members, result.assignments, { targetsPerGiver: 1, exclusions }).ok).toBe(true);
      if (chainExists) expect(isSingleCycle(members, result.assignments)).toBe(true);
    }
  });

  it('allows the smallest open exchange of two members', () => {
    const result = drawAssociations(['a', 'b'], { targetsPerGiver: 1, cycles: 'open' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assignments).toEqual({ a: ['b'], b: ['a'] });
    // …but a closed chain of two is not a gift exchange.
    expect(drawAssociations(['a', 'b'], { targetsPerGiver: 1, cycles: 'closed' }))
      .toMatchObject({ ok: false, reason: 'too_few_members' });
  });

  it('validates a team against the members who actually exist', () => {
    expect(validateTeamMembership({ id: 't1', memberUids: ['a', 'b'] }, ['a', 'b', 'c']))
      .toEqual({ ok: true, problems: [] });
    expect(validateTeamMembership({ id: 't1', memberUids: ['a', 'zzz'] }, ['a', 'b']).problems)
      .toEqual(['team_unknown_member:zzz']);
    expect(validateTeamMembership({ id: 't1', memberUids: [] }, ['a']).problems).toEqual(['team_empty']);
    expect(validateTeamMembership({ id: 't1', memberUids: ['a', 'a'] }, ['a']).problems)
      .toContain('team_duplicate_member');
    expect(validateTeamMembership({ id: '', memberUids: ['a'] }, ['a']).problems).toContain('team_id');
  });

  it('treats an empty known-member list as a name error for every member', () => {
    expect(validateTeamMembership({ id: 't1', memberUids: ['a', 'b'] }, []))
      .toEqual({ ok: false, problems: ['team_unknown_member:a', 'team_unknown_member:b'] });
  });
});
