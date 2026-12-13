import { describe, expect, it } from 'vitest';
import { parseRoute } from './router';

describe('hash routing', () => {
  it('reads a shared invite link', () => {
    expect(parseRoute('#/join/abc123')).toEqual({ name: 'join', code: 'ABC123' });
    expect(parseRoute('/join/ABC234')).toEqual({ name: 'join', code: 'ABC234' });
  });

  it('treats an empty invite as no invitation at all', () => {
    expect(parseRoute('#/join/')).toEqual({ name: 'home' });
  });

  it('keeps group tabs and their default', () => {
    expect(parseRoute('#/g/g1/draw')).toEqual({ name: 'group', groupId: 'g1', tab: 'draw' });
    expect(parseRoute('#/g/g1/nonsense')).toEqual({ name: 'group', groupId: 'g1', tab: 'wishes' });
    expect(parseRoute('#/g/g1')).toEqual({ name: 'group', groupId: 'g1', tab: 'wishes' });
  });

  it('reads one member page as its own route', () => {
    expect(parseRoute('#/g/g1/m/u2')).toEqual({
      name: 'group',
      groupId: 'g1',
      tab: 'members',
      memberUid: 'u2',
    });
    // A bare `m` without a member is not a page; it falls through to the tab parser.
    expect(parseRoute('#/g/g1/m')).toEqual({ name: 'group', groupId: 'g1', tab: 'wishes' });
  });

  it('falls back to home', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
  });
});
