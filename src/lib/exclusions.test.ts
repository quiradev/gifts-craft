import { describe, expect, it } from 'vitest';
import {
  canExcludePair,
  forcedMembers,
  isExcluded,
  normalizePair,
  possibleRecipients,
  requiredOptions,
} from './exclusions';

const members = ['ana', 'bruno', 'pepe', 'dani', 'eva'];
const pair = (uidA: string, uidB: string) => ({ uidA, uidB, proposedBy: 'ana' });

describe('exclusions rules', () => {
  it('stores pairs sorted so (A,B) and (B,A) are the same veto', () => {
    expect(normalizePair('pepe', 'ana')).toEqual({ uidA: 'ana', uidB: 'pepe' });
    expect(isExcluded([pair('ana', 'pepe')], 'pepe', 'ana')).toBe(true);
  });

  it('keeps at least two possible partners per person in a group of five', () => {
    const first = [pair('ana', 'bruno')];
    expect(canExcludePair(members, first, 'ana', 'pepe').allowed).toBe(true);

    const two = [...first, pair('ana', 'pepe')];
    const third = canExcludePair(members, two, 'ana', 'dani');
    expect(third.allowed).toBe(false);
    if (!third.allowed) {
      expect(third.reason).toBe('too_few_options');
      expect(third.blocked).toEqual(['ana']);
    }
  });

  it('names both people when the veto would strand them', () => {
    const four = ['ana', 'bruno', 'pepe', 'dani'];
    const gate = canExcludePair(four, [pair('ana', 'pepe'), pair('bruno', 'dani')], 'ana', 'bruno');
    expect(gate.allowed).toBe(false);
    if (!gate.allowed) {
      expect(gate.reason).toBe('too_few_options');
      expect(gate.blocked.sort()).toEqual(['ana', 'bruno']);
    }
  });

  it('allows no exclusions in a group of three (it would pick the giver)', () => {
    const three = ['ana', 'bruno', 'pepe'];
    const gate = canExcludePair(three, [], 'ana', 'bruno');
    expect(gate.allowed).toBe(false);
    if (!gate.allowed) expect(gate.reason).toBe('too_few_options');
  });

  it('allows no exclusions with two members, but the couple can still play', () => {
    const two = ['ana', 'bruno'];
    const gate = canExcludePair(two, [], 'ana', 'bruno');
    expect(gate.allowed).toBe(false);
    expect(requiredOptions(2)).toBe(1);
    expect(forcedMembers(two, [])).toEqual([]);
  });

  it('rejects self, strangers and duplicates', () => {
    expect(canExcludePair(members, [], 'ana', 'ana')).toMatchObject({ allowed: false, reason: 'self' });
    expect(canExcludePair(members, [], 'ana', 'zoe')).toMatchObject({ allowed: false, reason: 'not_member' });
    expect(canExcludePair(members, [pair('ana', 'bruno')], 'bruno', 'ana')).toMatchObject({
      allowed: false,
      reason: 'already',
    });
  });

  it('splits possible partners and flags a legacy config that strands somebody', () => {
    const exclusions = [pair('ana', 'bruno'), pair('ana', 'pepe'), pair('ana', 'dani')];
    expect(possibleRecipients(members, exclusions, 'ana')).toEqual(['eva']);
    expect(forcedMembers(members, exclusions)).toEqual(['ana']);
    expect(forcedMembers(members, [pair('ana', 'bruno')])).toEqual([]);
  });
});
