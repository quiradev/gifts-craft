import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { Firestore, Query, QuerySnapshot, Transaction } from 'firebase/firestore';
import { db } from '../firebase';
import { isSurpriseWish, nextAlias, normalizePriority, wishDocPath } from '../lib/wishes';
import { wishImagePath } from './wishImages';
import type { Buyer, Wish, WishPrivate, WishPublic } from '../lib/wishes';
import { ledgerDeltas } from '../lib/finance';
import type { LedgerBuyer } from '../lib/finance';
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
  /**
   * Present only when the item is an **idea**: the people who may read it (author included). Its
   * presence is what picks the `ideas` path — a wish with no viewers is a surprise, as always.
   */
  viewerUids?: string[] | null;
};

/** The fields needed to say where a wish lives. `type` decides `ideas` vs `surprises` vs `wishes`. */
export type WishRef = Pick<Wish, 'id' | 'recipientUid' | 'createdByUid' | 'type'>;

function requireDb(): Firestore {
  if (!db) throw new AppError('unavailable');
  return db;
}

const faceRef = (firestore: Firestore, groupId: string, wish: WishRef) =>
  doc(firestore, wishDocPath(groupId, wish));

const stateRef = (firestore: Firestore, groupId: string, wish: WishRef) =>
  doc(firestore, `${wishDocPath(groupId, wish)}/private/state`);

function nextFinancialRevision(state: WishPrivate): number {
  const revision = Number.isSafeInteger(state.revision) && (state.revision ?? -1) >= 0 ? state.revision! : 0;
  if (revision >= Number.MAX_SAFE_INTEGER - 1) throw new AppError('unavailable');
  return revision + 1;
}

function requireValidCents(value: number | null): void {
  if (value !== null && (!Number.isSafeInteger(value) || value < 0)) throw new AppError('collision');
}

function recordFinancialTransition(input: {
  tx: Transaction;
  firestore: Firestore;
  groupId: string;
  wish: WishRef;
  actorUid: string;
  revision: number;
  from: WishPrivate;
  toStatus: WishPrivate['status'];
  toBuyers: Buyer[];
  reason?: string | null;
}): void {
  const deltas = ledgerDeltas({
    fromStatus: input.from.status,
    toStatus: input.toStatus,
    fromPriceCents: input.from.priceCents ?? null,
    toPriceCents: input.from.priceCents ?? null,
    fromBuyers: (input.from.buyers ?? []) as LedgerBuyer[],
    toBuyers: input.toBuyers as LedgerBuyer[],
  });
  for (const delta of deltas) {
    if (delta.deltaBoughtCents === 0 && delta.deltaReservedCents === 0 && input.from.status === input.toStatus) continue;
    const eventId = `${input.wish.id}_${input.revision}`;
    input.tx.set(doc(input.firestore, 'groups', input.groupId, 'ledger', delta.buyerUid, 'events', eventId), {
      wishId: input.wish.id,
      recipientUid: input.wish.recipientUid,
      isSurprise: isSurpriseWish(input.wish),
      revision: input.revision,
      buyerUid: delta.buyerUid,
      actorUid: input.actorUid,
      fromStatus: input.from.status,
      toStatus: input.toStatus,
      amountCents: delta.amountCents,
      deltaBoughtCents: delta.deltaBoughtCents,
      deltaReservedCents: delta.deltaReservedCents,
      reason: input.reason ?? null,
      createdAt: serverTimestamp(),
    });
  }
}

