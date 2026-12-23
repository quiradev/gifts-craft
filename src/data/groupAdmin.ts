import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { normalizeSettings } from '../lib/settings';
import type { GroupSettings } from '../lib/settings';
import { validateAssignments } from '../lib/draw';
import { wishListGate } from '../lib/drawGate';
import { settingFieldsDetail } from '../lib/events';
import { logEvent } from './events';
import { getMyRecipients, makeDrawId } from './assignments';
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

/**
 * The wish faces the caller's rules allow them to list. Outside a draw group that is the whole
 * collection; in Secret Santa, Firestore only proves a `where('recipientUid', '==', …)` query for
 * the caller's own list and the assigned recipient's, so the admin clean-up paths walk those two
 * instead of asking for a collection the rules refuse.
 */
async function visibleWishDocs(
  firestore: ReturnType<typeof requireDb>,
  groupId: string,
  viewerUid: string,
  group: Pick<Group, 'settings' | 'assignmentsId'>,
) {
  // Solo la asignación propia es legible: las asignaciones de los demás (admin incluido) no.
  const myRecipients = await getMyRecipients(firestore, groupId, viewerUid, group.assignmentsId);
  const gate = wishListGate({
    settings: group.settings,
    viewerUid,
    assignments: { [viewerUid]: myRecipients },
  });
  if (gate.kind === 'open') {
    return getDocs(collection(firestore, 'groups', groupId, 'wishes'));
  }
  const recipients = gate.kind === 'locked' ? [viewerUid] : [viewerUid, gate.recipientUid];
  const snapshots = await Promise.all(
    recipients.map((recipientUid) =>
      getDocs(
        query(
          collection(firestore, 'groups', groupId, 'wishes'),
          where('recipientUid', '==', recipientUid),
        ),
      ).catch(() => null),
    ),
  );
  return { docs: snapshots.flatMap((snapshot) => snapshot?.docs ?? []) };
}

export async function updateGroupSettings(input: {
  groupId: string;
  settings: GroupSettings;
  actorUid: string;
  /** The rules as the form opened them: lets the log name what changed without a read. */
  previous: GroupSettings;
}): Promise<void> {
  const firestore = requireDb();
  const settings = normalizeSettings(input.settings);
  const detail = settingFieldsDetail(input.previous, settings);
  await updateDoc(doc(firestore, 'groups', input.groupId), { settings, updatedAt: serverTimestamp() });
  // Saving the form without touching a rule is not a change: no line. A log that repeats itself
  // is a log nobody reads. The line is written *after* the save, on its own: a log that can refuse
  // the save is worse than a log with a missing line.
  if (detail) {
    await logEvent(input.groupId, { type: 'settings.changed', actorUid: input.actorUid, detail });
  }
}

/**
 * The blacklist of one member, written by that member only.
 *
 * A field of the membership record on purpose: every member already reads that record — that is
 * the audience — and the rules have a branch that only lets its owner change `avoid`. The shape
 * (20 entries of 40 characters) is normalised here so the form and the rules agree.
 */
export async function updateMemberAvoid(input: {
  groupId: string;
  uid: string;
  avoid: string[];
}): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'groups', input.groupId, 'members', input.uid), {
    avoid: normalizeAvoid(input.avoid),
  });
}

/** Trim, drop empties, dedupe case-insensitively, keep order, cap at what the rules accept. */
export function normalizeAvoid(entries: string[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const entry of entries) {
    const value = entry.trim().slice(0, 40);
    if (!value) continue;
    const key = value.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(value);
    if (clean.length === 20) break;
  }
  return clean;
}

/**
 * Renaming is independent from the rules: a group can change name without touching a preset.
 *
 * The invite document carries a *copy* of the name, because the invitation card behind a
 * shared link has to name the group to a signed-in stranger, who cannot read the group itself.
 * So the rename is one batch: the group and its invite, or the card would keep announcing the
 * old name for ever.
 */
export async function setGroupArchived(
  groupId: string,
  actorUid: string,
  archived: boolean,
): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'groups', groupId), {
    archived,
    archivedAt: serverTimestamp(),
    archivedBy: actorUid,
    updatedAt: serverTimestamp(),
  });
}

