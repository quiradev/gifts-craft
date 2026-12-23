import { describe, expect, it } from 'vitest';
import {
  analyzeFeasibility,
  diagnoseTeams,
  drawAssignments,
  drawTeamAssignments,
  validateAssignments,
} from './draw';

describe('draw engine', () => {
  it('rejects a group of one', () => {
    const result = drawAssignments(['a'], [], { seed: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('too_few_members');
  });

  it('lets two people play: they gift each other', () => {
    const result = drawAssignments(['a', 'b'], [], { seed: 1 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.assignments.a).toEqual(['b']);
      expect(result.assignments.b).toEqual(['a']);
    }
  });

  it('gives everybody exactly one recipient and never themselves', () => {
    const members = ['a', 'b', 'c', 'd', 'e'];
    const result = drawAssignments(members, [], { seed: 7 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(Object.keys(result.assignments)).toHaveLength(members.length);
    for (const [giver, targets] of Object.entries(result.assignments)) {
      expect(targets).toHaveLength(1);
      expect(targets).not.toContain(giver);
    }
    expect(validateAssignments(members, result.assignments, []).ok).toBe(true);
  });

  it('respects an exclusion pair in both directions', () => {
    const members = ['a', 'b', 'c', 'd'];
    const exclusions = [{ uidA: 'a', uidB: 'b' }];
    const result = drawAssignments(members, exclusions, { seed: 3 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.assignments['a']).not.toContain('b');
    expect(result.assignments['b']).not.toContain('a');
    expect(validateAssignments(members, result.assignments, exclusions).ok).toBe(true);
  });

  it('names the blocked member when the graph cannot close', () => {
    const members = ['a', 'b', 'c'];
    const exclusions = [
      { uidA: 'a', uidB: 'b' },
      { uidA: 'a', uidB: 'c' },
    ];
    const diagnosis = analyzeFeasibility(members, exclusions);
    expect(diagnosis.ok).toBe(false);
    expect(diagnosis.isolated).toContain('a');

    const result = drawAssignments(members, exclusions, { seed: 1 });
    expect(result.ok).toBe(false);
  });

  it('is deterministic for a fixed seed', () => {
    const members = ['a', 'b', 'c', 'd', 'e', 'f'];
    const first = drawAssignments(members, [], { seed: 42 });
    const second = drawAssignments(members, [], { seed: 42 });
    expect(first).toEqual(second);
  });

  it('refuses a draw where somebody has only one possible partner', () => {
    const members = ['a', 'b', 'c', 'd'];
    const exclusions = [
      { uidA: 'a', uidB: 'b' },
      { uidA: 'a', uidB: 'c' },
    ];
    const diagnosis = analyzeFeasibility(members, exclusions);
    expect(diagnosis.ok).toBe(false);
    expect(diagnosis.reason).toBe('too_few_options');
    expect(diagnosis.isolated).toEqual(['a']);
    expect(drawAssignments(members, exclusions, { seed: 1 }).ok).toBe(false);
  });

  it('flags a tampered assignment', () => {
    const members = ['a', 'b', 'c'];
    const check = validateAssignments(members, { a: ['a'], b: ['a'], c: ['b'] }, []);
    expect(check.ok).toBe(false);
    expect(check.problems).toContain('self_assignment:a');
  });
});

describe('team Secret Santa', () => {
  const teams = [
    { id: 't1', memberUids: ['ana', 'bruno'] },
    { id: 't2', memberUids: ['pepe', 'dani'] },
    { id: 't3', memberUids: ['eva'] },
  ];
  const members = ['ana', 'bruno', 'pepe', 'dani', 'eva'];

  it('diagnoses missing, duplicated and too-few collectives', () => {
    expect(diagnoseTeams(teams, members).ok).toBe(true);

    const missing = diagnoseTeams(teams.slice(0, 2), members);
    expect(missing.ok).toBe(false);
    expect(missing.missing).toContain('eva');
    expect(missing.tooFewTeams).toBe(true);

    const duplicate = diagnoseTeams(
      [...teams, { id: 't4', memberUids: ['ana'] }],
      members,
    );
    expect(duplicate.ok).toBe(false);
    expect(duplicate.duplicate).toEqual(['ana']);
  });

  it('pairs collectives and gives every member of a collective the whole target collective', () => {
    const result = drawTeamAssignments(teams, members, [], { seed: 7 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assignments.ana).toEqual(result.assignments.bruno);
    expect(result.assignments.pepe).toEqual(result.assignments.dani);
    // Every giver receives a whole collective, never their own.
    const byTeam = new Map(teams.map((team) => [team.id, team.memberUids]));
    for (const team of teams) {
      const targets = result.assignments[team.memberUids[0] ?? ''] ?? [];
      const targetTeam = teams.find((candidate) => candidate.id !== team.id
        && JSON.stringify(candidate.memberUids) === JSON.stringify(targets));
      expect(targetTeam).toBeDefined();
      expect(byTeam.get(targetTeam?.id ?? '')).toEqual(targets);
    }
    expect(validateAssignments(members, result.assignments, []).ok).toBe(true);
  });

  it('one-to-one within each collective pair: each giver targets a concrete person of the other collective', () => {
    const fourTeams = [...teams, { id: 't4', memberUids: ['luis'] }];
    const fourMembers = [...members, 'luis'];
    const result = drawTeamAssignments(fourTeams, fourMembers, [], {
      seed: 11,
      giftMode: 'per_member',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const teamOf = (uid: string) => fourTeams.find((team) => team.memberUids.includes(uid))?.id;
    for (const team of fourTeams) {
      const targetTeams = new Set<string>();
      for (const giver of team.memberUids) {
        const targets = result.assignments[giver] ?? [];
        expect(targets.length).toBeGreaterThan(0);
        for (const target of targets) {
          expect(teamOf(target)).not.toBe(team.id);
          expect(teamOf(target)).not.toBeUndefined();
          targetTeams.add(teamOf(target) as string);
        }
      }
      expect(targetTeams.size).toBe(1);
    }
    expect(validateAssignments(fourMembers, result.assignments, []).ok).toBe(true);
  });

  it('compensates uneven collectives so every member receives a gift and everyone gives', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const result = drawTeamAssignments(teams, members, [], { seed, giftMode: 'per_member' });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      for (const giver of members) {
        expect((result.assignments[giver] ?? []).length).toBeGreaterThan(0);
      }
      const receiving = new Set(Object.values(result.assignments).flat());
      for (const uid of members) expect(receiving.has(uid)).toBe(true);
      for (const [giver, targets] of Object.entries(result.assignments)) {
        expect(targets).not.toContain(giver);
      }
      expect(validateAssignments(members, result.assignments, []).ok).toBe(true);
    }
  });

  it('translates an exclusion between people into an exclusion between their collectives', () => {
    // 4 collectives so an excluded pair still leaves two options per collective. ana (t1)
    // cannot be paired with eva (t3): t1 and t3 must not give to each other.
    const four = [...teams, { id: 't4', memberUids: ['luis'] }];
    const all = [...members, 'luis'];
    const exclusions = [{ uidA: 'ana', uidB: 'eva' }];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const result = drawTeamAssignments(four, all, exclusions, { seed });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.assignments.ana).not.toContain('eva');
      expect(result.assignments.eva).not.toContain('ana');
    }
  });

  it('refuses the draw with fewer than three collectives', () => {
    const two = teams.slice(0, 2);
    expect(diagnoseTeams(two, ['ana', 'bruno', 'pepe', 'dani'])).toMatchObject({ ok: false, tooFewTeams: true });
    expect(drawTeamAssignments(two, ['ana', 'bruno', 'pepe', 'dani'], [], { seed: 1 })).toMatchObject({
      ok: false,
      reason: 'teams_invalid',
    });
  });
});