export function subscribeWishes(
  groupId: string,
  scope: { viewerUid: string; memberUids: string[] },
  onChange: (wishes: Wish[]) => void,
  options: { eager?: boolean; onError?: (code: string) => void } = {},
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
      (error) => {
        // Permission denied is the expected answer for the recipient of a wish: not an error.
        if ((error as { code?: string }).code !== 'permission-denied') {
          options.onError?.((error as { code?: string }).code ?? 'unknown');
        }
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

  const listen = (source: Query, key: string, label: string, required: boolean) =>
    onSnapshot(
      source,
      (snapshot: QuerySnapshot) => {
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
        sources.set(key, bucket);
        reconcile();
      },
      (error) => {
        // A denied surprises bucket must not empty the board: only the main list is required.
        console.warn(`[wishes] ${label} denied`, error.code);
        if (!required) {
          if (error.code !== 'permission-denied') options.onError?.(error.code);
          sources.set(key, new Map());
          reconcile();
          return;
        }
        options.onError?.(error.code);
        onChange([]);
      },
    );

  const unsubs: (() => void)[] = [
    listen(collection(firestore, 'groups', groupId, 'wishes'), 'wishes', 'wishes', true),
  ];
  for (const recipientUid of scope.memberUids) {
    // The viewer's own bucket is not queried: it is theirs to fill, not to read, and asking for it
    // is the one query the rules deny. Both routes under somebody else's recipient are read:
    // - `surprises` — the group's surprises, everyone but the recipient;
    // - `ideas` — the proposals whose `viewerUids` name this viewer, which is the one filter
    //   Firestore can prove from a document's own fields (the rules answer exactly this query).
    if (recipientUid === scope.viewerUid) continue;
    unsubs.push(
      listen(
        collection(firestore, 'groups', groupId, 'recipientWishes', recipientUid, 'surprises'),
        `surprises/${recipientUid}`,
        `surprises/${recipientUid}`,
        false,
      ),
    );
    unsubs.push(
      listen(
        query(
          collection(firestore, 'groups', groupId, 'recipientWishes', recipientUid, 'ideas'),
          where('viewerUids', 'array-contains', scope.viewerUid),
        ),
        `ideas/${recipientUid}`,
        `ideas/${recipientUid}`,
        false,
      ),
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
  const idea = Array.isArray(draft.viewerUids);
  const surprise = isSurpriseWish(draft);
  const wishRef = idea
    ? doc(collection(firestore, 'groups', groupId, 'recipientWishes', draft.recipientUid, 'ideas'))
    : surprise
      ? doc(collection(firestore, 'groups', groupId, 'recipientWishes', draft.recipientUid, 'surprises'))
      : doc(collection(firestore, 'groups', groupId, 'wishes'));
  const batch = writeBatch(firestore);

  batch.set(wishRef, {
    recipientUid: draft.recipientUid,
    createdByUid: draft.createdByUid,
    // An idea is a surprise seen by a named few: the recipient stays out of it, exactly as on the
    // surprise path. `viewerUids` is only written where the path allows it.
    ...(idea ? { audience: 'buyers', type: 'idea', viewerUids: draft.viewerUids } : { audience: 'group' }),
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

  // An idea has no buyer space: it is a proposal nobody can reserve. Publishing it to the group
  // (`moveWishVisibility`) is what gives it a state document, with a price and buyers like any
  // other present.
  if (!idea) {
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
      revision: 0,
      boughtAt: null,
      boughtByUid: null,
      updatedAt: serverTimestamp(),
    });
  }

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
  requireValidCents(input.amountCents);
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.recipientUid === input.uid) throw new AppError('unavailable');
    // A retry after the first commit is a no-op, not a collision.
    if (state.status === 'reserved' && state.buyers.some((buyer) => buyer.uid === input.uid)) return;
    if (state.status !== 'available') throw new AppError('collision');

    const buyer: Buyer = {
      uid: input.uid,
      alias: nextAlias(state.buyers),
      amountCents: input.amountCents,
      paid: false,
    };
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.uid,
      revision, from: state, toStatus: 'reserved', toBuyers: [buyer],
    });
    tx.update(ref, {
      status: 'reserved',
      reservedByUid: input.uid,
      buyers: [buyer],
      buyerUids: [buyer.uid],
      openForMoreCollaborators: input.openForMoreCollaborators,
      revision,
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
  requireValidCents(input.amountCents);
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.recipientUid === input.uid) throw new AppError('unavailable');
    if (state.status !== 'reserved') throw new AppError('collision');
    if (state.buyers.some((buyer) => buyer.uid === input.uid)) return;
    // Three different refusals, three different sentences. Collapsing them into one error was
    // what told a third person "somebody got there first" when the truth was that the group's
    // limit is two, and nobody could tell what to do about it.
    if (!state.openForMoreCollaborators) throw new AppError('closed');
    const max = input.maxCollaborators ?? state.maxCollaborators;
    if (max !== null && state.buyers.length >= max) throw new AppError('full');

    const buyer: Buyer = {
      uid: input.uid,
      alias: nextAlias(state.buyers),
      amountCents: input.amountCents,
      paid: false,
    };
    const buyers = [...state.buyers, buyer];
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.uid,
      revision, from: state, toStatus: 'reserved', toBuyers: buyers,
    });
    tx.update(ref, { buyers, buyerUids: buyers.map((entry) => entry.uid), revision, updatedAt: serverTimestamp() });
  });
}

