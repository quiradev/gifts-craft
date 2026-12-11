/**
 * Shape validation for the Firebase web config.
 *
 * Why it exists: a half-filled `.env` is worse than an empty one. Empty values make the
 * UI say "not configured"; placeholder values make the sign-in button look ready and then
 * fail with `auth/api-key-not-valid` at the worst moment. These checks turn that into an
 * explicit list of the variables the developer still has to paste.
 */

export type FirebaseEnv = {
  VITE_FIREBASE_API_KEY?: string | undefined;
  VITE_FIREBASE_AUTH_DOMAIN?: string | undefined;
  VITE_FIREBASE_PROJECT_ID?: string | undefined;
  VITE_FIREBASE_STORAGE_BUCKET?: string | undefined;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string | undefined;
  VITE_FIREBASE_APP_ID?: string | undefined;
  VITE_FIREBASE_APPCHECK_SITE_KEY?: string | undefined;
};

/**
 * `TU_API_KEY_AQUÍ`, `your-api-key`, `changeme`, `placeholder`, `<...>` — the styles the
 * Firebase console template and copy-pasted snippets actually ship.
 *
 * Deliberately no `XXXX` pattern: Firebase keys are base64-ish, so a case-insensitive
 * "four x" rule flags perfectly valid keys. The authoritative check for apiKey/appId is
 * their shape (isValidApiKey / isValidAppId), not this list.
 */
const PLACEHOLDER = /(TU_|AQU[IÍ]|YOUR_|CHANGEME|PLACEHOLDER|<[^>]+>)/i;

export function looksLikePlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  return PLACEHOLDER.test(value);
}

export function isValidApiKey(value: string | undefined): boolean {
  return typeof value === 'string' && /^AIza[0-9A-Za-z_-]{35}$/.test(value);
}

export function isValidAppId(value: string | undefined): boolean {
  return typeof value === 'string' && /^\d+:\d+:(web|android|ios):[0-9a-fA-F]+$/.test(value);
}

export type ConfigCheck = {
  ok: boolean;
  /** Environment variable names the developer still has to fill in. */
  missing: string[];
  /** Variables that are present but malformed (a real Firebase value has a known shape). */
  malformed: string[];
};

export function checkFirebaseConfig(env: FirebaseEnv): ConfigCheck {
  const missing: string[] = [];
  const malformed: string[] = [];

  const required: (keyof FirebaseEnv)[] = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID',
  ];

  for (const name of required) {
    if (looksLikePlaceholder(env[name])) missing.push(name);
  }

  if (!missing.includes('VITE_FIREBASE_API_KEY') && !isValidApiKey(env.VITE_FIREBASE_API_KEY)) {
    malformed.push('VITE_FIREBASE_API_KEY');
  }
  if (!missing.includes('VITE_FIREBASE_APP_ID') && !isValidAppId(env.VITE_FIREBASE_APP_ID)) {
    malformed.push('VITE_FIREBASE_APP_ID');
  }

  return { ok: missing.length === 0 && malformed.length === 0, missing, malformed };
}

/** App Check is optional: locally it stays off, and a placeholder key counts as off. */
export function appCheckKeyIsUsable(value: string | undefined): boolean {
  return typeof value === 'string' && !looksLikePlaceholder(value) && value.length >= 20;
}
