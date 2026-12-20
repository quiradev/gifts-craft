import { describe, expect, it } from 'vitest';
import { analyzeFeasibility, drawAssignments, validateAssignments } from './draw';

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