export async function updateGroupName(
  groupId: string,
  name: string,
  inviteCode: string,
  actorUid: string,
): Promise<void> {
  const firestore = requireDb();
  const trimmed = name.trim().slice(0, 80);
  if (trimmed.length === 0) throw new AppError('unavailable');
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'groups', groupId), { name: trimmed, updatedAt: serverTimestamp() });
  if (inviteCode) {
    batch.update(doc(firestore, 'invites', inviteCode), { groupName: trimmed });
  }
  await batch.commit();
  await logEvent(groupId, { type: 'group.renamed', actorUid });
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
  actorUid: string,
): Promise<void> {
  const firestore = requireDb();
  const check = validateAssignments(memberUids, assignments, exclusions);
  if (!check.ok) throw new AppError('collision');
  const drawId = Object.keys(assignments).length === 0 ? '' : makeDrawId();
  const batch = writeBatch(firestore);
  // Cada asignación va a su propio documento, legible solo por su destinatario: ni el creador
  // ni los admins pueden leer las de los demás. El `drawId` las ata al sorteo vigente.
  for (const uid of memberUids) {
    batch.set(doc(firestore, 'groups', groupId, 'assignments', uid), {
      recipients: assignments[uid] ?? [],
      drawId: drawId || makeDrawId(),
    });
  }
  batch.update(doc(firestore, 'groups', groupId), {
    assignmentsId: drawId,
    assignmentsDrawnAt: serverTimestamp(),
    assignmentsRevealedAt: null,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  // An empty table is the draw being invalidated (a member left, the rules changed): the log says
  // which of the two happened instead of one vague "the draw changed".
  await logEvent(groupId, {
    type: Object.keys(assignments).length === 0 ? 'draw.cleared' : 'draw.drawn',
    actorUid,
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
  await logEvent(groupId, {
    type: role === 'admin' ? 'admin.granted' : 'admin.removed',
    actorUid: ownerUid,
    subjectUid: memberUid,
  });
}

type WishFaceDoc = { recipientUid?: string };
type WishStateDoc = {
  status?: string;
  buyers?: { uid: string }[];
  buyerUids?: string[];
};

/**
 * Salir del grupo, el creador incluido.
 *
 * Un solo lote: la ficha se **marca** (`leftAt`), no se borra; se va la ficha de `memberUids`
 * (solo la propia), baja el contador, se libera lo que esa persona tenía reservado sin pagar, se
 * vacía el reparto que la nombraba y, si era el último que mandaba, entra su relevo. Nada de eso
 * puede quedar a medias: las reglas comprueban las dos mitades.
 */
export async function leaveGroup(
  groupId: string,
  uid: string,
  successorUid?: string | null,
): Promise<void> {
  const firestore = requireDb();
  const groupRef = doc(firestore, 'groups', groupId);
  const groupSnap = await getDoc(groupRef);
  if (!groupSnap.exists()) throw new AppError('unavailable');
  const group = groupSnap.data() as Group;
  const batch = writeBatch(firestore);

  // Lo único que se va con quien se marcha es su lista de deseos, menos lo que ya lleva dinero:
  // lo pagado es un hecho y no lo edita una salida. Y sus reservas sin pagar se liberan, o la
  // cuota de los demás seguiría contando a quien no está.
  const wishes = await visibleWishDocs(firestore, groupId, uid, group);
  const stateSnaps = await Promise.all(
    wishes.docs.map((wish) =>
      getDoc(doc(firestore, 'groups', groupId, 'wishes', wish.id, 'private', 'state')).catch(() => null),
    ),
  );
  wishes.docs.forEach((wish, index) => {
    const face = wish.data() as WishFaceDoc;
    const stateSnap = stateSnaps[index];
    const state = stateSnap?.data() as WishStateDoc | undefined;
    const paid = state?.status === 'bought';

    if (face.recipientUid === uid) {
      // Reading your own buyer space is denied by design. If it could not be read, keep the wish:
      // deleting a present that might already be paid is worse than leaving it for an admin.
      if (!stateSnap) return;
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
    batch.update(doc(firestore, 'groups', groupId, 'wishes', wish.id, 'private', 'state'), {
      ...(remaining.length === 0
        ? { status: 'available', buyers: [], buyerUids: [], reservedByUid: null }
        : { buyers, buyerUids: remaining }),
      updatedAt: serverTimestamp(),
    });
  });

  batch.update(doc(firestore, 'groups', groupId, 'members', uid), { leftAt: serverTimestamp() });
  batch.update(doc(firestore, 'groups', groupId), {
    memberUids: arrayRemove(uid),
    memberCount: increment(-1),
    adminUids: arrayRemove(uid),
    // El sorteo nombraba a quien se va: deja de valer, y el grupo vuelve a sortear. Vaciar el id
    // invalida las asignaciones de todos sin necesidad de leerlas ni borrarlas.
    assignmentsDrawnAt: null,
    assignmentsRevealedAt: null,
    assignmentsId: '',
    updatedAt: serverTimestamp(),
  });

  // `arrayUnion` and `arrayRemove` cannot be combined on one field in a single write, so the
  // handover is a second write to the same document: Firestore applies the batch in order and
  // the rules judge the final state, so the leaver is out and the successor is in, with a
  // membership document that now says `admin`. `src/lib/succession.ts` decides who.
  if (successorUid) {
    batch.update(doc(firestore, 'groups', groupId), { adminUids: arrayUnion(successorUid) });
    batch.update(doc(firestore, 'groups', groupId, 'members', successorUid), { role: 'admin' });
  }
  batch.set(doc(firestore, 'users', uid), { groupIds: arrayRemove(groupId) }, { merge: true });
  await batch.commit();
  // The leave's line is derived from the record's own `leftAt`: the leaver is out by the time any
  // write could land, and a rule that asks for `isMember` would refuse it anyway.
}

/**
 * Removing somebody else, by an admin or the owner.
 *
 * Same batch shape as leaving, with the victim instead of the caller: their membership document
 * is **marked** (`removedAt`, never deleted — the record is what lets the group name them), exactly
 * their uid is dropped from `memberUids`, `memberCount` drops and any admin entry of theirs is
 * cleared. The rules cannot name the victim, so they pin the shape (exactly one uid leaves, the
 * caller stays, the creator stays while inside) and `isMember` needs both halves — a half-done
 * removal grants nothing. Nobody can remove the owner, and nobody can remove themselves: that is
 * `leaveGroup`.
 */
export async function removeMember(groupId: string, victimUid: string, actorUid: string): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'groups', groupId, 'members', victimUid), {
    removedAt: serverTimestamp(),
  });
  batch.update(doc(firestore, 'groups', groupId), {
    memberUids: arrayRemove(victimUid),
    memberCount: increment(-1),
    adminUids: arrayRemove(victimUid),
    assignmentsDrawnAt: null,
    assignmentsRevealedAt: null,
    assignmentsId: '',
    updatedAt: serverTimestamp(),
  });
  // The victim cannot read this: by the time the batch lands they are out, and the log is only for
  // the people still inside. Their name is the reference the record already holds.
  await batch.commit();
  await logEvent(groupId, { type: 'member.removed', actorUid, subjectUid: victimUid });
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

  const groupRef = doc(firestore, 'groups', groupId);
  const groupSnap = await getDoc(groupRef);
  if (!groupSnap.exists()) throw new AppError('unavailable');
  const group = groupSnap.data() as Group;
  /**
   * Who may tear the group down: the creator while inside, and the admins once they are not
   * (`governs` in `firestore.rules`). Without the second half, a group whose creator left could
   * never be closed by anybody — the exact hole T37 closed.
   */
  const ownerInside = (group.memberUids ?? []).includes(group.ownerUid);
  const governingAdmin =
    !ownerInside && (group.adminUids ?? []).includes(requesterUid);
  if (group.ownerUid !== requesterUid && !governingAdmin) throw new AppError('unavailable');

  /**
   * Every attempt starts by reading what is actually there. A run that died half-way (429, a
   * lost connection, a closed tab) leaves fewer children behind, so pressing the button again
   * finishes the job instead of chasing documents that no longer exist — and the group is
   * still alive, which is what every one of these deletes is authorised against.
   */
  const [members, wishes] = await Promise.all([
    getDocs(collection(firestore, 'groups', groupId, 'members')),
    visibleWishDocs(firestore, groupId, requesterUid, group),
  ]);

  /**
   * Surprises live under each member's bucket (T12), so the cascade has to walk them too:
   * subcollections do not disappear with their parent, and an orphan nobody can read is exactly
   * the end state this function exists to avoid. The buckets come from the membership documents
   * rather than from `memberUids`, so a run over a group whose counter disagrees with its members
   * still cleans what is actually there.
   */
  const surpriseBuckets = await Promise.all(
    members.docs.map((member) =>
      getDocs(collection(firestore, 'groups', groupId, 'recipientWishes', member.id, 'surprises')).catch(() => null),
    ),
  );

  /**
   * The counters of hidden wishes (`groups/{gid}/hidden/{uid}`) live under the group and are read
   * by it; they go with it, like the membership records. They are a number, not a list, so this is
   * the least painful subcollection the cascade walks.
   */
  const hiddenCounters = await getDocs(collection(firestore, 'groups', groupId, 'hidden'));

  /**
   * Salas secretas y comentarios de coordinación: cuelgan del grupo o del regalo y no se borran
   * con ellos. Las lecturas van con `catch` porque el administrador que destruye el grupo puede
   * ser el destinatario de una sala o de un regalo, y esas reglas se lo niegan (es justo lo que
   * protegen): lo que no se puede leer queda huérfano e inalcanzable, nunca bloquea el borrado.
   */
  const roomMessages = await Promise.all(
    members.docs.map((member) =>
      getDocs(collection(firestore, 'groups', groupId, 'secretRooms', member.id, 'messages')).catch(() => null),
    ),
  );
  const wishComments = await Promise.all(
    wishes.docs.map((wish) =>
      getDocs(collection(firestore, 'groups', groupId, 'wishes', wish.id, 'comments')).catch(() => null),
    ),
  );
  const surpriseComments = await Promise.all(
    surpriseBuckets.flatMap((bucket) =>
      (bucket?.docs ?? []).map((surprise) =>
        getDocs(collection(firestore, `${surprise.ref.path}/comments`)).catch(() => null),
      ),
    ),
  );

  const refs = [
    // Las asignaciones del sorteo son secretas, pero el admin puede borrarlas sin leerlas: sus
    // ids son los uids de los miembros (y del creador), no hace falta consultarlas.
    ...(group.assignmentsId
      ? [...new Set([...(group.memberUids ?? []), group.ownerUid])].map((uid) =>
          doc(firestore, 'groups', groupId, 'assignments', uid),
        )
      : []),
    ...hiddenCounters.docs.map((counter) => counter.ref),
    ...roomMessages.flatMap((snapshot) => (snapshot?.docs ?? []).map((message) => message.ref)),
    ...wishComments.flatMap((snapshot) => (snapshot?.docs ?? []).map((comment) => comment.ref)),
    ...surpriseComments.flatMap((snapshot) => (snapshot?.docs ?? []).map((comment) => comment.ref)),
    ...wishes.docs.flatMap((wish) => [
      doc(firestore, 'groups', groupId, 'wishes', wish.id, 'private', 'state'),
      wish.ref,
    ]),
    ...surpriseBuckets.flatMap((bucket) =>
      (bucket?.docs ?? []).flatMap((surprise) => [
        doc(firestore, `${surprise.ref.path}/private/state`),
        surprise.ref,
      ]),
    ),
    // The creator's own record is left behind on purpose: no admin may delete it (that would be
    // locking the creator out of their own group by hand), and that guard is worth more than one
    // orphan document under a group that no longer exists.
    ...members.docs.filter((member) => member.id !== group.ownerUid).map((member) => member.ref),
    // The log is deliberately absent: its rule forbids even the governing admin from deleting a
    // line, so a group torn down leaves its events behind as documents nobody can read (they need
    // a membership that no longer exists). An unreadable record is a better price than an
    // erasable one.
  ];

  // The invite goes before its group: its delete rule names the group as the owner's, so it
  // stops being deletable the moment the group document is gone. Its id comes from a field of
  // the group, not from a query, so a retry after a run that died between the two steps used
  // to enqueue a document that no longer existed — and a delete of a missing document makes
  // the rule read `resource.data` as null, which is an evaluation error: the batch failed and
  // the group could never be deleted again. Reading it first is what makes the retry work.
  if (group.inviteCode) {
    const inviteRef = doc(firestore, 'invites', group.inviteCode);
    const invite = await getDoc(inviteRef);
    if (invite.exists()) refs.push(inviteRef);
  }

  // Firestore caps a batch at 500 writes; 200 keeps the batches comfortably small.
  for (let index = 0; index < refs.length; index += 200) {
    const batch = writeBatch(firestore);
    for (const ref of refs.slice(index, index + 200)) batch.delete(ref);
    await batch.commit();
  }

  // The group document is the last step, on its own. Bundled into the final batch it was the
  // one write whose failure orphaned everything a previous batch had not reached: no group
  // means no admin, and no admin means nobody can ever clean up.
  await deleteDoc(groupRef);

  // Only the owner can tidy their own profile; other members keep a stale id (see above).
  await updateDoc(doc(firestore, 'users', requesterUid), { groupIds: arrayRemove(groupId) }).catch(
    () => undefined,
  );
}
