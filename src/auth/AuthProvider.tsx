import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../firebase';
import { ensureUserDoc } from '../data/users';

type AuthValue = {
  user: User | null;
  loading: boolean;
  error: string | null;
  configured: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/operation-not-supported-in-this-environment',
]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    // Session survives reloads: onAuthStateChanged is the single source of truth.
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        setLoading(false);
        if (nextUser) {
          // Fire-and-forget: the profile document is a mirror, not a gate.
          void ensureUserDoc(nextUser).catch(() => undefined);
        }
      },
      (err) => {
        setError((err as { code?: string }).code ?? 'auth/unknown');
        setLoading(false);
      },
    );
    return unsubscribe;
  }, []);

  const signIn = useCallback(async () => {
    if (!auth) {
      setError('auth/not-configured');
      return;
    }
    setError(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'auth/unknown';
      if (POPUP_FALLBACK_CODES.has(code)) {
        // Popups die on iOS/Safari and on some embedded webviews.
        await signInWithRedirect(auth, provider);
        return;
      }
      setError(code);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!auth) return;
    await fbSignOut(auth);
    setUser(null);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user, loading, error, configured: isFirebaseConfigured, signIn, signOut }),
    [user, loading, error, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
