import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../firebase';

/**
 * Mirror of the Google profile. Rules allow the owner to write only these fields, and
 * only on their own document. `groupIds` is maintained by the group membership code.
 */
export async function ensureUserDoc(user: User): Promise<void> {
  if (!db) return;
  const ref = doc(db, 'users', user.uid);
  const snapshot = await getDoc(ref);

  if (!snapshot.exists()) {
    await setDoc(ref, {
      displayName: user.displayName ?? '',
      email: user.email ?? '',
      photoURL: user.photoURL ?? '',
      groupIds: [],
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    return;
  }

  await setDoc(
    ref,
    {
      displayName: user.displayName ?? '',
      photoURL: user.photoURL ?? '',
      lastSeenAt: serverTimestamp(),
    },
    { merge: true },
  );
}
