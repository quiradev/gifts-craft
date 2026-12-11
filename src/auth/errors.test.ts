import { describe, expect, it } from 'vitest';
import { POPUP_FALLBACK_CODES, authErrorKey } from './errors';

describe('auth error mapping', () => {
  it('explains configuration problems instead of leaking a code', () => {
    expect(authErrorKey('auth/configuration-not-found')).toBe('error.authNotEnabled');
    expect(authErrorKey('auth/operation-not-allowed')).toBe('error.authNotEnabled');
    expect(authErrorKey('auth/unauthorized-domain')).toBe('error.authDomain');
    expect(authErrorKey('auth/invalid-api-key')).toBe('error.authInvalidKey');
  });

  it('falls back to a generic message for anything unknown', () => {
    expect(authErrorKey('auth/some-future-code')).toBe('error.generic');
    expect(authErrorKey(null)).toBeNull();
  });

  it('treats popup failures as redirect-worthy', () => {
    expect(POPUP_FALLBACK_CODES.has('auth/popup-blocked')).toBe(true);
    expect(POPUP_FALLBACK_CODES.has('auth/configuration-not-found')).toBe(false);
  });
});
