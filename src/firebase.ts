import { initializeApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, initializeFirestore } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { checkFirebaseConfig, looksLikePlaceholder } from './lib/config';
import { resolveEmulatorConfig } from './lib/emulator';

/**
 * Firebase web identifiers are public by design: they ship in every client bundle.
 * Security lives in Firestore rules, App Check and the authorized-domains list.
 * Nothing secret belongs in this file or in any other file under src/.
 */
const env = import.meta.env;

/**
 * Modo local con emuladores (T93): con `VITE_USE_EMULATORS=1` la app habla con los
 * emuladores de Auth y Firestore de la máquina del desarrollador, con las mismas reglas
 * y sin una sola lectura o escritura contra el proyecto real. Es una bandera de build:
 * el bundle publicado no la lleva, así que nunca puede acabar apuntando a un emulador.
 */
const emulator = resolveEmulatorConfig(
  {
    VITE_USE_EMULATORS: env.VITE_USE_EMULATORS as string | undefined,
    VITE_EMULATOR_ORIGIN: env.VITE_EMULATOR_ORIGIN as string | undefined,
    VITE_EMULATOR_HOST: env.VITE_EMULATOR_HOST as string | undefined,
    VITE_EMULATOR_PROJECT_ID: env.VITE_EMULATOR_PROJECT_ID as string | undefined,
  },
  typeof window !== 'undefined' ? window.location : undefined,
);

export const isEmulatorMode = emulator.enabled;

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

/**
 * Shape-checked, not just "non-empty": a `.env` still holding the console templates
 * (`TU_API_KEY_AQUÍ`) must not enable a sign-in button that can only fail.
 */
export const configCheck = emulator.enabled
  ? { ok: true, missing: [], malformed: [] }
  : checkFirebaseConfig({
      VITE_FIREBASE_API_KEY: firebaseConfig.apiKey,
      VITE_FIREBASE_AUTH_DOMAIN: firebaseConfig.authDomain,
      VITE_FIREBASE_PROJECT_ID: firebaseConfig.projectId,
      VITE_FIREBASE_STORAGE_BUCKET: firebaseConfig.storageBucket,
      VITE_FIREBASE_MESSAGING_SENDER_ID: firebaseConfig.messagingSenderId,
      VITE_FIREBASE_APP_ID: firebaseConfig.appId,
    });

export const isFirebaseConfigured = configCheck.ok;

/** Variable names the developer still has to paste, shown on the login screen. */
export const missingConfigVars = [...configCheck.missing, ...configCheck.malformed];

export const firebaseApp: FirebaseApp | null = isFirebaseConfigured
  ? initializeApp(
      emulator.enabled
        ? {
            // The emulators accept any project id; `demo-*` needs no credentials at all.
            apiKey: 'demo-api-key',
            authDomain: `${emulator.projectId}.firebaseapp.com`,
            projectId: emulator.projectId,
            storageBucket: `${emulator.projectId}.appspot.com`,
            messagingSenderId: '0',
            appId: '1:0:web:demo',
          }
        : {
            apiKey: firebaseConfig.apiKey as string,
            authDomain: firebaseConfig.authDomain as string,
            projectId: firebaseConfig.projectId as string,
            storageBucket: firebaseConfig.storageBucket as string,
            messagingSenderId: firebaseConfig.messagingSenderId as string,
            appId: firebaseConfig.appId as string,
          },
    )
  : null;

export const auth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null;

function createDb(): Firestore | null {
  if (!firebaseApp) return null;
  const target = emulator.firestore;
  if (emulator.enabled && target) {
    if (target.sameOrigin) {
      // Un proxy inverso sirve la app y los dos emuladores bajo el mismo origen (https).
      return initializeFirestore(firebaseApp, {
        host: target.host,
        ssl: target.ssl,
        experimentalAutoDetectLongPolling: true,
      });
    }
    const local = getFirestore(firebaseApp);
    connectFirestoreEmulator(local, target.host, target.port);
    return local;
  }
  return getFirestore(firebaseApp);
}

export const db: Firestore | null = createDb();

if (auth && emulator.enabled && emulator.authUrl) {
  connectAuthEmulator(auth, emulator.authUrl, { disableWarnings: true });
}

/**
 * App Check is opt-in through env so local development works without a site key.
 * In production the key is injected by the CI build from repository secrets.
 */
export async function initAppCheck(): Promise<boolean> {
  const siteKey = env.VITE_FIREBASE_APPCHECK_SITE_KEY as string | undefined;
  if (!firebaseApp) return false;
  // The emulators do not enforce App Check and have no reCAPTCHA key.
  if (emulator.enabled) return false;

  if (!siteKey || looksLikePlaceholder(siteKey)) {
    // Loud on purpose: if the project enforces App Check, a build without a site key gets
    // every Firestore request rejected, and the failure surfaces as a generic
    // permission-denied far from its cause. The CI secret is VITE_FIREBASE_APPCHECK_SITE_KEY.
    const message = siteKey
      ? '[app-check] skipped: VITE_FIREBASE_APPCHECK_SITE_KEY is still a placeholder.'
      : '[app-check] MISSING VITE_FIREBASE_APPCHECK_SITE_KEY: requests will be rejected wherever App Check is enforced.';
    if (import.meta.env.PROD && !siteKey) console.error(message);
    else console.info(message);
    return false;
  }

  const debugToken = env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN as string | undefined;
  if (import.meta.env.DEV && debugToken && !looksLikePlaceholder(debugToken)) {
    (self as unknown as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  }

  // The provider must match what the app is registered with in App Check
  // (Security → App Check → Apps). A reCAPTCHA Enterprise key paired with a V3Provider — or
  // the reverse — makes every token fail verification. Enterprise keys are score-based, so
  // the user never sees a challenge.
  const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');
  initializeAppCheck(firebaseApp, {
    provider: new ReCaptchaEnterpriseProvider(siteKey as string),
    isTokenAutoRefreshEnabled: true,
  });
  return true;
}
