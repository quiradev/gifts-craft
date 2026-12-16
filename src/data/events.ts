import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';
import { AppError } from './groups';
import type { EventType, GroupEvent } from '../lib/events';

/**
 * Firestore side of the Registro: one collection per group, append-only.
 *
 * The write is built as `{ ref, data }` so the caller can put it inside the batch or transaction
 * it was already doing — a reservation that logs itself must not be able to half-happen, and the
 * rules require the actor to be the caller, which is why every event carries an explicit uid
 * instead of reading the session here.
 */

function firestore(): Firestore {
  if (!db) throw new AppError('unavailable');
  return db;
}

export type NewEvent = {
  type: EventType;
  actorUid: string;
  subjectUid?: string | null;
  detail?: string | null;
};

/**
 * Writes one line, on its own, and never fails the caller.
 *
 * A log that can refuse the action it is logging is worse than a log with a missing line — and the
 * first version put these writes *inside* the batch of the action, so a ruleset without the events
 * collection (a release that had not landed, an IAM role missing) made saving the group's rules,
 * leaving, removing somebody or drawing fail. Now the action commits and the line follows; if it
 * cannot be written, the action already happened.
 */
export async function logEvent(groupId: string, event: NewEvent): Promise<void> {
  if (!db) return;
  try {
    const { ref, data } = newEvent(groupId, event);
    await setDoc(ref, data);
  } catch {
    // Silent on purpose: see above.
  }
}

export function newEvent(groupId: string, event: NewEvent): { ref: ReturnType<typeof doc>; data: Record<string, unknown> } {
  const f = firestore();
  return {
    ref: doc(collection(f, 'groups', groupId, 'events')),
    data: {
      type: event.type,
      actorUid: event.actorUid,
      subjectUid: event.subjectUid ?? null,
      detail: event.detail ?? null,
      at: serverTimestamp(),
    },
  };
}

type EventDoc = {
  type?: string;
  actorUid?: string;
  subjectUid?: string | null;
  detail?: string | null;
  at?: { toMillis?: () => number } | null;
};

/** Newest first, capped: the log is read, not audited line by line on a phone. */
export const EVENT_PAGE_SIZE = 120;

export function subscribeEvents(
  groupId: string,
  onChange: (events: GroupEvent[]) => void,
  onError?: (code: string) => void,
): () => void {
  if (!groupId) return () => undefined;
  const f = firestore();
  const events = query(
    collection(f, 'groups', groupId, 'events'),
    orderBy('at', 'desc'),
    limit(EVENT_PAGE_SIZE),
  );
  return onSnapshot(
    events,
    (snapshot) => {
      onChange(
        snapshot.docs.map((entry) => {
          const data = entry.data() as EventDoc;
          return {
            id: entry.id,
            type: (data.type ?? '') as EventType,
            at: data.at?.toMillis?.() ?? null,
            actorUid: data.actorUid ?? '',
            subjectUid: data.subjectUid ?? null,
            detail: data.detail ?? null,
          };
        }),
      );
    },
    (error) => onError?.(error.code),
  );
}