export async function setBuyerAmount(input: {
  groupId: string;
  wish: WishRef;
  uid: string;
  amountCents: number | null;
}): Promise<void> {
  requireValidCents(input.amountCents);
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    const currentBuyer = state.buyers.find((buyer) => buyer.uid === input.uid);
    if (!currentBuyer) throw new AppError('unavailable');
    if (currentBuyer.amountCents === input.amountCents) return;
    const buyers = state.buyers.map((buyer) =>
      buyer.uid === input.uid ? { ...buyer, amountCents: input.amountCents } : buyer,
    );
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.uid,
      revision, from: state, toStatus: state.status, toBuyers: buyers,
    });
    tx.update(ref, { buyers, buyerUids: buyers.map((entry) => entry.uid), revision, updatedAt: serverTimestamp() });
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
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.uid,
      revision, from: state, toStatus: state.status, toBuyers: buyers,
    });
    tx.update(ref, { buyers, buyerUids: buyers.map((entry) => entry.uid), revision, updatedAt: serverTimestamp() });
  });
}

export async function confirmBought(input: { groupId: string; wish: WishRef; uid: string }): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status === 'bought' && state.boughtByUid === input.uid) return;
    if (state.status !== 'reserved') throw new AppError('collision');
    if (!state.buyers.some((buyer) => buyer.uid === input.uid)) throw new AppError('unavailable');
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.uid,
      revision, from: state, toStatus: 'bought', toBuyers: state.buyers,
    });
    // The buyers of a gift do not change when it is marked bought: the rules pin the array
    // so that confirming cannot empty somebody else's row on the way. The uid mirror is
    // rewritten anyway, which is also what upgrades a document written before it existed.
    tx.update(ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: input.uid,
      openForMoreCollaborators: false,
      buyerUids: state.buyers.map((buyer) => buyer.uid),
      revision,
      updatedAt: serverTimestamp(),
    });
  });
}

/**
 * Undoes a purchase: `bought` back to `reserved`, with the same buyers and the same amounts.
 * The state document keeps every field the reservation had; only the purchase stamp goes away,
 * so the item shows up again as reserved and can be marked bought once more.
 */
