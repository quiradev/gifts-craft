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
import { ledgerDeltas, rescaleShares } from '../lib/finance';
import type { LedgerBuyer } from '../lib/finance';
import { AppError } from './groups';
import { hiddenDelta, hiddenRef } from './hiddenWishes';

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

/**
 * Lee la cara privada de una lista de deseos, ignorando las que las reglas no dejen leer.
 * Sirve para que el gestor que abre su propio turno en Reyes pueda construir su lista de
 * regalos: las reglas le permiten leer su propio `private/state` solo mientras es el abridor
 * activo de una ceremonia de Reyes.
 */
export async function fetchWishStates(
  groupId: string,
  wishIds: readonly string[],
): Promise<Map<string, WishPrivate>> {
  const out = new Map<string, WishPrivate>();
  if (!db) return out;
  const firestore = db;
  await Promise.all(
    wishIds.map(async (id) => {
      try {
        const snapshot = await getDoc(
          doc(firestore, 'groups', groupId, 'wishes', id, 'private', 'state'),
        );
        if (snapshot.exists()) out.set(id, snapshot.data() as WishPrivate);
      } catch {
        /* no legible: se queda fuera */
      }
    }),
  );
  return out;
}

export function subscribeWishes(
  groupId: string,
  scope: {
    viewerUid: string;
    memberUids: string[];
    /**
     * Recipients whose lists the draw gate allows, or absent outside draw groups. When present
     * the queries carry `where('recipientUid','==', …)` because Firestore cannot prove a
     * data-dependent read rule on an unconstrained list (rules are not filters).
     */
    listRecipients?: string[];
  },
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

  const gatedRecipients = scope.listRecipients ? [...new Set(scope.listRecipients)] : null;
  const otherRecipients = (
    gatedRecipients ?? scope.memberUids
  ).filter((recipientUid) => recipientUid !== scope.viewerUid);

  const unsubs: (() => void)[] = [];
  if (gatedRecipients) {
    for (const recipientUid of gatedRecipients) {
      unsubs.push(
        listen(
          query(
            collection(firestore, 'groups', groupId, 'wishes'),
            where('recipientUid', '==', recipientUid),
          ),
          `wishes/${recipientUid}`,
          `wishes/${recipientUid}`,
          true,
        ),
      );
    }
  } else {
    unsubs.push(
      listen(collection(firestore, 'groups', groupId, 'wishes'), 'wishes', 'wishes', true),
    );
  }
  // Ideas propias restringidas: viven en el bucket de su propia lista (recipient == autor) y se
  // consultan por autor + viewerUids para que la regla sea demostrable.
  unsubs.push(
    listen(
      query(
        collection(firestore, 'groups', groupId, 'recipientWishes', scope.viewerUid, 'ideas'),
        where('viewerUids', 'array-contains', scope.viewerUid),
        where('createdByUid', '==', scope.viewerUid),
      ),
      `ideas/${scope.viewerUid}`,
      `ideas/${scope.viewerUid}`,
      false,
    ),
  );
  for (const recipientUid of otherRecipients) {
    // The viewer's own bucket is not queried: it is theirs to fill, not to read, and asking for it
    // is the one query the rules deny. Both routes under somebody else's recipient are read:
    // - `surprises` — the group's surprises, everyone but the recipient;
    // - `ideas` — the proposals whose `viewerUids` name this viewer, which is the one filter
    //   Firestore can prove from a document's own fields (the rules answer exactly this query).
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

  // What the recipient *cannot* see, counted where they can read it. A surprise and an idea are
  // both denied to the person they are for — that is the whole point — so the only thing that
  // crosses that wall is a number: `groups/{gid}/hidden/{uid}` says how many are hidden, and their
  // list draws one card with it (owner, 2026-12-17). It rides this same batch, so a half-written
  // surprise cannot leave the count lying. (It is its own document and not a field on the member
  // record because the members block of the rules is already at Firestore's expression ceiling;
  // see `TASKS.md` T83.)
  if ((surprise || idea) && draft.recipientUid !== draft.createdByUid) {
    batch.set(hiddenRef(groupId, draft.recipientUid), hiddenDelta(1), { merge: true });
  }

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
  /** Lo que este comprador ha puesto de verdad; ausente deja la parte como estaba. */
  amountCents?: number | null;
  /**
   * Quién firma la confirmación. Ausente: el propio comprador (`uid`), que declara haber pagado
   * su parte. El acreedor (`paidByUid`) puede usarlo para marcar saldada la deuda de otro
   * comprador cuando recibe el dinero.
   */
  actorUid?: string;
}): Promise<void> {
  if (input.amountCents !== undefined) requireValidCents(input.amountCents);
  const actorUid = input.actorUid ?? input.uid;
  const firestore = requireDb();
  const ref = stateRef(firestore, input.groupId, input.wish);
  await runTransaction(firestore, async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    // Paid only exists once the gift is bought: before that there is nothing to have paid.
    if (state.status !== 'bought') throw new AppError('collision');
    if (!state.buyers.some((buyer) => buyer.uid === input.uid)) throw new AppError('unavailable');
    if (actorUid !== input.uid) {
      // Only the creditor may settle somebody else's row, and only a buyer's row.
      const buyerUids = state.buyers.map((buyer) => buyer.uid);
      const declared = state.paidByUid ?? state.boughtByUid ?? null;
      const creditorUid = declared && buyerUids.includes(declared) ? declared : null;
      if (!creditorUid || actorUid !== creditorUid || input.uid === creditorUid) {
        throw new AppError('unavailable');
      }
    }
    const buyers = state.buyers.map((buyer) =>
      buyer.uid === input.uid
        ? {
            ...buyer,
            paid: input.paid,
            ...(input.amountCents !== undefined ? { amountCents: input.amountCents } : {}),
          }
        : buyer,
    );
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid,
      revision, from: state, toStatus: state.status, toBuyers: buyers,
    });
    tx.update(ref, { buyers, buyerUids: buyers.map((entry) => entry.uid), revision, updatedAt: serverTimestamp() });
  });
}

