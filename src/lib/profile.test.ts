import { describe, expect, it } from 'vitest';
import {
  MAX_DISPLAY_NAME,
  initials,
  isUsablePhotoUrl,
  memberProfilePatch,
  normaliseDisplayName,
  profilePayload,
  sameProfile,
  validateProfile,
} from './profile';

describe('profile draft', () => {
  it('collapses whitespace instead of storing it', () => {
    expect(normaliseDisplayName('  Ana   María  ')).toBe('Ana María');
    expect(validateProfile({ displayName: ' Ana  María ', photoURL: '' }).value.displayName).toBe(
      'Ana María',
    );
  });

  it('refuses an empty name', () => {
    const result = validateProfile({ displayName: '   ', photoURL: '' });
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(['name_required']);
  });

  it('refuses a name past the limit, and says which', () => {
    const result = validateProfile({ displayName: 'a'.repeat(MAX_DISPLAY_NAME + 1), photoURL: '' });
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toEqual({ code: 'name_too_long', detail: { max: MAX_DISPLAY_NAME } });
  });

  it('accepts a name exactly at the limit', () => {
    expect(validateProfile({ displayName: 'a'.repeat(MAX_DISPLAY_NAME), photoURL: '' }).ok).toBe(true);
  });

  it('accepts an empty avatar and rejects what is not a link', () => {
    expect(isUsablePhotoUrl('')).toBe(true);
    expect(isUsablePhotoUrl('https://example.com/a.png')).toBe(true);
    expect(isUsablePhotoUrl('example.com/a.png')).toBe(false);
    expect(isUsablePhotoUrl('javascript:alert(1)')).toBe(false);
    expect(validateProfile({ displayName: 'Ana', photoURL: 'nope' }).issues.map((i) => i.code)).toEqual([
      'photo_invalid',
    ]);
  });
});

describe('initials', () => {
  it('takes the first and last word', () => {
    expect(initials('Ana María Ruiz')).toBe('AR');
    expect(initials('ana')).toBe('A');
    expect(initials('   ')).toBe('?');
  });
});

describe('payloads', () => {
  it('writes only the fields the rules allow on the profile document', () => {
    expect(Object.keys(profilePayload({ displayName: 'Ana', photoURL: '' })).sort()).toEqual([
      'displayName',
      'photoURL',
      'profileCustomised',
    ]);
  });

  it('keeps the group copy to name and photo', () => {
    expect(Object.keys(memberProfilePatch({ displayName: 'Ana', photoURL: 'https://x/y.png' })).sort()).toEqual([
      'displayName',
      'photoURL',
    ]);
  });

  it('sees through cosmetic differences when deciding whether something changed', () => {
    expect(sameProfile({ displayName: ' Ana ', photoURL: '' }, { displayName: 'Ana', photoURL: '' })).toBe(true);
    expect(sameProfile({ displayName: 'Ana', photoURL: '' }, { displayName: 'Ana', photoURL: 'https://a/b.png' })).toBe(
      false,
    );
  });
});
