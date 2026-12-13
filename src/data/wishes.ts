import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';
import { isSurpriseWish, nextAlias, normalizePriority, wishDocPath } from '../lib/wishes';
import { wishImagePath } from './wishImages';
import type { Buyer, Wish, WishPrivate, WishPublic } from '../lib/wishes';
import { AppError } from './groups';

/**
 * Wish access layer.
 *
 * The recipient's blindness is enforced in two places and both matter:
 *   - Firestore rules deny the recipient a surprise outright, and deny them the `private/state`
 *     of anything;
 *   - here, a failed state read is treated as "no state", never as an error, so the recipient's
 *     UI simply has nothing to hide.
 *
 * Two storage shapes, and the split is not cosmetic (`src/lib/wishes.ts: wishDocPath`):
 *
 *   groups/{gid}/wishes/{id}                              a line in your own list
 *   groups/{gid}/recipientWishes/{rid}/surprises/{id}      a surprise in somebody else's
 *
 * Firestore fails a whole *query* when one candidate document is denied, so "everybody in the group
 * except the recipient" cannot be a field of a collection the recipient lists. The recipient never
 * queries the second path, which is what makes the promise real rather than cosmetic.
 */

const MAX_WATCHED_WISHES = 80;

/**
 * A live wish list. The public faces come from one listener per source — the group's `wishes` plus
 * one bucket of surprises per *other* member — and the buyer space of each wish is a separate
 * document (per-document rules cannot be checked on a collection query), so it is opened on demand:
 * the cards call `watch` when they scroll into view.
 */
export type WishFeed = {
  watch: (wishId: string) => void;
  unsubscribe: () => void;
};

export type WishDraft = {
  title: string;
  description: string | null;
  category: string | null;
  url: string | null;
  imageUrl: string | null;
  storeName: string | null;
  priceCents: number | null;
  /** 1..5, or null when the person did not rank it. */
  priority: number | null;
  recipientUid: string;
  createdByUid: string;
};

/** The three fields needed to say where a wish lives. */
export type WishRef = Pick<Wish, 'id' | 'recipientUid' | 'createdByUid'>;

function requireDb(): Firestore {
  if (!db) throw new AppError('unavailable');
  return db;
}

const faceRef = (firestore: Firestore, groupId: string, wish: WishRef) =>
  doc(firestore, wishDocPath(groupId, wish));

const stateRef = (firestore: Firestore, groupId: string, wish: WishRef) =>
  doc(firestore, `${wishDocPath(groupId, wish)}/private/state`);

