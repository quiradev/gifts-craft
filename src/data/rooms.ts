import {
  addDoc,
  collection,
  getCountFromServer,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';
import { wishDocPath } from '../lib/wishes';
import type { WishType } from '../lib/wishes';
import { AppError } from './groups';

/**
 * Salas secretas (una por destinatario) y comentarios de coordinación de cada regalo.
 *
 * Son dos colecciones con la misma forma de mensaje, y las dos las lee todo el grupo menos el
 * destinatario. La sala vive en `groups/{gid}/secretRooms/{rid}/messages/{id}`; los comentarios
 * cuelgan del propio regalo (`…/wishes/{id}/comments`, `…/surprises/{id}/comments`,
 * `…/ideas/{id}/comments`), así que se borran con él y heredan su audiencia.
 */

export type RoomMessage = {
  id: string;
  authorUid: string;
  /** Alias con el que se escribió; en la sala se prefiere el alias actual del miembro. */
  alias: string;
  text: string;
  /** Deseo vinculado (mini tarjeta clicable). Opcionales: un mensaje sin regalo no los lleva. */
  wishId?: string | null;
  wishTitle?: string | null;
  wishPriceCents?: number | null;
  createdAt?: { toMillis: () => number } | null;
  editedAt?: { toMillis: () => number } | null;
};

export type WishComment = {
  id: string;
  authorUid: string;
  alias: string;
  text: string;
  createdAt?: { toMillis: () => number } | null;
  editedAt?: { toMillis: () => number } | null;
};

function requireDb(): Firestore {
  if (!db) throw new AppError('unavailable');
  return db;
}

const roomCollection = (firestore: Firestore, groupId: string, recipientUid: string) =>
  collection(firestore, 'groups', groupId, 'secretRooms', recipientUid, 'messages');

const roomDoc = (firestore: Firestore, groupId: string, recipientUid: string, messageId: string) =>
  doc(firestore, 'groups', groupId, 'secretRooms', recipientUid, 'messages', messageId);

const commentsCollection = (
  firestore: Firestore,
  groupId: string,
  wish: { id: string; recipientUid: string; createdByUid: string; type?: WishType },
) => collection(firestore, `${wishDocPath(groupId, wish)}/comments`);

const commentDoc = (
  firestore: Firestore,
  groupId: string,
  wish: { id: string; recipientUid: string; createdByUid: string; type?: WishType },
  commentId: string,
) => doc(firestore, `${wishDocPath(groupId, wish)}/comments`, commentId);

function subscribeMessages<T extends { id: string }>(
  source: ReturnType<typeof collection>,
  onChange: (messages: T[]) => void,
  onError?: (code: string) => void,
): () => void {
  return onSnapshot(
    query(source, orderBy('createdAt', 'asc')),
    (snapshot) => {
      onChange(
        snapshot.docs.map((entry) => ({ id: entry.id, ...(entry.data() as Omit<T, 'id'>) }) as T),
      );
    },
    (error) => {
      // Sin reglas publicadas todavía la sala se lee como vacía en vez de romper la pantalla.
      if ((error as { code?: string }).code === 'permission-denied') {
        onChange([]);
        return;
      }
      onError?.((error as { code?: string }).code ?? 'unknown');
    },
  );
}

export async function fetchRoomCount(
  groupId: string,
  recipientUid: string,
): Promise<number> {
  if (!db) return 0;
  // Agregación en el servidor: lee la cifra sin descargar los mensajes.
  const snapshot = await getCountFromServer(query(roomCollection(db, groupId, recipientUid)));
  return snapshot.data().count;
}

export function subscribeRoomMessages(
  groupId: string,
  recipientUid: string,
  onChange: (messages: RoomMessage[]) => void,
  onError?: (code: string) => void,
): () => void {
  if (!db) return () => undefined;
  return subscribeMessages<RoomMessage>(roomCollection(db, groupId, recipientUid), onChange, onError);
}

// ── Sala del colectivo ───────────────────────────────────────────────────────
// `groups/{gid}/teams/{teamId}/messages/{id}`: solo los miembros de ese colectivo leen y
// escriben (lo imponen las reglas). Es el canal para coordinar el regalo en grupo.
const teamMessagesCollection = (firestore: Firestore, groupId: string, teamId: string) =>
  collection(firestore, 'groups', groupId, 'teams', teamId, 'messages');

const teamMessageDoc = (firestore: Firestore, groupId: string, teamId: string, messageId: string) =>
  doc(firestore, 'groups', groupId, 'teams', teamId, 'messages', messageId);

export function subscribeTeamMessages(
  groupId: string,
  teamId: string,
  onChange: (messages: RoomMessage[]) => void,
  onError?: (code: string) => void,
): () => void {
  if (!db) return () => undefined;
  return subscribeMessages<RoomMessage>(teamMessagesCollection(db, groupId, teamId), onChange, onError);
}

export async function sendTeamMessage(input: {
  groupId: string;
  teamId: string;
  authorUid: string;
  alias: string;
  text: string;
}): Promise<void> {
  const firestore = requireDb();
  await addDoc(teamMessagesCollection(firestore, input.groupId, input.teamId), {
    authorUid: input.authorUid,
    alias: input.alias,
    text: input.text,
    wishId: null,
    wishTitle: null,
    wishPriceCents: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    editedAt: null,
  });
}

export async function editTeamMessage(input: {
  groupId: string;
  teamId: string;
  messageId: string;
  text: string;
}): Promise<void> {
  const firestore = requireDb();
  await updateDoc(teamMessageDoc(firestore, input.groupId, input.teamId, input.messageId), {
    text: input.text,
    editedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteTeamMessage(groupId: string, teamId: string, messageId: string): Promise<void> {
  const firestore = requireDb();
  await deleteDoc(teamMessageDoc(firestore, groupId, teamId, messageId));
}

export async function sendRoomMessage(input: {
  groupId: string;
  recipientUid: string;
  authorUid: string;
  alias: string;
  text: string;
  wish?: { id: string; title: string; priceCents: number | null } | null;
}): Promise<void> {
  const firestore = requireDb();
  await addDoc(roomCollection(firestore, input.groupId, input.recipientUid), {
    authorUid: input.authorUid,
    alias: input.alias,
    text: input.text,
    wishId: input.wish?.id ?? null,
    wishTitle: input.wish?.title ?? null,
    wishPriceCents: input.wish?.priceCents ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    editedAt: null,
  });
}

export async function editRoomMessage(input: {
  groupId: string;
  recipientUid: string;
  messageId: string;
  text: string;
}): Promise<void> {
  const firestore = requireDb();
  await updateDoc(roomDoc(firestore, input.groupId, input.recipientUid, input.messageId), {
    text: input.text,
    editedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteRoomMessage(groupId: string, recipientUid: string, messageId: string): Promise<void> {
  const firestore = requireDb();
  await deleteDoc(roomDoc(firestore, groupId, recipientUid, messageId));
}

export function subscribeWishComments(
  groupId: string,
  wish: { id: string; recipientUid: string; createdByUid: string; type?: WishType },
  onChange: (comments: WishComment[]) => void,
  onError?: (code: string) => void,
): () => void {
  if (!db) return () => undefined;
  return subscribeMessages<WishComment>(commentsCollection(db, groupId, wish), onChange, onError);
}

export async function addWishComment(input: {
  groupId: string;
  wish: { id: string; recipientUid: string; createdByUid: string; type?: WishType };
  authorUid: string;
  alias: string;
  text: string;
}): Promise<void> {
  const firestore = requireDb();
  await addDoc(commentsCollection(firestore, input.groupId, input.wish), {
    authorUid: input.authorUid,
    alias: input.alias,
    text: input.text,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    editedAt: null,
  });
}

export async function editWishComment(input: {
  groupId: string;
  wish: { id: string; recipientUid: string; createdByUid: string; type?: WishType };
  commentId: string;
  text: string;
}): Promise<void> {
  const firestore = requireDb();
  await updateDoc(commentDoc(firestore, input.groupId, input.wish, input.commentId), {
    text: input.text,
    editedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteWishComment(input: {
  groupId: string;
  wish: { id: string; recipientUid: string; createdByUid: string; type?: WishType };
  commentId: string;
}): Promise<void> {
  const firestore = requireDb();
  await deleteDoc(commentDoc(firestore, input.groupId, input.wish, input.commentId));
}
