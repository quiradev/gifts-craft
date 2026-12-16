import { doc, increment, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * The only thing that crosses the blindness: a number.
 *
 * A surprise or an idea is denied to the person it is for — that is the design, not a limitation —
 * so their list can never *count* them. `groups/{gid}/hidden/{recipientUid}` carries the count and
 * nothing else, the whole group reads it, and it is written by whoever adds or removes the item, in
 * the same batch, so a half-written surprise cannot leave the number lying.
 *
 * It lives in its own document rather than as a field on the member record on purpose: the members
 * rules already sit at Firestore's 1,000-expression ceiling, and a cosmetic counter must not be the
 * reason a promotion or a leave stops being evaluable (`firestore.rules`, the members block).
 */

export function hiddenRef(groupId: string, recipientUid: string) {
  if (!db) throw new Error('Firestore is not configured');
  return doc(db, 'groups', groupId, 'hidden', recipientUid);
}

/**
 * The field write that moves the count by one. `merge` is what lets the first one create the
 * document: incrementing a field that is not there starts from zero, and the rule accepts a create
 * only at exactly one.
 */
export function hiddenDelta(delta: 1 | -1) {
  return { count: increment(delta), updatedAt: serverTimestamp() };
}

/** Whoever may read the group may read the number; no document means nothing hidden. */
export function subscribeHiddenCount(
  groupId: string,
  recipientUid: string,
  onChange: (count: number) => void,
): () => void {
  if (!db || !groupId || !recipientUid) return () => undefined;
  const ref = doc(db!, 'groups', groupId, 'hidden', recipientUid);
  return onSnapshot(
    ref,
    (snapshot) => {
      const raw = snapshot.data()?.count;
      onChange(typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? raw : 0);
    },
    // A denied read is not an error worth showing: the wall is the feature, and a group without a
    // counter is a group with nothing hidden.
    () => onChange(0),
  );
}
