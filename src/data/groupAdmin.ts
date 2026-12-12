import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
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

/**
 * Renaming is independent from the rules: a group can change name without touching a preset.
 *
 * The invite document carries a *copy* of the name, because the invitation card behind a
 * shared link has to name the group to a signed-in stranger, who cannot read the group itself.
 * So the rename is one batch: the group and its invite, or the card would keep announcing the
 * old name for ever.
 */
export async function updateGroupName(groupId: string, name: string, inviteCode: string): Promise<void> {
  const firestore = requireDb();
  const trimmed = name.trim().slice(0, 80);
  if (trimmed.length === 0) throw new AppError('unavailable');
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'groups', groupId), { name: trimmed, updatedAt: serverTimestamp() });
  if (inviteCode) {
    batch.update(doc(firestore, 'invites', inviteCode), { groupName: trimmed });
  }
  await batch.commit();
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

/** El estado privado de un deseo, en lo que a una salida le importa. */
type WishStateLike = {
  status?: string;
  buyers?: { uid: string }[];
  buyerUids?: string[];
};

/**
 * Leaving a group — the creator included.
 *
 * One batch, because the halves must not drift: the caller's membership document is **marked**
 * (`leftAt`) rather than deleted — nothing about leaving should erase anything, and the record is
 * what lets the group name them later — while their uid is the only one removed from `memberUids`,
 * the counter drops by one, their admin entry goes with them, and their own profile loses the group
 * id (only its owner can tidy a profile document, so this is the only place it can happen). The rules
 * check both directions of it, so a client that gets any of it wrong writes nothing.
 *
 * What leaving takes with it is **their wish list**, and only that. Two exceptions, both about money:
 *   · a wish of theirs already `bought` stays — the money was spent, and a spent fact is not something
 *     a departure gets to edit;
 *   · a reservation of theirs on somebody else's gift is released, because a quota that counts
 *     somebody who is gone is a lie. The plan is adjusted; paid rows are not touched.
 *
 * The draw is a plan too: an assignment table naming somebody who left is invalid, so it is emptied
 * here and the group draws again.
 *
 * `successorUid` is the other half of the seat: whoever governs — an admin, or the creator, who
 * governs by being `ownerUid` — and is the last one standing hands the seat to another member in this
 * same batch (`src/lib/succession.ts` decides who, and the rules only allow it while the person
 * writing is on their way out). Without it the group would keep an `adminUids` nobody can use, or
 * (when the creator leaves) nobody at the helm at all.
 */
export async function leaveGroup(
  groupId: string,
  uid: string,
  successorUid?: string | null,
): Promise<void> {
  const firestore = requireDb();
  const wishes = await getDocs(collection(firestore, 'groups', groupId, 'wishes'));
  const states = await Promise.all(
    wishes.docs.map((wish) =>
      getDoc(doc(firestore, 'groups', groupId, 'wishes', wish.id, 'private', 'state')),
    ),
  );

  const batch = writeBatch(firestore);
  wishes.docs.forEach((wish, index) => {
    const data = wish.data() as { recipientUid?: string };
    const snapshot = states[index];
    if (!snapshot) return;
    const state = snapshot.data() as WishStateLike | undefined;
    const paid = state?.status === 'bought';

    if (data.recipientUid === uid) {
      // Their list goes with them, except what already carries money.
      if (!paid) {
        batch.delete(doc(firestore, 'groups', groupId, 'wishes', wish.id, 'private', 'state'));
        batch.delete(wish.ref);
      }
      return;
    }

    const buyerUids = state?.buyerUids ?? [];
    if (paid || !state || !buyerUids.includes(uid)) return;

    const remaining = buyerUids.filter((buyerUid) => buyerUid !== uid);
    const buyers = (state.buyers ?? []).filter((buyer) => buyer.uid !== uid);
    batch.update(
      doc(firestore, 'groups', groupId, 'wishes', wish.id, 'private', 'state'),
      remaining.length === 0
        ? {
            status: 'available',
            buyers: [],
            buyerUids: [],
            reservedByUid: null,
            updatedAt: serverTimestamp(),
          }
        : { buyers, buyerUids: remaining, updatedAt: serverTimestamp() },
    );
  });

  batch.update(doc(firestore, 'groups', groupId, 'members', uid), { leftAt: serverTimestamp() });
  batch.update(doc(firestore, 'groups', groupId), {
    memberUids: arrayRemove(uid),
    memberCount: increment(-1),
    adminUids: arrayRemove(uid),
    // The draw named somebody who is leaving: invalid, so it goes and the group draws again.
    assignments: {},
    assignmentsDrawnAt: null,
    assignmentsRevealedAt: null,
    updatedAt: serverTimestamp(),
  });
  // `arrayUnion` and `arrayRemove` cannot be combined on one field in a single write, so the handover
  // is a second write to the same document: Firestore applies the batch in order and the rules judge
  // the final state, so the leaver is out and the successor is in, with a membership document that now
  // says `admin`.
  if (successorUid) {
    batch.update(doc(firestore, 'groups', groupId), { adminUids: arrayUnion(successorUid) });
    batch.update(doc(firestore, 'groups', groupId, 'members', successorUid), { role: 'admin' });
  }
  batch.set(doc(firestore, 'users', uid), { groupIds: arrayRemove(groupId) }, { merge: true });
  await batch.commit();
}

/**
 * Removing somebody else, by an admin or the creator (while the creator is inside).
 *
 * Same batch shape as leaving, with the victim instead of the caller: their membership document is
 * *marked* (`removedAt`, never deleted — same reason as leaving: nothing about a departure erases the
 * record), exactly their uid is dropped from `memberUids`, `memberCount` drops and any admin entry of
 * theirs is cleared. The rules cannot name the victim, so they pin the shape (exactly one uid leaves,
 * the caller and the creator stay) and `isMember` needs both halves — a half-done removal grants
 * nothing. Nobody can remove the creator, and nobody can remove themselves: that is `leaveGroup`.
 *
 * The draw is invalidated here for the same reason as in `leaveGroup`: it named somebody who is gone.
 */
export async function removeMember(groupId: string, victimUid: string): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'groups', groupId, 'members', victimUid), {
    removedAt: serverTimestamp(),
  });
  batch.update(doc(firestore, 'groups', groupId), {
    memberUids: arrayRemove(victimUid),
    memberCount: increment(-1),
    adminUids: arrayRemove(victimUid),
    assignments: {},
    assignmentsDrawnAt: null,
    assignmentsRevealedAt: null,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/**
 * The other side of a removal: the person who was taken out drops the group from their own
 * list. Their profile document is the only thing left that mentions the group, and only its
 * owner can tidy it — which is exactly why this runs on the removed client, on its say-so.
 */
export async function forgetGroup(groupId: string, uid: string): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'users', uid), { groupIds: arrayRemove(groupId) });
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
    // The creator's own record is left behind on purpose: no admin is allowed to delete it (that would
    // be locking the creator out of their own group by hand), and that guard is worth more than one
    // orphan document under a group that no longer exists.
    ...members.docs.filter((member) => member.id !== group.ownerUid).map((member) => member.ref),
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
