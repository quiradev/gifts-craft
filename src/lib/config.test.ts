import { describe, expect, it } from 'vitest';
import { appCheckKeyIsUsable, checkFirebaseConfig, isValidApiKey, isValidAppId } from './config';

const REAL_KEY = 'AIzaAb1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9StUv0WyZ';
const REAL_APP_ID = '1032536101047:1234567890:web:abcdef123456';

describe('firebase config validation', () => {
  it('accepts a complete, well-shaped config', () => {
    const check = checkFirebaseConfig({
      VITE_FIREBASE_API_KEY: REAL_KEY,
      VITE_FIREBASE_AUTH_DOMAIN: 'giftscraft-c7c9e.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'giftscraft-c7c9e',
      VITE_FIREBASE_APP_ID: REAL_APP_ID,
    });
    expect(check.ok).toBe(true);
    expect(check.missing).toEqual([]);
    expect(check.malformed).toEqual([]);
  });

  it('reports the placeholder values the console template ships', () => {
    const check = checkFirebaseConfig({
      VITE_FIREBASE_API_KEY: 'TU_API_KEY_AQUÍ',
      VITE_FIREBASE_AUTH_DOMAIN: 'giftscraft-c7c9e.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'giftscraft-c7c9e',
      VITE_FIREBASE_APP_ID: 'TU_APP_ID_AQUÍ',
    });
    expect(check.ok).toBe(false);
    expect(check.missing).toContain('VITE_FIREBASE_API_KEY');
    expect(check.missing).toContain('VITE_FIREBASE_APP_ID');
  });

  it('reports empty values as missing', () => {
    const check = checkFirebaseConfig({ VITE_FIREBASE_PROJECT_ID: 'giftscraft-c7c9e' });
    expect(check.missing).toEqual([
      'VITE_FIREBASE_API_KEY',
      'VITE_FIREBASE_AUTH_DOMAIN',
      'VITE_FIREBASE_APP_ID',
    ]);
  });

  it('catches a mistyped key that is not a placeholder', () => {
    const check = checkFirebaseConfig({
      VITE_FIREBASE_API_KEY: 'AIza-too-short',
      VITE_FIREBASE_AUTH_DOMAIN: 'x.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'x',
      VITE_FIREBASE_APP_ID: REAL_APP_ID,
    });
    expect(check.ok).toBe(false);
    expect(check.malformed).toContain('VITE_FIREBASE_API_KEY');
    expect(check.missing).toEqual([]);
  });

  it('treats a placeholder App Check key as disabled', () => {
    expect(appCheckKeyIsUsable('TU_SITE_KEY_RECAPTCHA_AQUÍ')).toBe(false);
    expect(appCheckKeyIsUsable('6Lc' + 'a'.repeat(38))).toBe(true);
    expect(appCheckKeyIsUsable(undefined)).toBe(false);
  });

  it('knows the real value shapes', () => {
    expect(isValidApiKey(REAL_KEY)).toBe(true);
    expect(isValidApiKey('TU_API_KEY_AQUÍ')).toBe(false);
    expect(isValidAppId(REAL_APP_ID)).toBe(true);
    expect(isValidAppId('TU_APP_ID_AQUÍ')).toBe(false);
  });
});
