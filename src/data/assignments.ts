import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * Secret draw assignments.
 *
 * They live in `groups/{gid}/assignments/{giverUid}` and only the giver can read their own
 * document (the rules enforce it, admins and the owner included). Each draw writes a fresh
 * `drawId` on the group and on every assignment: an assignment whose `drawId` no longer matches
 * the group's is stale (a member left, a new draw ran) and reads as empty without being deleted.
 */
export type Assignment = { recipients: string[]; drawId: string };

function toAssignment(data: unknown): Assignment | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as { recipients?: unknown; drawId?: unknown };
  const recipients = Array.isArray(raw.recipients)
    ? raw.recipients.filter((uid): uid is string => typeof uid === 'string')
    : [];
  const drawId = typeof raw.drawId === 'string' ? raw.drawId : '';
  return { recipients, drawId };
}

/** A random, non-secret draw identifier written on the group and on each assignment. */
export function makeDrawId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Subscribe to the viewer's own assignment; emits the recipients only when the draw is current. */
export function subscribeAssignment(
  groupId: string,
  giverUid: string,
  drawId: string,
  onChange: (recipients: string[]) => void,
  onError?: (code: string) => void,
): () => void {
  if (!db || !groupId || !giverUid) {
    onChange([]);
    return () => undefined;
  }
  return onSnapshot(
    doc(db, 'groups', groupId, 'assignments', giverUid),
    (snapshot) => {
      const assignment = snapshot.exists() ? toAssignment(snapshot.data()) : null;
      onChange(assignment && drawId && assignment.drawId === drawId ? assignment.recipients : []);
    },
    (error) => {
      onError?.(error.code);
      onChange([]);
    },
  );
}

/** One-shot read of the viewer's own recipients, for paths that work outside a live view. */
export async function getMyRecipients(
  firestore: Firestore,
  groupId: string,
  giverUid: string,
  drawId: string,
): Promise<string[]> {
  if (!drawId) return [];
  const snapshot = await getDoc(doc(firestore, 'groups', groupId, 'assignments', giverUid));
  const assignment = snapshot.exists() ? toAssignment(snapshot.data()) : null;
  return assignment && assignment.drawId === drawId ? assignment.recipients : [];
}