/**
 * Marks the gift as bought — and says what it really cost.
 *
 * `priceCents` is the total on the ticket, which is rarely the total that was planned: three people
 * reserved ten euros each for a present expected at thirty and it came to twenty-four. Writing the
 * real total alone would leave the rows at their old plan, so the quota would stay eaten by money
 * nobody spent; `rescaleShares` spreads the real total over the same people, in proportion to what
 * each had planned, and the quota that comes back is what `committedCentsFor` sees afterwards.
 *
 * Who may do it: **the payer, who must be one of the buyers** (owner, 2026-12-18). The person
 * who writes the real total is the person who put the money down, so they are the only one who
 * can declare it; an admin can undo a purchase afterwards but cannot close one they are not a
 * buyer of, because that would force them to type a price they are not allowed to see. With money
 * tracking on, a price is mandatory for everybody, including an admin: there is no "bought without
 * an amount" path. The rows stay the same people: a purchase never adds or removes a buyer.
 */
export async function confirmBought(input: {
  groupId: string;
  wish: WishRef;
  uid: string;
  /** The total on the ticket, or `null` to leave the price as the wish has it. */
  priceCents?: number | null;
  /** Quién puso el dinero: un comprador del regalo. Ausente: el que marca si es comprador. */
  payerUid?: string | null;
}): Promise<void> {
  requireValidCents(input.priceCents ?? null);
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status === 'bought') return;
    if (state.status !== 'reserved') throw new AppError('collision');
    const buyerUids = state.buyers.map((buyer) => buyer.uid);
    // The actor is the payer: the total they write is the money they put down. There is no
    // "someone else paid" path, so a buyer cannot close a purchase on a third party's behalf.
    if (!buyerUids.includes(input.uid)) throw new AppError('collision');
    const payer = input.payerUid ?? input.uid;
    if (payer !== input.uid || !buyerUids.includes(payer)) throw new AppError('collision');

    // Money tracking (and therefore the debt board) is on: a purchase is a number, not an
    // intention. With it off, the planned price can stand and nobody is inventing a total.
    const groupSnapshot = await tx.get(doc(firestore, 'groups', input.groupId));
    const moneyTracking = groupSnapshot.exists()
      && groupSnapshot.data().settings?.enableMoneyTracking === true;
    const hasPrice = input.priceCents !== undefined && input.priceCents !== null;
    const total = hasPrice ? input.priceCents : state.priceCents;
    if (moneyTracking && !hasPrice) throw new AppError('collision');
    if (moneyTracking && (!Number.isSafeInteger(total) || (total as number) < 0)) {
      throw new AppError('collision');
    }
    // A purchase never invents a price: without a total the rows keep whatever plan they had.
    const known = Number.isSafeInteger(total) && (total ?? -1) >= 0;
    const shares = known ? rescaleShares(total!, state.buyers.map((buyer) => buyer.amountCents)) : [];
    // A new purchase starts from the payer already settled (the money left their pocket) and
    // nobody else paid yet: `paid` is a confirmation after the gift is bought, and a previous
    // attempt (undone) must not carry over.
    const buyers = state.buyers.map((buyer, index) => ({
      ...buyer,
      paid: buyer.uid === payer,
      ...(known ? { amountCents: shares[index] ?? buyer.amountCents } : {}),
    }));
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.uid,
      revision, from: state, toStatus: 'bought', toBuyers: buyers,
    });
    // The buyers of a gift do not change when it is marked bought: the rules pin who is in it so
    // that confirming cannot empty somebody else's row on the way. What may change is what each
    // row owes, and the wish's price, because that is the number the ticket just settled.
    tx.update(ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: input.uid,
      paidByUid: payer,
      openForMoreCollaborators: false,
      priceCents: total,
      buyers,
      buyerUids: buyers.map((buyer) => buyer.uid),
      priceConfirmedByUid: hasPrice ? payer : null,
      revision,
      updatedAt: serverTimestamp(),
    });
  });
}


