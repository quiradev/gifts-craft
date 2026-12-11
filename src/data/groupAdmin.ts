import {
  arrayRemove,
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { normalizeSettings } from '../lib/settings';
import type { GroupSettings } from '../lib/settings';
import { validateAssignments } from '../lib/draw';
import type { Exclusion, Group } from './groups';
import { AppError } from './groups';

/**
 * Owner/admin operations on a group.
 *
 * Presets are only a starting point: every field of `settings` stays editable after the
 * group exists, at any time, whatever mode it was created with. So there is exactly one
 * write path for rules (`updateGroupSettings`) and it does not care how the group started.
 */

function requireDb() {
  if (!db) throw new AppError('unavailable');
  return db;
}

export async function updateGroupSettings(groupId: string, settings: GroupSettings): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'groups', groupId), {
    settings: normalizeSettings(settings),
    updatedAt: serverTimestamp(),
  });
}

/** Renaming is independent from the rules: a group can change name without touching a preset. */
export async function updateGroupName(groupId: string, name: string): Promise<void> {
  const firestore = requireDb();
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new AppError('unavailable');
  await updateDoc(doc(firestore, 'groups', groupId), { name: trimmed.slice(0, 80), updatedAt: serverTimestamp() });
}

export async function setExclusions(groupId: string, exclusions: Exclusion[]): Promise<void> {
  const firestore = requireDb();
  const normalized = exclusions.map(({ uidA, uidB, proposedBy }) => {
    const [first, second] = [uidA, uidB].sort();
    return { uidA: first ?? uidA, uidB: second ?? uidB, proposedBy };
  });
  await updateDoc(doc(firestore, 'groups', groupId), {
    exclusions: normalized,
    updatedAt: serverTimestamp(),
  });
}

export function toggleExclusion(exclusions: Exclusion[], uidA: string, uidB: string, proposedBy: string): Exclusion[] {
  if (uidA === uidB) return exclusions;
  const [a, b] = [uidA, uidB].sort();
  const exists = exclusions.some((pair) => pair.uidA === a && pair.uidB === b);
  if (exists) return exclusions.filter((pair) => !(pair.uidA === a && pair.uidB === b));
  return [...exclusions, { uidA: a ?? uidA, uidB: b ?? uidB, proposedBy }];
}

export async function saveAssignments(
  groupId: string,
  assignments: Record<string, string[]>,
  memberUids: string[],
  exclusions: Exclusion[],
): Promise<void> {
  const firestore = requireDb();
  const check = validateAssignments(memberUids, assignments, exclusions);
  if (!check.ok) throw new AppError('collision');
  await updateDoc(doc(firestore, 'groups', groupId), {
    assignments,
    assignmentsDrawnAt: serverTimestamp(),
    assignmentsRevealedAt: null,
    updatedAt: serverTimestamp(),
  });
}

/** Only the owner moves roles, and only between admin and member. */
export async function setMemberRole(
  groupId: string,
  memberUid: string,
  role: 'admin' | 'member',
  ownerUid: string,
): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const groupRef = doc(firestore, 'groups', groupId);
    const snapshot = await tx.get(groupRef);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const group = snapshot.data() as { ownerUid: string; adminUids: string[] };
    if (group.ownerUid !== ownerUid) throw new AppError('unavailable');
    if (memberUid === group.ownerUid) throw new AppError('collision');

    const adminUids = group.adminUids ?? [];
    const next = role === 'admin'
      ? [...new Set([...adminUids, memberUid])]
      : adminUids.filter((uid) => uid !== memberUid);

    tx.update(groupRef, { adminUids: next, updatedAt: serverTimestamp() });
    tx.update(doc(firestore, 'groups', groupId, 'members', memberUid), { role });
  });
}

/**
 * Deletes a group and everything hanging off it.
 *
 * Subcollections are not removed with their parent, and the private wish state is only
 * deletable by an admin, so a "just delete the group document" button would leave orphan
 * documents nobody can read or clean up. This walks the tree bottom-up in batches, then
 * removes the group itself.
 *
 * What it cannot do: strip the group id from *other* members' `users/{uid}` documents,
 * because a profile document is writable only by its owner. That leaves a stale id in their
 * list, which is harmless — the app lists groups from `memberUids` on the group, never from
 * the profile.
 */
export async function deleteGroupCascade(groupId: string, requesterUid: string): Promise<void> {
  const firestore = requireDb();

  const groupSnap = await getDoc(doc(firestore, 'groups', groupId));
  if (!groupSnap.exists()) throw new AppError('unavailable');
  const group = groupSnap.data() as Group;
  if (group.ownerUid !== requesterUid) throw new AppError('unavailable');

  const [members, wishes] = await Promise.all([
    getDocs(collection(firestore, 'groups', groupId, 'members')),
    getDocs(collection(firestore, 'groups', groupId, 'wishes')),
  ]);

  const refs = [
    ...wishes.docs.flatMap((wish) => [
      doc(firestore, 'groups', groupId, 'wishes', wish.id, 'private', 'state'),
      wish.ref,
    ]),
    ...members.docs.map((member) => member.ref),
    doc(firestore, 'groups', groupId),
    ...(group.inviteCode ? [doc(firestore, 'invites', group.inviteCode)] : []),
  ];

  // Firestore caps a batch at 500 writes; 200 keeps the batches comfortably small.
  for (let index = 0; index < refs.length; index += 200) {
    const batch = writeBatch(firestore);
    for (const ref of refs.slice(index, index + 200)) batch.delete(ref);
    await batch.commit();
  }

  // Only the owner can tidy their own profile; other members keep a stale id (see above).
  await updateDoc(doc(firestore, 'users', requesterUid), { groupIds: arrayRemove(groupId) }).catch(
    () => undefined,
  );
}