export async function reopenPurchase(input: {
  groupId: string;
  wish: WishRef;
  actorUid: string;
  isAdmin: boolean;
  reason?: string | null;
}): Promise<void> {
  if (input.isAdmin && !input.reason?.trim()) throw new AppError('collision', 'reason required');
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status !== 'bought') throw new AppError('collision');
    if (!input.isAdmin && state.boughtByUid !== input.actorUid) throw new AppError('unavailable');
    if (input.isAdmin && state.boughtByUid !== input.actorUid && !input.reason?.trim()) throw new AppError('collision');
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.actorUid,
      revision, from: state, toStatus: 'reserved', toBuyers: state.buyers,
      reason: input.reason?.trim() || null,
    });
    tx.update(ref, {
      status: 'reserved',
      boughtAt: null,
      boughtByUid: null,
      openForMoreCollaborators: false,
      revision,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function releaseWish(input: { groupId: string; wish: WishRef; actorUid: string; isAdmin: boolean }): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status === 'available') return;
    if (state.status !== 'reserved') throw new AppError('collision');
    if (!input.isAdmin && state.reservedByUid !== input.actorUid) throw new AppError('unavailable');
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.actorUid,
      revision, from: state, toStatus: 'available', toBuyers: [],
    });
    tx.update(ref, {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      boughtAt: null,
      boughtByUid: null,
      revision,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function updateWishDetails(
  groupId: string,
  wish: WishRef,
  patch: Partial<
    Pick<WishPublic, 'title' | 'description' | 'category' | 'url' | 'imageUrl' | 'storeName' | 'priority' | 'viewerUids'>
  >,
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

/** How an item's audience changes: it moves between the two routes under the recipient. */
export type VisibilityTarget = { kind: 'surprise' } | { kind: 'idea'; viewerUids: string[] };

/**
 * Changes **who may read an item** by moving the document, never by flipping a flag.
 *
 * Three choices in the form, two routes in storage, and the missing one is the point: an item is
 * either a surprise the whole group sees (minus the recipient, which the route guarantees) or an
 * idea only its author and the people they named may read. There is no third route in which the
 * *recipient* is left out by a field — that would break their listing the moment the query touched
 * a document they cannot read (`src/lib/wishes.ts`, the comment above `wishDocPath`).
 *
 * The move is one batch: the face and its buyer space are written at the target, the source face,
 * its state and its photo are removed. `createdAt` and `createdByUid` travel with the copy, so the
 * item keeps its author and its age. Moving is the author's call and only while nothing has been
 * bought: the target path's create rule is the one that accepts a fresh state (`available`, no
 * buyers), so an item that already has people on it cannot change class behind their backs.
 */
export async function moveWishVisibility(input: {
  groupId: string;
  wish: Wish;
  target: VisibilityTarget;
}): Promise<WishRef> {
  const firestore = requireDb();
  const { groupId, wish, target } = input;
  const type = target.kind === 'idea' ? 'idea' : undefined;
  const ref: WishRef = {
    id: wish.id,
    recipientUid: wish.recipientUid,
    createdByUid: wish.createdByUid,
    type,
  };
  const sourcePath = wishDocPath(groupId, wish);
  const targetPath = wishDocPath(groupId, ref);

  // Same route: only the list of viewers changes, and that is a field write the author owns.
  if (sourcePath === targetPath) {
    await updateDoc(doc(firestore, sourcePath), {
      ...(target.kind === 'idea' ? { viewerUids: target.viewerUids } : {}),
      updatedAt: serverTimestamp(),
    });
    return ref;
  }

  const sourceRef = doc(firestore, sourcePath);
  const sourceState = doc(firestore, `${sourcePath}/private/state`);
  const [faceSnap, stateSnap] = await Promise.all([getDoc(sourceRef), getDoc(sourceState)]);
  if (!faceSnap.exists()) throw new AppError('unavailable');

  // The raw data, so the server timestamps stay server timestamps; the class fields are rebuilt.
  const { type: _type, viewerUids: _viewers, updatedAt: _updated, ...face } = faceSnap.data();

  const batch = writeBatch(firestore);
  batch.set(doc(firestore, targetPath), {
    ...face,
    audience: 'buyers',
    ...(target.kind === 'idea' ? { type: 'idea', viewerUids: target.viewerUids } : {}),
    updatedAt: serverTimestamp(),
  });
  // A surprise needs a buyer space; an idea must not have one. Moving to `surprises` therefore
  // carries the old state when there is one and seeds an empty one when there is not (an idea
  // never had a price or a buyer), and moving to `ideas` removes it with the rest of the source.
  if (target.kind === 'surprise') {
    batch.set(
      doc(firestore, `${targetPath}/private/state`),
      stateSnap.exists()
        ? stateSnap.data()
        : {
            recipientUid: wish.recipientUid,
            status: 'available',
            isSurprise: true,
            priceCents: null,
            reservedByUid: null,
            buyers: [],
            buyerUids: [],
            openForMoreCollaborators: false,
            maxCollaborators: null,
            revision: 0,
            boughtAt: null,
            boughtByUid: null,
            updatedAt: serverTimestamp(),
          },
    );
  }
  batch.delete(sourceState);
  batch.delete(doc(firestore, wishImagePath(groupId, wish)));
  batch.delete(sourceRef);
  await batch.commit();
  return ref;
}