export function subscribeWishes(
  groupId: string,
  scope: { viewerUid: string; memberUids: string[] },
  onChange: (wishes: Wish[]) => void,
  options: { eager?: boolean } = {},
): WishFeed {
  if (!db) return { unsubscribe: () => undefined, watch: () => undefined };
  const firestore = db;
  // Eager is for groups with a gift cap or a budget: those totals are counted over every
  // wish (see `needsEveryWishState`), so a card that has not scrolled in yet must still have
  // its state. Everywhere else the listener is opened when the card approaches the screen.
  const eager = options.eager === true;
  let warned = false;

  /** One map per source path, so a snapshot of one bucket cannot prune another. */
  const sources = new Map<string, Map<string, WishPublic>>();
  /** id → document path, needed to build the buyer-space reference. */
  const paths = new Map<string, string>();
  const states = new Map<string, WishPrivate | null>();
  const stateUnsubs = new Map<string, () => void>();
  const requested = new Set<string>();

  const emit = () => {
    const merged = new Map<string, WishPublic>();
    for (const bucket of sources.values()) for (const [id, face] of bucket) merged.set(id, face);
    const list: Wish[] = [...merged.values()]
      .map((face) => ({ ...face, state: states.get(face.id) ?? null }))
      .sort((a, b) => a.title.localeCompare(b.title));
    onChange(list);
  };

  const watch = (wishId: string) => {
    requested.add(wishId);
    if (stateUnsubs.has(wishId)) return;
    const path = paths.get(wishId);
    if (!path) return;
    const unsubscribe = onSnapshot(
      doc(firestore, `${path}/private/state`),
      (snapshot) => {
        states.set(wishId, snapshot.exists() ? (snapshot.data() as WishPrivate) : null);
        emit();
      },
      () => {
        // Permission denied is the expected answer for the recipient of a wish: not an error.
        states.set(wishId, null);
        emit();
      },
    );
    stateUnsubs.set(wishId, unsubscribe);
  };

  /** After any source changes: drop what is gone, keep what is requested, redraw once. */
  const reconcile = () => {
    const alive = new Set<string>();
    for (const bucket of sources.values()) {
      for (const [id, face] of bucket) {
        alive.add(id);
        paths.set(id, wishDocPath(groupId, face));
      }
    }
    for (const id of [...paths.keys()]) {
      if (alive.has(id)) continue;
      paths.delete(id);
      states.delete(id);
      requested.delete(id);
      stateUnsubs.get(id)?.();
      stateUnsubs.delete(id);
    }
    // Everything, when a cap or a budget is in force: those totals are counted over every wish,
    // so a card below the fold must not look like it does not exist.
    if (eager) for (const id of alive) requested.add(id);
    for (const id of [...requested]) watch(id);
    emit();
  };

  const listen = (path: string, label: string, required: boolean) =>
    onSnapshot(
      collection(firestore, path),
      (snapshot) => {
        const bucket = new Map<string, WishPublic>();
        for (const entry of snapshot.docs) {
          const raw = entry.data() as Omit<WishPublic, 'id'>;
          // Documents written before priority existed carry no field at all; the UI treats
          // `null` as "not ranked", so the missing value has to become null here, once.
          bucket.set(entry.id, { id: entry.id, ...raw, priority: normalizePriority(raw.priority) });
        }
        if (!eager && !warned && snapshot.size > MAX_WATCHED_WISHES) {
          warned = true;
          console.warn(`[wishes] ${snapshot.size} in ${label}; the buyer space is watched only on screen`);
        }
        sources.set(path, bucket);
        reconcile();
      },
      (error) => {
        // A denied surprises bucket must not empty the board: only the main list is required.
        console.warn(`[wishes] ${label} denied`, error.code);
        if (!required) {
          sources.set(path, new Map());
          reconcile();
          return;
        }
        onChange([]);
      },
    );

  const unsubs: (() => void)[] = [listen(`groups/${groupId}/wishes`, 'wishes', true)];
  for (const recipientUid of scope.memberUids) {
    // The viewer's own bucket is never opened: it is theirs to fill, not to read, and asking for it
    // is the one query the rules answer with a denial.
    if (recipientUid === scope.viewerUid) continue;
    unsubs.push(
      listen(`groups/${groupId}/recipientWishes/${recipientUid}/surprises`, `surprises/${recipientUid}`, false),
    );
  }

  return {
    watch,
    unsubscribe: () => {
      for (const unsubscribe of unsubs) unsubscribe();
      for (const unsubscribe of stateUnsubs.values()) unsubscribe();
      stateUnsubs.clear();
      requested.clear();
      paths.clear();
      sources.clear();
    },
  };
}

/**
 * Creates the public face and its private state in one batch — under `recipientWishes/{rid}/
 * surprises` when somebody else wrote it, so the person it is for never receives it.
 */
export async function createWish(groupId: string, draft: WishDraft): Promise<string> {
  const firestore = requireDb();
  const surprise = isSurpriseWish(draft);
  const wishRef = surprise
    ? doc(collection(firestore, 'groups', groupId, 'recipientWishes', draft.recipientUid, 'surprises'))
    : doc(collection(firestore, 'groups', groupId, 'wishes'));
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
    // Normalised here, not trusted from the caller: the rules validate the range too, and a value
    // outside it would be a form the server rejects.
    priority: normalizePriority(draft.priority),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(firestore, `${wishRef.path}/private/state`), {
    recipientUid: draft.recipientUid,
    status: 'available',
    isSurprise: surprise,
    priceCents: draft.priceCents,
    reservedByUid: null,
    buyers: [],
    // Rules v2 cannot map over a list of maps, so "one of the buyers" needs a parallel list
    // of uids. The rules refuse a state without it, and every write below keeps it in step.
    buyerUids: [],
    openForMoreCollaborators: false,
    maxCollaborators: null,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  return wishRef.id;
}

/**
 * Whether this deployment's ruleset knows the surprise path yet.
 *
 * The client and the ruleset ship separately (`firebase deploy --only firestore:rules` is not part
 * of the site deploy), and while they disagree every surprise write is answered with
 * `permission-denied` — which the person reads as "the app is broken". A single *read* of an empty
 * bucket settles it before the form offers the option: a ruleset without the path denies that query,
 * one with it answers "no documents".
 */
export async function canCreateSurprises(groupId: string, probeRecipientUid: string): Promise<boolean> {
  if (!db) return false;
  try {
    await getDocs(collection(db, 'groups', groupId, 'recipientWishes', probeRecipientUid, 'surprises'));
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'permission-denied') return false;
    // Anything else (offline, quota) is not a verdict about the rules; do not take the feature away.
    return true;
  }
}