/**
 * Undoes a purchase: `bought` back to `reserved`, with the same buyers and the same amounts.
 * The state document keeps every field the reservation had; only the purchase stamp goes away,
 * so the item shows up again as reserved and can be marked bought once more.
 *
 * **Any buyer or admin** may undo it (owner, 2026-12-17): undoing is a correction, not a price
 * declaration, so the group does not wait for one person to be online to fix its own board. The
 * ledger records who undid it, which is what a written reason used to be for; restricting this to
 * owner and admins is the `strict` variant, declared as **T85** in `docs/TASKS.md`.
 */
export async function reopenPurchase(input: {
  groupId: string;
  wish: WishRef;
  actorUid: string;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status !== 'bought') throw new AppError('collision');
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.actorUid,
      revision, from: state, toStatus: 'reserved', toBuyers: state.buyers,
    });
    tx.update(ref, {
      status: 'reserved',
      boughtAt: null,
      boughtByUid: null,
      paidByUid: null,
      priceConfirmedByUid: null,
      openForMoreCollaborators: false,
      revision,
      updatedAt: serverTimestamp(),
    });
  });
}

/**
 * Walking out of a gift: **your row and only yours**.
 *
 * This used to be `releaseWish`, and what it "released" was the whole reservation: every buyer's
 * row, every amount, including the people who had just joined to pool the present. Somebody
 * stepping out for a minute to look at the thing got everybody removed (owner, 2026-12-17).
 *
 * The two shapes of the same action, and the difference is who is left:
 *   - rows remain  → the gift stays `reserved` for the others, and the reservation's authorship
 *     passes to the first one left if it was the leaver's;
 *   - nobody left  → the gift goes back to the list and everything about it is cleared, which is
 *     the old behaviour and the correct one *when you are the last*.
 *
 * It is reversible the same way it was done: the gift is still there, and `joinWish` puts you back
 * in it while it is open.
 */
