/**
 * Local emulator mode (T93) and its throwaway accounts.
 *
 * With `VITE_USE_EMULATORS=1` the app talks to the Firebase Auth and Firestore emulators
 * running on the developer's machine, with the same `firestore.rules` and zero reads or
 * writes against the real project. The flag is a build-time value: the published bundle
 * never sets it, so it can never point at an emulator.
 */

export const DEMO_PROJECT_ID = 'demo-giftscraft';

export const EMULATOR_AUTH_PORT = 9099;
export const EMULATOR_FIRESTORE_PORT = 8080;

export type EmulatorEnv = {
  VITE_USE_EMULATORS?: string | undefined;
  /** `auto` when a reverse proxy serves the app and the emulators under one origin. */
  VITE_EMULATOR_ORIGIN?: string | undefined;
  VITE_EMULATOR_HOST?: string | undefined;
  VITE_EMULATOR_PROJECT_ID?: string | undefined;
};

export type EmulatorLocation = {
  hostname: string;
  host: string;
  origin: string;
  protocol: string;
};

export type EmulatorConfig = {
  enabled: boolean;
  projectId: string;
  /** URL passed to `connectAuthEmulator`; null when disabled. */
  authUrl: string | null;
  firestore: { host: string; port: number; ssl: boolean; sameOrigin: boolean } | null;
  sameOrigin: boolean;
};

function loopbackHost(host: string): string {
  return host === 'localhost' || host === '[::1]' || host === '::1' ? '127.0.0.1' : host;
}

export function resolveEmulatorConfig(
  env: EmulatorEnv,
  location?: EmulatorLocation,
): EmulatorConfig {
  const projectId = env.VITE_EMULATOR_PROJECT_ID?.trim() || DEMO_PROJECT_ID;
  if (env.VITE_USE_EMULATORS !== '1') {
    return { enabled: false, projectId, authUrl: null, firestore: null, sameOrigin: false };
  }

  // Same-origin proxy: https tunnel or reverse proxy in front of Vite + both emulators.
  if (env.VITE_EMULATOR_ORIGIN?.trim() === 'auto' && location) {
    const ssl = location.protocol === 'https:';
    return {
      enabled: true,
      projectId,
      authUrl: location.origin,
      firestore: { host: location.host, port: ssl ? 443 : Number(new URL(location.origin).port || 80), ssl, sameOrigin: true },
      sameOrigin: true,
    };
  }

  // Direct: desktop on localhost or a phone on the same Wi-Fi reaching the developer's machine.
  const host = loopbackHost(env.VITE_EMULATOR_HOST?.trim() || location?.hostname || '127.0.0.1');
  return {
    enabled: true,
    projectId,
    authUrl: `http://${host}:${EMULATOR_AUTH_PORT}`,
    firestore: { host, port: EMULATOR_FIRESTORE_PORT, ssl: false, sameOrigin: false },
    sameOrigin: false,
  };
}

export type LocalDemoAccount = {
  email: string;
  password: string;
  displayName: string;
};

const ACCOUNTS_KEY = 'giftscraft.emulatorAccounts.v1';

type ReadableStorage = { getItem(key: string): string | null };
type WritableStorage = ReadableStorage & { setItem(key: string, value: string): void };

function isAccount(value: unknown): value is LocalDemoAccount {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.email === 'string' &&
    typeof entry.password === 'string' &&
    typeof entry.displayName === 'string'
  );
}

/**
 * Throwaway accounts created on this device in emulator mode, so switching back to one
 * after signing out is one tap. They only ever exist in the local emulator and the list
 * never leaves this browser's localStorage.
 */
export function readDemoAccounts(storage: ReadableStorage | null): LocalDemoAccount[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isAccount) : [];
  } catch {
    return [];
  }
}

export function rememberDemoAccount(
  storage: WritableStorage | null,
  account: LocalDemoAccount,
): LocalDemoAccount[] {
  const accounts = readDemoAccounts(storage);
  const email = account.email.trim().toLowerCase();
  const next = [
    ...accounts.filter((saved) => saved.email.trim().toLowerCase() !== email),
    { ...account, email: account.email.trim(), displayName: account.displayName.trim() },
  ];
  try {
    storage?.setItem(ACCOUNTS_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the account still works, it just is not remembered.
  }
  return next;
}
