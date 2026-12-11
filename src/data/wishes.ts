import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';
import { nextAlias } from '../lib/wishes';
import type { Buyer, Wish, WishPrivate, WishPublic } from '../lib/wishes';
import { AppError } from './groups';

/**
 * Wish access layer.
 *
 * The recipient's blindness is enforced in two places and both matter:
 *   - Firestore rules deny the recipient the `private/state` sibling document;
 *   - here, a failed state read is treated as "no state", never as an error, so the
 *     recipient's UI simply has nothing to hide.
 *
 * The public collection carries a single uniform rule (`isMember`) on purpose: Firestore
 * refuses a whole query if any candidate document fails the rule, so mixing
 * recipient-visible and recipient-hidden documents in one collection would break listing
 * for the recipient entirely. Surprise gifts therefore need their own per-recipient path
 * (see docs/DATA-MODEL.md), not an `audience` field.
 */

const MAX_WATCHED_WISHES = 80;

export type WishDraft = {
  title: string;
  description: string | null;
  category: string | null;
  url: string | null;
  imageUrl: string | null;
  storeName: string | null;
  priceCents: number | null;
  recipientUid: string;
  createdByUid: string;
};

function requireDb(): Firestore {
  if (!db) throw new AppError('unavailable');
  return db;
}

export function subscribeWishes(groupId: string, onChange: (wishes: Wish[]) => void): () => void {
  if (!db) return () => undefined;
  const firestore = db;

  const faces = new Map<string, WishPublic>();
  const states = new Map<string, WishPrivate | null>();
  const stateUnsubs = new Map<string, () => void>();

  const emit = () => {
    const list: Wish[] = [...faces.values()]
      .map((face) => ({ ...face, state: states.get(face.id) ?? null }))
      .sort((a, b) => a.title.localeCompare(b.title));
    onChange(list);
  };

  const watchState = (wishId: string) => {
    if (stateUnsubs.has(wishId)) return;
    const unsubscribe = onSnapshot(
      doc(firestore, 'groups', groupId, 'wishes', wishId, 'private', 'state'),
      (snapshot) => {
        states.set(wishId, snapshot.exists() ? (snapshot.data() as WishPrivate) : null);
        emit();
      },
      () => {
        // Permission denied is the expected answer for the recipient: not an error.
        states.set(wishId, null);
        emit();
      },
    );
    stateUnsubs.set(wishId, unsubscribe);
  };

  const unsubscribeFaces = onSnapshot(
    collection(firestore, 'groups', groupId, 'wishes'),
    (snapshot) => {
      if (snapshot.size > MAX_WATCHED_WISHES) {
        console.warn(`[wishes] ${snapshot.size} wishes exceeds the ${MAX_WATCHED_WISHES} listener budget`);
      }
      const seen = new Set<string>();
      for (const docSnap of snapshot.docs) {
        seen.add(docSnap.id);
        faces.set(docSnap.id, { id: docSnap.id, ...(docSnap.data() as Omit<WishPublic, 'id'>) });
        watchState(docSnap.id);
      }
      for (const id of [...faces.keys()]) {
        if (seen.has(id)) continue;
        faces.delete(id);
        states.delete(id);
        stateUnsubs.get(id)?.();
        stateUnsubs.delete(id);
      }
      emit();
    },
    (error) => {
      console.warn('[wishes] collection denied', error.code);
      onChange([]);
    },
  );

  return () => {
    unsubscribeFaces();
    for (const unsubscribe of stateUnsubs.values()) unsubscribe();
    stateUnsubs.clear();
  };
}