export async function leaveWish(input: {
  groupId: string;
  wish: WishRef;
  actorUid: string;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status !== 'reserved') throw new AppError('collision');
    const remaining = state.buyers.filter((buyer) => buyer.uid !== input.actorUid);
    if (remaining.length === state.buyers.length) throw new AppError('unavailable');
    const revision = nextFinancialRevision(state);

    if (remaining.length === 0) {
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
      return;
    }

    // The reservation belongs to whoever opened it; when that one walks out it is handed to the
    // first row still standing, so a reservation never has an author who is not in it.
    const reservedByUid = state.reservedByUid === input.actorUid
      ? remaining[0]!.uid
      : state.reservedByUid;
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.actorUid,
      revision, from: state, toStatus: 'reserved', toBuyers: remaining,
    });
    tx.update(ref, {
      buyers: remaining,
      buyerUids: remaining.map((buyer) => buyer.uid),
      reservedByUid,
      revision,
      updatedAt: serverTimestamp(),
    });
  });
}

/**
 * Opens or closes a reservation that is already made — "solo yo" ↔ "con más gente", in both
 * directions. Closing it stops new people joining; it never removes the ones already in, which is
 * why this is not the same button as leaving. Only whoever made the reservation flips it.
 */
export async function setSharing(input: {
  groupId: string;
  wish: WishRef;
  actorUid: string;
  open: boolean;
}): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const ref = stateRef(firestore, input.groupId, input.wish);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const state = snapshot.data() as WishPrivate;
    if (state.status !== 'reserved') throw new AppError('collision');
    const mine = state.reservedByUid === input.actorUid
      || ((state.buyerUids ?? []).length === 0 && state.buyers[0]?.uid === input.actorUid);
    if (!mine) throw new AppError('unavailable');
    if (state.openForMoreCollaborators === input.open) return;
    const revision = nextFinancialRevision(state);
    recordFinancialTransition({
      tx, firestore, groupId: input.groupId, wish: input.wish, actorUid: input.actorUid,
      revision, from: state, toStatus: state.status, toBuyers: state.buyers,
    });
    tx.update(ref, {
      openForMoreCollaborators: input.open,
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
  const hidden = wish.type === 'idea' || isSurpriseWish(wish);
  // Los comentarios cuelgan del regalo y no se van solos con él. Un destinatario borrando su
  // propio deseo no puede leerlos (por diseño), así que la lectura puede negarse: se borra el
  // regalo igual y un comentario huérfano es inalcanzable.
  const comments = await getDocs(collection(firestore, `${wishDocPath(groupId, wish)}/comments`)).catch(
    () => null,
  );
  // One transaction, so a failure cannot leave half a wish behind: the old code ignored a failed
  // delete of the buyer space and went on to remove the face, orphaning the former. The photo goes
  // with it — Firestore does not cascade a subcollection, so leaving it out would keep a few
  // hundred kilobytes nobody can reach — and so does the hidden counter, which the item was part
  // of. It is a transaction and not a blind decrement because a surprise written before the
  // counter existed has no document to decrement, and that must not break deleting it.
  await runTransaction(firestore, async (tx) => {
    if (hidden) {
      const counter = hiddenRef(groupId, wish.recipientUid);
      const snapshot = await tx.get(counter);
      const count = snapshot.data()?.count;
      if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 1) {
        tx.set(counter, hiddenDelta(-1), { merge: true });
      }
    }
    for (const comment of comments?.docs ?? []) tx.delete(comment.ref);
    tx.delete(stateRef(firestore, groupId, wish));
    tx.delete(doc(firestore, wishImagePath(groupId, wish)));
    tx.delete(faceRef(firestore, groupId, wish));
  });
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
  const own = wish.recipientUid === wish.createdByUid;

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
    audience: target.kind === 'idea' || !own ? 'buyers' : 'group',
    ...(target.kind === 'idea' ? { type: 'idea', viewerUids: target.viewerUids } : {}),
    updatedAt: serverTimestamp(),
  });
  // A surprise needs a buyer space; an idea must not have one. Moving to `surprises` therefore
  // carries the old state when there is one and seeds an empty one when there is not (an idea
  // never had a price or a buyer), and moving to `ideas` removes it with the rest of the source.
  if (target.kind !== 'idea') {
    batch.set(
      doc(firestore, `${targetPath}/private/state`),
      stateSnap.exists()
        ? stateSnap.data()
        : {
            recipientUid: wish.recipientUid,
            status: 'available',
            isSurprise: !own,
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
