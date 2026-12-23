import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { Timestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { DEFAULT_PRESETS, normalizeSettings } from '../lib/settings';
import { ALIAS_MAX } from '../lib/coordination';
import type { GroupSettings } from '../lib/settings';

export type Role = 'owner' | 'admin' | 'member';

export type Exclusion = { uidA: string; uidB: string; proposedBy: string };

export type Group = {
  id: string;
  name: string;
  inviteCode: string;
  ownerUid: string;
  adminUids: string[];
  memberUids: string[];
  memberCount: number;
  settings: GroupSettings;
  exclusions: Exclusion[];
  /**
   * Identificador del sorteo vigente. Las asignaciones viven en
   * `groups/{gid}/assignments/{giverUid}` (solo las lee su destinatario); este id ata cada
   * asignación al sorteo actual y vaciarlo invalida todas sin tocarlas.
   */
  assignmentsId: string;
  assignmentsDrawnAt: Timestamp | null;
  assignmentsRevealedAt: Timestamp | null;
  createdAt: Timestamp | null;
  /** Fase 2: grupo archivado (solo lectura prevista). El owner/admin puede desarchivarlo. */
  archived: boolean;
};

export type Member = {
  uid: string;
  displayName: string;
  photoURL: string;
  role: Role;
  joinedAt: Timestamp | null;
  /**
   * Things this person does not want to be given. Read by every member (the record already is),
   * written only by its owner — `firestore.rules` has a branch of its own for it.
   */
  avoid?: string[];
  /**
   * El único alias anónimo de esta persona en las salas secretas del grupo. Uno por usuario y
   * grupo, no uno por sala ni por regalo (especificación de coordinación). Cadena vacía o ausente
   * significa «usar el alias automático».
   */
  aliasSecreto?: string | null;
};

/** Codes are unambiguous on purpose: no 0/O, no 1/I/L. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomCode(length = 6): string {
  let out = '';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) {
    out += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return out;
}

export type AppErrorCode =
  | 'unavailable'
  | 'collision'
  | 'invalid_code'
  | 'already_member'
  | 'not_member'
  /** The reservation is not open to more people: its owner did not leave a slot. */
  | 'closed'
  /** The group's cap on buyers per gift is reached. */
  | 'full';

export class AppError extends Error {
  code: AppErrorCode;
  message: string;
  constructor(code: AppErrorCode, message: string = code) {
    super(code);
    this.code = code;
    this.message = message;
    this.name = 'AppError';
  }
}

function requireDb() {
  if (!db) throw new AppError('unavailable');
  return db;
}

/**
 * A group document as the rest of the app expects it: the settings map is completed with the
 * defaults of its preset, so a field added after the group was created (the spend cap, the third
 * anchor) is never `undefined`. Without this, a group stored before the brake existed painted
 * "NaN €" in the rules card and blank amounts in the settings form.
 */
function hydrateGroup(id: string, data: Record<string, unknown>): Group {
  return {
    id,
    ...(data as unknown as Omit<Group, 'id'>),
    settings: normalizeSettings((data.settings ?? {}) as Partial<GroupSettings>),
    assignmentsId: typeof data.assignmentsId === 'string' ? data.assignmentsId : '',
    archived: data.archived === true,
  };
}

/**
 * A collision on the invite code is not a failure: the code is random, so the transaction
 * starts again with a new one. `createGroup` is the only writer (rules tie the invite to the
 * group and its owner), so this is a retry signal and not an error the UI should see.
 */
class InviteCodeTaken extends Error {}

export function subscribeGroups(
  uid: string,
  onChange: (groups: Group[]) => void,
  onError?: (code: string) => void,
): () => void {
  if (!db) return () => undefined;
  const q = query(collection(db, 'groups'), where('memberUids', 'array-contains', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const groups = snapshot.docs.map((d) => hydrateGroup(d.id, d.data()));
      groups.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
      onChange(groups);
    },
    // Without this the list stayed empty and silent when the query was denied, which reads
    // exactly like "you have no groups" — indistinguishable from the real empty state.
    (error) => onError?.(error.code),
  );
}

export function subscribeGroup(
  groupId: string,
  onChange: (group: Group | null) => void,
  onError?: (code: string) => void,
): () => void {
  if (!db) return () => undefined;
  return onSnapshot(
    doc(db, 'groups', groupId),
    (snapshot) => {
      onChange(snapshot.exists() ? hydrateGroup(snapshot.id, snapshot.data()) : null);
    },
    (error) => onError?.(error.code),
  );
}

export function subscribeMembers(
  groupId: string,
  onChange: (members: Member[]) => void,
  onError?: (code: string) => void,
): () => void {
  if (!db) return () => undefined;
  return onSnapshot(
    collection(db, 'groups', groupId, 'members'),
    (snapshot) => {
      const members = snapshot.docs.map((d) => d.data() as Member);
      members.sort((a, b) => (a.joinedAt?.toMillis() ?? 0) - (b.joinedAt?.toMillis() ?? 0));
      onChange(members);
    },
    (error) => onError?.(error.code),
  );
}

export async function createGroup(input: {
  uid: string;
  displayName: string;
  photoURL: string;
  name: string;
  mode: GroupSettings['mode'];
  /** Overrides chosen in the create wizard (e.g. team draw or a custom gift system). */
  settings?: Partial<GroupSettings>;
}): Promise<string> {
  const firestore = requireDb();
  const groupRef = doc(collection(firestore, 'groups'));
  const settings = normalizeSettings({
    ...DEFAULT_PRESETS[input.mode],
    ...input.settings,
    mode: input.mode,
  });

  /**
   * The invite and the group are written in the *same* transaction. The rules only accept an
   * invite whose group — as the request leaves it — belongs to the caller, which is what
   * stops any signed-in stranger from seeding codes and fake names. A taken code restarts
   * the transaction with a fresh one; nothing has been written yet.
   */
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomCode();
    const inviteRef = doc(firestore, 'invites', code);
    try {
      await runTransaction(firestore, async (tx) => {
        const taken = await tx.get(inviteRef);
        if (taken.exists()) throw new InviteCodeTaken();

        tx.set(groupRef, {
          name: input.name.trim(),
          inviteCode: code,
          ownerUid: input.uid,
          adminUids: [],
          memberUids: [input.uid],
          memberCount: 1,
          settings,
          exclusions: [],
          assignments: {},
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(firestore, 'groups', groupRef.id, 'members', input.uid), {
          uid: input.uid,
          displayName: input.displayName,
          photoURL: input.photoURL,
          role: 'owner',
          inviteCode: code,
          joinedAt: serverTimestamp(),
        });
        tx.set(inviteRef, {
          groupId: groupRef.id,
          groupName: input.name.trim(),
          createdByUid: input.uid,
          createdAt: serverTimestamp(),
          revoked: false,
          uses: 0,
        });
        tx.set(
          doc(firestore, 'users', input.uid),
          { groupIds: arrayUnion(groupRef.id) },
          { merge: true },
        );
      });
      // The group's first line is *derived* from `createdAt` + `ownerUid` (see `deriveLog`): one
      // fact, one source, and nothing to write.
      return groupRef.id;
    } catch (error) {
      if (error instanceof InviteCodeTaken) continue;
      throw error;
    }
  }

  throw new AppError('collision');
}

/**
 * Resolves an invite code without joining. `invites` is readable by any signed-in user
 * (and by nobody else), so the invitation card can name the group only after sign-in —
 * that is deliberate: opening up the index to anonymous reads would let anyone enumerate
 * codes and walk into groups.
 */
export async function resolveInvite(code: string): Promise<{ groupId: string; groupName: string } | null> {
  const firestore = requireDb();
  const normalized = code.trim().toUpperCase();
  if (!normalized) return null;
  const snapshot = await getDoc(doc(firestore, 'invites', normalized));
  if (!snapshot.exists()) return null;
  const data = snapshot.data() as { groupId?: string; groupName?: string; revoked?: boolean };
  if (!data.groupId || data.revoked) return null;
  return { groupId: data.groupId, groupName: data.groupName ?? '' };
}

/**
 * The caller's own membership document. A non-member is answered with permission-denied,
 * which is the normal case here, not a failure — so it reads as `false` rather than throwing.
 */
export async function isMemberOf(groupId: string, uid: string): Promise<boolean> {
  if (!db) return false;
  try {
    const snapshot = await getDoc(doc(db, 'groups', groupId, 'members', uid));
    return snapshot.exists();
  } catch {
    return false;
  }
}

/**
 * Joining is the one flow a non-member performs, and a non-member cannot read the group.
 * So the whole join is a single batched write with **no reads**, and the rule checks the
 * membership document as it will be after the batch (`getAfter`): whoever joins must quote
 * the group's live invite code, and knowing the group id alone is not enough.
 */
export async function joinGroupByCode(input: {
  uid: string;
  displayName: string;
  photoURL: string;
  inviteCode: string;
}): Promise<string> {
  const firestore = requireDb();
  const code = input.inviteCode.trim().toUpperCase();
  const inviteRef = doc(firestore, 'invites', code);
  const invite = await getDoc(inviteRef);
  if (!invite.exists()) throw new AppError('invalid_code');

  const inviteData = invite.data() as { groupId?: string; revoked?: boolean };
  const groupId = inviteData.groupId;
  if (!groupId || inviteData.revoked) throw new AppError('invalid_code');

  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'groups', groupId, 'members', input.uid), {
    uid: input.uid,
    displayName: input.displayName,
    photoURL: input.photoURL,
    role: 'member',
    inviteCode: code,
    joinedAt: serverTimestamp(),
  });
  batch.update(doc(firestore, 'groups', groupId), {
    memberUids: arrayUnion(input.uid),
    memberCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(firestore, 'users', input.uid), { groupIds: arrayUnion(groupId) }, { merge: true });
  batch.update(inviteRef, { uses: increment(1) });

  try {
    await batch.commit();
  } catch (error) {
    const code_ = (error as { code?: string }).code;
    throw new AppError(code_ === 'permission-denied' ? 'already_member' : 'unavailable');
  }

  // The join's line is derived from the membership's own `joinedAt`: no extra write, and it still
  // appears if the events collection was never deployed.
  return groupId;
}

/**
 * Guarda el alias secreto del propio miembro. Es un campo de su documento de membresía, así que
 * la regla solo deja escribirlo a su dueño (`changedKeys().hasOnly(['aliasSecreto'])`).
 */
export async function updateMemberAlias(groupId: string, uid: string, alias: string): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'groups', groupId, 'members', uid), {
    aliasSecreto: alias.trim().slice(0, ALIAS_MAX),
  });
}