export async function reserveWish(input: {
  groupId: string;
  wish: WishRef;
  uid: string;
  alias: string;
  amountCents: number | null;
  openForMoreCollaborators: boolean;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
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
      buyerUids: [buyer.uid],
      openForMoreCollaborators: input.openForMoreCollaborators,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function joinWish(input: {
  groupId: string;
  wish: WishRef;
  uid: string;
  amountCents: number | null;
  maxCollaborators: number | null;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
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
    const buyers = [...state.buyers, buyer];
    tx.update(ref, { buyers, buyerUids: buyers.map((entry) => entry.uid), updatedAt: serverTimestamp() });
  });
}

export async function setBuyerAmount(input: {
  groupId: string;
  wish: WishRef;
  uid: string;
  amountCents: number | null;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    const buyers = state.buyers.map((buyer) =>
      buyer.uid === input.uid ? { ...buyer, amountCents: input.amountCents } : buyer,
    );
    tx.update(ref, { buyers, buyerUids: buyers.map((entry) => entry.uid), updatedAt: serverTimestamp() });
  });
}

export async function setBuyerPaid(input: {
  groupId: string;
  wish: WishRef;
  uid: string;
  paid: boolean;
}): Promise<void> {
  const firestore = requireDb();
  const ref = stateRef(firestore, input.groupId, input.wish);
  await runTransaction(firestore, async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    const buyers = state.buyers.map((buyer) =>
      buyer.uid === input.uid ? { ...buyer, paid: input.paid } : buyer,
    );
    tx.update(ref, { buyers, buyerUids: buyers.map((entry) => entry.uid), updatedAt: serverTimestamp() });
  });
}

export async function confirmBought(input: { groupId: string; wish: WishRef; uid: string }): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status !== 'reserved') throw new AppError('collision');
    if (!state.buyers.some((buyer) => buyer.uid === input.uid)) throw new AppError('unavailable');
    // The buyers of a gift do not change when it is marked bought: the rules pin the array
    // so that confirming cannot empty somebody else's row on the way. The uid mirror is
    // rewritten anyway, which is also what upgrades a document written before it existed.
    tx.update(ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: input.uid,
      openForMoreCollaborators: false,
      buyerUids: state.buyers.map((buyer) => buyer.uid),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function releaseWish(input: { groupId: string; wish: WishRef }): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    tx.update(ref, {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function updateWishDetails(
  groupId: string,
  wish: WishRef,
  patch: Partial<Pick<WishPublic, 'title' | 'description' | 'category' | 'url' | 'imageUrl' | 'storeName' | 'priority'>>,
): Promise<void> {
  const firestore = requireDb();
  await updateDoc(faceRef(firestore, groupId, wish), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

/** The price, on its own path: the same document the rules branch guards with a one-field whitelist. */
export async function updateWishPrice(input: {
  groupId: string;
  wish: WishRef;
  priceCents: number | null;
}): Promise<void> {
  const firestore = requireDb();
  await updateDoc(stateRef(firestore, input.groupId, input.wish), {
    priceCents: input.priceCents,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteWish(groupId: string, wish: WishRef): Promise<void> {
  const firestore = requireDb();
  // One batch, so a failure cannot leave half a wish behind: the old code ignored a failed
  // delete of the buyer space and went on to remove the face, orphaning the former. The photo
  // goes in the same batch: Firestore does not cascade a subcollection, so leaving it out would
  // keep a few hundred kilobytes nobody can reach.
  const batch = writeBatch(firestore);
  batch.delete(stateRef(firestore, groupId, wish));
  batch.delete(doc(firestore, wishImagePath(groupId, wish)));
  batch.delete(faceRef(firestore, groupId, wish));
  await batch.commit();
}