/** Creates the public face and its private state in one batch. */
export async function createWish(groupId: string, draft: WishDraft): Promise<string> {
  const firestore = requireDb();
  const wishRef = doc(collection(firestore, 'groups', groupId, 'wishes'));
  const batch = writeBatch(firestore);

  batch.set(wishRef, {
    recipientUid: draft.recipientUid,
    createdByUid: draft.createdByUid,
    audience: 'group',
    title: draft.title.trim(),
    description: draft.description,
    category: draft.category,
    url: draft.url,
    imageUrl: draft.imageUrl,
    storeName: draft.storeName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(firestore, 'groups', groupId, 'wishes', wishRef.id, 'private', 'state'), {
    recipientUid: draft.recipientUid,
    status: 'available',
    isSurprise: draft.createdByUid !== draft.recipientUid,
    priceCents: draft.priceCents,
    reservedByUid: null,
    buyers: [],
    openForMoreCollaborators: false,
    maxCollaborators: null,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  return wishRef.id;
}

const stateRef = (firestore: Firestore, groupId: string, wishId: string) =>
  doc(firestore, 'groups', groupId, 'wishes', wishId, 'private', 'state');

export async function reserveWish(input: {
  groupId: string;
  wishId: string;
  uid: string;
  alias: string;
  amountCents: number | null;
  openForMoreCollaborators: boolean;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wishId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.recipientUid === input.uid) throw new AppError('unavailable');
    if (state.status !== 'available') throw new AppError('collision');
    // Idempotence: a double tap must not duplicate the buyer.
    if (state.buyers.some((buyer) => buyer.uid === input.uid)) return;

    const buyer: Buyer = {
      uid: input.uid,
      alias: nextAlias(state.buyers),
      amountCents: input.amountCents,
      paid: false,
    };
    tx.update(ref, {
      status: 'reserved',
      reservedByUid: input.uid,
      buyers: [buyer],
      openForMoreCollaborators: input.openForMoreCollaborators,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function joinWish(input: {
  groupId: string;
  wishId: string;
  uid: string;
  amountCents: number | null;
  maxCollaborators: number | null;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wishId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.recipientUid === input.uid) throw new AppError('unavailable');
    if (state.status !== 'reserved') throw new AppError('collision');
    if (state.buyers.some((buyer) => buyer.uid === input.uid)) return;
    const max = input.maxCollaborators ?? state.maxCollaborators;
    if (max !== null && state.buyers.length >= max) throw new AppError('collision');

    const buyer: Buyer = {
      uid: input.uid,
      alias: nextAlias(state.buyers),
      amountCents: input.amountCents,
      paid: false,
    };
    tx.update(ref, { buyers: [...state.buyers, buyer], updatedAt: serverTimestamp() });
  });
}

export async function setBuyerAmount(input: {
  groupId: string;
  wishId: string;
  uid: string;
  amountCents: number | null;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wishId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    const buyers = state.buyers.map((buyer) =>
      buyer.uid === input.uid ? { ...buyer, amountCents: input.amountCents } : buyer,
    );
    tx.update(ref, { buyers, updatedAt: serverTimestamp() });
  });
}

export async function setBuyerPaid(input: {
  groupId: string;
  wishId: string;
  uid: string;
  paid: boolean;
}): Promise<void> {
  const firestore = requireDb();
  const ref = stateRef(firestore, input.groupId, input.wishId);
  await runTransaction(firestore, async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    const buyers = state.buyers.map((buyer) =>
      buyer.uid === input.uid ? { ...buyer, paid: input.paid } : buyer,
    );
    tx.update(ref, { buyers, updatedAt: serverTimestamp() });
  });
}

export async function confirmBought(input: { groupId: string; wishId: string; uid: string }): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wishId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status !== 'reserved') throw new AppError('collision');
    if (!state.buyers.some((buyer) => buyer.uid === input.uid)) throw new AppError('unavailable');
    tx.update(ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: input.uid,
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function releaseWish(input: { groupId: string; wishId: string }): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wishId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    tx.update(ref, {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function updateWishDetails(
  groupId: string,
  wishId: string,
  patch: Partial<Pick<WishPublic, 'title' | 'description' | 'category' | 'url' | 'imageUrl' | 'storeName'>>,
): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'groups', groupId, 'wishes', wishId), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteWish(groupId: string, wishId: string): Promise<void> {
  const firestore = requireDb();
  await deleteDoc(doc(firestore, 'groups', groupId, 'wishes', wishId, 'private', 'state')).catch(
    () => undefined,
  );
  await deleteDoc(doc(firestore, 'groups', groupId, 'wishes', wishId));
}
