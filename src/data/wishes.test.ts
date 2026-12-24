import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `subscribeWishes` opens one listener per wish for its buyer space, and those are per-document
 * rules that a collection query cannot check — so the whole point of the change is that they are
 * opened *on demand* and closed again. The Firestore client is mocked down to the couple of
 * functions the module uses, because what is under test is when listeners appear, not what they
 * return: a group with a hundred wishes must not hold a hundred subscriptions.
 */
const harness = vi.hoisted(() => {
  const listeners = new Map<string, { next: (snapshot: unknown) => void; error: (error: unknown) => void }[]>();
  const documents = new Map<string, Record<string, unknown>>();
  const writes: {
    path: string;
    kind: 'update' | 'set' | 'delete';
    data: Record<string, unknown>;
    /** `tx.set(..., { merge: true })` is how the hidden counter is born and moved. */
    merge?: boolean;
  }[] = [];
  let failSet = false;
  const opened: string[] = [];
  const closed: string[] = [];
  return {
    listeners,
    documents,
    writes,
    setFailSet(value: boolean) { failSet = value; },
    shouldFailSet() { return failSet; },
    opened,
    closed,
    path: (parts: unknown[]) => parts.filter((part) => typeof part === 'string').join('/'),
    emit(path: string, snapshot: unknown) {
      for (const listener of listeners.get(path) ?? []) listener.next(snapshot);
    },
    reset() {
      listeners.clear();
      documents.clear();
      writes.length = 0;
      failSet = false;
      opened.length = 0;
      closed.length = 0;
    },
  };
});

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...parts: unknown[]) => ({ path: harness.path(parts) }),
  doc: (_db: unknown, ...parts: unknown[]) => ({ path: harness.path(parts) }),
  // The ideas bucket is asked with a filter, because the rules can only prove a query whose
  // condition is on the document's own fields (`where('viewerUids','array-contains', uid())`).
  // The mock keeps the filter in the path so a test can say which query was opened.
  where: (field: string, _op: string, value: unknown) => ({ field, value }),
  query: (ref: { path: string }, ...filters: { field: string; value: unknown }[]) => ({
    path: `${ref.path}?${filters.map((filter) => `${filter.field}:${String(filter.value)}`).join('&')}`,
  }),
  onSnapshot: (ref: { path: string }, next: (snapshot: unknown) => void, error: (error: unknown) => void) => {
    harness.opened.push(ref.path);
    const list = harness.listeners.get(ref.path) ?? [];
    list.push({ next, error });
    harness.listeners.set(ref.path, list);
    return () => harness.closed.push(ref.path);
  },
  serverTimestamp: () => 'server-timestamp',
  // `deleteWish` reads the comment subcollection before its transaction; the harness has none.
  getDocs: async () => ({ docs: [] }),
  // The counter of hidden wishes is written with `increment`, and the harness resolves it the way
  // Firestore does — against whatever the document already had — so a test can read the number.
  increment: (by: number) => ({ __increment: by }),
  runTransaction: vi.fn(async (_db: unknown, callback: (tx: {
    get: (ref: { path: string }) => Promise<{ exists: () => boolean; data: () => Record<string, unknown> | undefined }>;
    update: (ref: { path: string }, data: Record<string, unknown>) => void;
    set: (ref: { path: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => void;
    delete: (ref: { path: string }) => void;
    }) => Promise<unknown>) => {
    const pending: typeof harness.writes = [];
    const tx = {
      get: async (ref: { path: string }) => ({
        exists: () => harness.documents.has(ref.path),
        data: () => harness.documents.get(ref.path),
      }),
      update: (ref: { path: string }, data: Record<string, unknown>) => pending.push({ path: ref.path, kind: 'update', data }),
      set: (ref: { path: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => {
        if (harness.shouldFailSet()) throw new Error('ledger write failed');
        pending.push({ path: ref.path, kind: 'set', data, merge: options?.merge === true });
      },
      delete: (ref: { path: string }) => pending.push({ path: ref.path, kind: 'delete', data: {} }),
    };
    const result = await callback(tx);
    for (const write of pending) {
      harness.writes.push(write);
      if (write.kind === 'delete') {
        harness.documents.delete(write.path);
        continue;
      }
      const stored = write.kind === 'update' || write.merge ? harness.documents.get(write.path) : {};
      const next: Record<string, unknown> = { ...stored };
      for (const [key, value] of Object.entries(write.data)) {
        const delta = (value as { __increment?: number } | null)?.__increment;
        next[key] = typeof delta === 'number' ? Number(next[key] ?? 0) + delta : value;
      }
      harness.documents.set(write.path, next);
    }
    return result;
  }),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('../firebase', () => ({ db: {} }));

const { subscribeWishes, confirmBought, reopenPurchase, leaveWish, setSharing, deleteWish } = await import('./wishes');

const WISHES = 'groups/g1/wishes';
const FIRST = 'groups/g1/wishes/w1/private/state';
const OWN_IDEAS = 'groups/g1/recipientWishes/ana/ideas?viewerUids:ana&createdByUid:ana';

function faces(ids: string[]) {
  return {
    size: ids.length,
    docs: ids.map((id) => ({
      id,
      data: () => ({ title: `Wish ${id}`, recipientUid: 'other', createdByUid: 'other' }),
    })),
  };
}

/** A bucket of surprises: written by somebody else, so their buyer space lives under `rid`. */
function surprises(ids: string[], recipientUid: string) {
  return {
    size: ids.length,
    docs: ids.map((id) => ({
      id,
      data: () => ({ title: `Surprise ${id}`, recipientUid, createdByUid: 'ana' }),
    })),
  };
}

/** The viewer alone: the existing cases are about the main list, not the surprise buckets. */
const SOLO = { viewerUid: 'ana', memberUids: ['ana'] };

describe('subscribeWishes', () => {
  beforeEach(() => harness.reset());
  it('opens one bucket of surprises per other member, and never the viewer own', () => {
    // The recipient's own bucket is the one query the rules answer with a denial, so it is never
    // asked: their list is theirs to fill, not to read.
    subscribeWishes('g1', { viewerUid: 'ana', memberUids: ['ana', 'marta', 'luis'] }, () => undefined);

    // Two routes under each other member: the group's surprises and the ideas whose `viewerUids`
    // name this viewer — the only filter Firestore can prove from a document's own fields.
    expect(harness.opened).toEqual([
      WISHES,
      OWN_IDEAS,
      'groups/g1/recipientWishes/marta/surprises',
      'groups/g1/recipientWishes/marta/ideas?viewerUids:ana',
      'groups/g1/recipientWishes/luis/surprises',
      'groups/g1/recipientWishes/luis/ideas?viewerUids:ana',
    ]);
  });

  it('puts a surprise on the board, with its buyer space under its own bucket', () => {
    const seen: string[][] = [];
    const feed = subscribeWishes(
      'g1',
      { viewerUid: 'ana', memberUids: ['ana', 'marta'] },
      (wishes) => seen.push(wishes.map((wish) => wish.id).sort()),
    );

    harness.emit(WISHES, faces(['w1']));
    harness.emit('groups/g1/recipientWishes/marta/surprises', surprises(['s1'], 'marta'));

    expect(seen.at(-1)).toEqual(['s1', 'w1']);

    feed.watch('s1');
    expect(harness.opened).toContain('groups/g1/recipientWishes/marta/surprises/s1/private/state');
  });

  it('watches the collection, and no buyer space at all', () => {
    subscribeWishes('g1', SOLO, () => undefined);
    harness.emit(WISHES, faces(['w1', 'w2']));

    expect(harness.opened).toEqual([WISHES, OWN_IDEAS]);
  });

  it('surfaces a main-list listener failure for the financial empty/error state', () => {
    const errors: string[] = [];
    subscribeWishes('g1', SOLO, () => undefined, { onError: (code) => errors.push(code) });
    harness.listeners.get(WISHES)?.[0]?.error({ code: 'unavailable' });
    expect(errors).toEqual(['unavailable']);
  });

  it('opens the buyer space of a wish only when the card asks for it', () => {
    const feed = subscribeWishes('g1', SOLO, () => undefined);
    harness.emit(WISHES, faces(['w1', 'w2']));

    feed.watch('w1');
    feed.watch('w1'); // a second card for the same wish is not a second listener

    expect(harness.opened).toEqual([WISHES, OWN_IDEAS, FIRST]);
  });

  it('remembers a wish that became visible before its face arrived', () => {
    const feed = subscribeWishes('g1', SOLO, () => undefined);
    feed.watch('w1');
    expect(harness.opened).toEqual([WISHES, OWN_IDEAS]);

    harness.emit(WISHES, faces(['w1']));

    expect(harness.opened).toEqual([WISHES, OWN_IDEAS, FIRST]);
  });

  it('lets go of the buyer space of a wish that disappears', () => {
    const feed = subscribeWishes('g1', SOLO, () => undefined);
    harness.emit(WISHES, faces(['w1', 'w2']));
    feed.watch('w1');
    feed.watch('w2');

    harness.emit(WISHES, faces(['w2']));

    expect(harness.closed).toEqual([FIRST]);
  });

  it('carries the buyer state into the emitted wishes', () => {
    const seen: { id: string; state: unknown }[][] = [];
    const feed = subscribeWishes('g1', SOLO, (wishes) => {
      seen.push(wishes.map((wish) => ({ id: wish.id, state: wish.state })));
    });
    harness.emit(WISHES, faces(['w1']));
    feed.watch('w1');
    harness.emit(FIRST, { exists: () => true, data: () => ({ status: 'reserved' }) });

    expect(seen.at(-1)).toEqual([{ id: 'w1', state: { status: 'reserved' } }]);
  });

  it('reads a denied buyer space as "nothing to see", not as an error', () => {
    const seen: { state: unknown }[][] = [];
    const feed = subscribeWishes('g1', SOLO, (wishes) => {
      seen.push(wishes.map((wish) => ({ state: wish.state })));
    });
    harness.emit(WISHES, faces(['w1']));
    feed.watch('w1');
    harness.listeners.get(FIRST)?.[0]?.error({ code: 'permission-denied' });

    expect(seen.at(-1)).toEqual([{ state: null }]);
  });

  it('opens every buyer space up front when a per-member limit needs the totals', () => {
    // A gift cap or a budget is counted over every wish, so in those groups laziness would
    // under-count and let a reservation through: the feed keeps them all, as before.
    subscribeWishes('g1', SOLO, () => undefined, { eager: true });
    harness.emit(WISHES, faces(['w1', 'w2']));

    expect(harness.opened).toEqual([WISHES, OWN_IDEAS, FIRST, 'groups/g1/wishes/w2/private/state']);
  });

  it('warns once about a long board, not on every snapshot', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ids = Array.from({ length: 81 }, (_, index) => `w${index}`);
    subscribeWishes('g1', SOLO, () => undefined);
    harness.emit(WISHES, faces(ids));
    harness.emit(WISHES, faces(ids));

    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('closes everything it opened', () => {
    const feed = subscribeWishes('g1', SOLO, () => undefined);
    harness.emit(WISHES, faces(['w1']));
    feed.watch('w1');

    feed.unsubscribe();

    expect(harness.closed).toEqual([WISHES, OWN_IDEAS, FIRST]);
  });
});

describe('financial state transitions', () => {
  beforeEach(() => harness.reset());

  const wish = { id: 'w1', recipientUid: 'marta', createdByUid: 'marta', type: undefined };
  const reservedState = () => ({
    recipientUid: 'marta', status: 'reserved', priceCents: 1000, reservedByUid: 'ana',
    buyers: [{ uid: 'ana', alias: '#1', amountCents: 1000, paid: false }], buyerUids: ['ana'], revision: 1,
  });

  it('moves a reservation to bought, then reverses it with an immutable ledger event', async () => {
    harness.documents.set(FIRST, reservedState());

    await confirmBought({ groupId: 'g1', wish, uid: 'ana' });
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'bought', revision: 2, boughtByUid: 'ana' });
    expect(harness.documents.get('groups/g1/ledger/ana/events/w1_2')).toMatchObject({
      deltaBoughtCents: 1000, deltaReservedCents: -1000, reason: null,
    });

    // Any member undoes it, no reason asked: the actor is what the ledger keeps.
    await reopenPurchase({ groupId: 'g1', wish, actorUid: 'luis' });
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'reserved', revision: 3 });
    expect(harness.documents.get('groups/g1/ledger/ana/events/w1_3')).toMatchObject({
      deltaBoughtCents: -1000, deltaReservedCents: 1000, reason: null, actorUid: 'luis',
    });
  });

  it('requires a real price when money tracking is on, and records who confirmed it', async () => {
    harness.documents.set('groups/g1', { settings: { enableMoneyTracking: true } });
    harness.documents.set(FIRST, reservedState());

    await expect(confirmBought({ groupId: 'g1', wish, uid: 'ana' }))
      .rejects.toThrow('collision');
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'reserved', revision: 1 });

    await confirmBought({ groupId: 'g1', wish, uid: 'ana', priceCents: 1200 });
    expect(harness.documents.get(FIRST)).toMatchObject({
      status: 'bought',
      priceCents: 1200,
      priceConfirmedByUid: 'ana',
    });
  });

  it('does not partially write a state transition when its ledger event cannot be created', async () => {
    const original = reservedState();
    harness.documents.set(FIRST, original);
    harness.setFailSet(true);

    await expect(confirmBought({ groupId: 'g1', wish, uid: 'ana' })).rejects.toThrow('ledger write failed');
    expect(harness.documents.get(FIRST)).toEqual(original);
    expect(harness.writes).toHaveLength(0);
  });

  it('spreads the real total over the rows that planned it, so the leftover quota comes back', async () => {
    harness.documents.set(FIRST, {
      ...reservedState(),
      priceCents: 3000,
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 1000, paid: false },
        { uid: 'eva', alias: '#3', amountCents: 1000, paid: false },
      ],
      buyerUids: ['ana', 'luis', 'eva'],
    });

    // The ticket said 24 €, not 30: 8 € each, not 10.
    await confirmBought({ groupId: 'g1', wish, uid: 'luis', priceCents: 2400 });
    const state = harness.documents.get(FIRST) as { priceCents: number; buyers: { amountCents: number }[] };
    expect(state.priceCents).toBe(2400);
    expect(state.buyers.map((buyer) => buyer.amountCents)).toEqual([800, 800, 800]);
  });

  it('keeps the people and only rescales when the planned shares were uneven', async () => {
    harness.documents.set(FIRST, {
      ...reservedState(),
      priceCents: 3000,
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 2000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 1000, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
    });

    // The payer is one of the buyers, and the ticket said 15 €, not 30: 10/5, not 20/10.
    await confirmBought({ groupId: 'g1', wish, uid: 'ana', priceCents: 1500 });
    const state = harness.documents.get(FIRST) as { buyers: { uid: string; amountCents: number }[] };
    expect(state.buyers.map((buyer) => buyer.uid)).toEqual(['ana', 'luis']);
    expect(state.buyers.map((buyer) => buyer.amountCents)).toEqual([1000, 500]);
  });

  it('refuses to close a purchase naming another buyer as payer', async () => {
    harness.documents.set(FIRST, {
      ...reservedState(),
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 1000, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
    });

    await expect(
      confirmBought({ groupId: 'g1', wish, uid: 'luis', payerUid: 'ana', priceCents: 1500 }),
    ).rejects.toThrow('collision');
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'reserved', revision: 1 });
  });

  it('refuses a non-buyer even with a payer', async () => {
    harness.documents.set(FIRST, reservedState());

    await expect(
      confirmBought({ groupId: 'g1', wish, uid: 'luis', payerUid: 'ana', priceCents: 1000 }),
    ).rejects.toThrow('collision');
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'reserved', revision: 1 });
  });

  it('leaving a shared gift takes your row, not everybody else’s', async () => {
    harness.documents.set(FIRST, {
      ...reservedState(),
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 1000, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
    });

    await leaveWish({ groupId: 'g1', wish, actorUid: 'ana' });
    expect(harness.documents.get(FIRST)).toMatchObject({
      status: 'reserved',
      buyers: [{ uid: 'luis', alias: '#2', amountCents: 1000, paid: false }],
      buyerUids: ['luis'],
      // The reservation passes to the first row still standing.
      reservedByUid: 'luis',
      revision: 2,
    });
  });

  it('leaving as the last one returns the gift to the list', async () => {
    harness.documents.set(FIRST, reservedState());

    await leaveWish({ groupId: 'g1', wish, actorUid: 'ana' });
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'available', revision: 2, buyers: [] });
    expect(harness.documents.get('groups/g1/ledger/ana/events/w1_2')).toMatchObject({
      deltaBoughtCents: 0, deltaReservedCents: -1000,
    });
  });

  it('deleting a surprise takes its hidden counter down with it, in one transaction', async () => {
    const surprise = { id: 'w2', recipientUid: 'marta', createdByUid: 'ana' };
    harness.documents.set('groups/g1/recipientWishes/marta/surprises/w2', { recipientUid: 'marta' });
    harness.documents.set('groups/g1/recipientWishes/marta/surprises/w2/private/state', { status: 'available' });
    harness.documents.set('groups/g1/hidden/marta', { count: 2 });

    await deleteWish('g1', surprise);

    expect(harness.documents.has('groups/g1/recipientWishes/marta/surprises/w2')).toBe(false);
    expect(harness.documents.has('groups/g1/recipientWishes/marta/surprises/w2/private/state')).toBe(false);
    expect(harness.documents.get('groups/g1/hidden/marta')).toMatchObject({ count: 1 });
  });

  it('and deleting a surprise written before the counter existed does not try to go below zero', async () => {
    const old = { id: 'w3', recipientUid: 'marta', createdByUid: 'ana' };
    harness.documents.set('groups/g1/recipientWishes/marta/surprises/w3', { recipientUid: 'marta' });

    await deleteWish('g1', old);

    // No counter document at all: nothing to decrement, and the delete goes through anyway.
    expect(harness.documents.has('groups/g1/recipientWishes/marta/surprises/w3')).toBe(false);
    expect(harness.documents.has('groups/g1/hidden/marta')).toBe(false);
  });

  it('opens and closes the participation without touching who is in it', async () => {
    const original = { ...reservedState(), openForMoreCollaborators: false };
    harness.documents.set(FIRST, original);

    await setSharing({ groupId: 'g1', wish, actorUid: 'ana', open: true });
    expect(harness.documents.get(FIRST)).toMatchObject({
      openForMoreCollaborators: true,
      buyers: original.buyers,
      revision: 2,
    });

    await expect(setSharing({ groupId: 'g1', wish, actorUid: 'luis', open: false })).rejects.toThrow();
  });
});
