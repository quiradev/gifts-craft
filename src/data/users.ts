import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { updateProfile } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, db } from '../firebase';
import { memberProfilePatch, profilePayload } from '../lib/profile';
import type { ProfileDraft } from '../lib/profile';
import type { Locale } from '../i18n';
import { AppError } from './groups';

/**
 * The person's own document.
 *
 * It starts as a mirror of the Google profile, but it stops being one the moment the person
 * edits it: from then on `profileCustomised` makes every sign-in write only `lastSeenAt`, and
 * the chosen name and photo survive. Groups never read this document — they hold a
 * denormalised copy in `groups/{gid}/members/{uid}` — so a change here has to be fanned out.
 */

export type UserProfile = {
  displayName: string;
  photoURL: string;
  email: string;
  groupIds: string[];
  profileCustomised: boolean;
  locale: Locale | null;
};

function requireDb() {
  if (!db) throw new AppError('unavailable');
  return db;
}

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
      profileCustomised: false,
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    return;
  }

  const existing = snapshot.data() as { profileCustomised?: boolean };
  await setDoc(
    ref,
    existing.profileCustomised === true
      ? { lastSeenAt: serverTimestamp() }
      : {
          displayName: user.displayName ?? '',
          photoURL: user.photoURL ?? '',
          lastSeenAt: serverTimestamp(),
        },
    { merge: true },
  );
}

/** Live view of the profile, so the header avatar follows a save (here or on another device). */
export function subscribeUserProfile(
  uid: string,
  onChange: (profile: UserProfile | null) => void,
  onError?: () => void,
): () => void {
  if (!db) return () => undefined;
  return onSnapshot(
    doc(db, 'users', uid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onChange(null);
        return;
      }
      const data = snapshot.data() as {
        displayName?: string;
        photoURL?: string;
        email?: string;
        groupIds?: string[];
        profileCustomised?: boolean;
        preferences?: { locale?: string };
      };
      onChange({
        displayName: data.displayName ?? '',
        photoURL: data.photoURL ?? '',
        email: data.email ?? '',
        groupIds: data.groupIds ?? [],
        profileCustomised: data.profileCustomised === true,
        locale: (data.preferences?.locale as Locale | undefined) ?? null,
      });
    },
    () => onError?.(),
  );
}

export type ProfileSaveResult = {
  /** Groups whose copy of the name was updated. */
  groupsUpdated: number;
  /** Groups that refused it, so the panel can say the rename is still pending there. */
  groupsFailed: string[];
};

export async function saveProfile(draft: ProfileDraft): Promise<ProfileSaveResult> {
  const firestore = requireDb();
  const current = auth?.currentUser;
  if (!current) throw new AppError('unavailable');

  // Firebase Auth first: Dashboard, CreateGroup and JoinInvite read the name from the
  // session, so it is already the new one when those screens run next.
  await updateProfile(current, {
    displayName: draft.displayName,
    photoURL: draft.photoURL || '',
  }).catch(() => undefined);

  await setDoc(
    doc(firestore, 'users', current.uid),
    { ...profilePayload(draft), lastSeenAt: serverTimestamp() },
    { merge: true },
  );

  // The copy inside each group. Written one by one, not as a batch, so a single denied
  // group cannot undo the rest — a batch is all or nothing.
  const profile = await getDoc(doc(firestore, 'users', current.uid));
  const groupIds = (profile.data()?.groupIds ?? []) as string[];

  const results = await Promise.allSettled(
    groupIds.map((groupId) =>
      setDoc(doc(firestore, 'groups', groupId, 'members', current.uid), memberProfilePatch(draft), {
        merge: true,
      }),
    ),
  );

  const groupsFailed = groupIds.filter((_, index) => results[index]?.status === 'rejected');
  return { groupsUpdated: groupIds.length - groupsFailed.length, groupsFailed };
}

/**
 * The interface language is a preference, not a secret: it lives on the device (so switching
 * is instant and works signed out) and in the profile (so a new device can adopt it).
 */
export async function saveLocalePreference(locale: Locale): Promise<void> {
  if (!db) return;
  const current = auth?.currentUser;
  if (!current) return;
  await setDoc(
    doc(db, 'users', current.uid),
    { preferences: { locale }, lastSeenAt: serverTimestamp() },
    { merge: true },
  ).catch(() => undefined);
}

export async function readLocalePreference(uid: string): Promise<string | null> {
  if (!db) return null;
  try {
    const snapshot = await getDoc(doc(db, 'users', uid));
    const preferences = snapshot.data()?.preferences as { locale?: string } | undefined;
    return preferences?.locale ?? null;
  } catch {
    return null;
  }
}
