import { describe, expect, it } from 'vitest';
import { inviteLink, isPlausibleInviteCode, legacyInviteCode, normalizeInviteCode } from './invite';

describe('invite links', () => {
  it('normalises what people paste', () => {
    expect(normalizeInviteCode(' abc123 ')).toBe('ABC123');
    expect(normalizeInviteCode('abc-123')).toBe('ABC123');
    expect(normalizeInviteCode('')).toBe('');
  });

  it('rejects strings that cannot be an invite code', () => {
    expect(legacyInviteCode('')).toBeNull();
    expect(legacyInviteCode('?invite=')).toBeNull();
    expect(legacyInviteCode('?foo=bar')).toBeNull();
  });

  it('rejects codes of an impossible length', () => {
    expect(legacyInviteCode('?invite=AB')).toBeNull();
    expect(legacyInviteCode('?invite=' + 'X'.repeat(20))).toBeNull();
  });

  it('builds a link that works under the project subpath', () => {
    expect(
      inviteLink('abc123', { origin: 'https://quiradev.github.io', pathname: '/gifts-craft/' }),
    ).toBe('https://quiradev.github.io/gifts-craft/#/join/ABC123');
  });

  it('keeps the hash form and still reads the legacy query form', () => {
    expect(isPlausibleInviteCode('abc123')).toBe(true);
    expect(legacyInviteCode('?invite=abc123')).toBe('ABC123');
    expect(legacyInviteCode('?code=ABC234&utm_source=x')).toBe('ABC234');
  });
});
