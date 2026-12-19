import type { TranslationKey } from '../i18n';

/**
 * Firebase auth error codes → translation keys.
 *
 * Two of these are configuration problems, not user problems, and they are the ones a
 * half-configured project hits first. They deserve a sentence, not a raw code.
 */
const AUTH_ERROR_KEYS: Record<string, TranslationKey> = {
  'auth/configuration-not-found': 'error.authNotEnabled',
  'auth/operation-not-allowed': 'error.authNotEnabled',
  'auth/unauthorized-domain': 'error.authDomain',
  'auth/unauthorized-continue-uri': 'error.authDomain',
  'auth/invalid-api-key': 'error.authInvalidKey',
  'auth/api-key-not-valid': 'error.authInvalidKey',
  'auth/network-request-failed': 'error.network',
  'auth/timeout': 'error.authTimeout',
  'auth/not-configured': 'error.authNotConfigured',
  'auth/popup-blocked': 'error.popupBlocked',
  'auth/invalid-email': 'error.emailInvalid',
  'auth/missing-password': 'error.emailCredentials',
  'auth/user-not-found': 'error.emailCredentials',
  'auth/wrong-password': 'error.emailCredentials',
  'auth/invalid-credential': 'error.emailCredentials',
  'auth/email-already-in-use': 'error.emailInUse',
  'auth/weak-password': 'error.passwordWeak',
};

export function authErrorKey(code: string | null | undefined): TranslationKey | null {
  if (!code) return null;
  return AUTH_ERROR_KEYS[code] ?? 'error.generic';
}

/** Codes that mean "the popup could not open", where a redirect is worth trying. */
export const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/operation-not-supported-in-this-environment',
  'auth/web-storage-unsupported',
]);
