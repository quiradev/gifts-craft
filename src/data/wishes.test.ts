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
  const writes: { path: string; kind: 'update' | 'set'; data: Record<string, unknown> }[] = [];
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
  runTransaction: vi.fn(async (_db: unknown, callback: (tx: {
    get: (ref: { path: string }) => Promise<{ exists: () => boolean; data: () => Record<string, unknown> | undefined }>;
    update: (ref: { path: string }, data: Record<string, unknown>) => void;
    set: (ref: { path: string }, data: Record<string, unknown>) => void;
  }) => Promise<unknown>) => {
    const pending: typeof harness.writes = [];
    const tx = {
      get: async (ref: { path: string }) => ({
        exists: () => harness.documents.has(ref.path),
        data: () => harness.documents.get(ref.path),
      }),
      update: (ref: { path: string }, data: Record<string, unknown>) => pending.push({ path: ref.path, kind: 'update', data }),
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        if (harness.shouldFailSet()) throw new Error('ledger write failed');
        pending.push({ path: ref.path, kind: 'set', data });
      },
    };
    const result = await callback(tx);
    for (const write of pending) {
      harness.writes.push(write);
      harness.documents.set(write.path, {
        ...(write.kind === 'update' ? harness.documents.get(write.path) : {}),
        ...write.data,
      });
    }
    return result;
  }),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('../firebase', () => ({ db: {} }));

const { subscribeWishes, confirmBought, reopenPurchase, releaseWish } = await import('./wishes');

const WISHES = 'groups/g1/wishes';
const FIRST = 'groups/g1/wishes/w1/private/state';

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

    expect(harness.opened).toEqual([WISHES]);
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

    expect(harness.opened).toEqual([WISHES, FIRST]);
  });

  it('remembers a wish that became visible before its face arrived', () => {
    const feed = subscribeWishes('g1', SOLO, () => undefined);
    feed.watch('w1');
    expect(harness.opened).toEqual([WISHES]);

    harness.emit(WISHES, faces(['w1']));

    expect(harness.opened).toEqual([WISHES, FIRST]);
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

    expect(harness.opened).toEqual([WISHES, FIRST, 'groups/g1/wishes/w2/private/state']);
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

    expect(harness.closed).toEqual([WISHES, FIRST]);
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

    await reopenPurchase({ groupId: 'g1', wish, actorUid: 'admin', isAdmin: true, reason: 'Purchase cancelled' });
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'reserved', revision: 3 });
    expect(harness.documents.get('groups/g1/ledger/ana/events/w1_3')).toMatchObject({
      deltaBoughtCents: -1000, deltaReservedCents: 1000, reason: 'Purchase cancelled', actorUid: 'admin',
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

  it('refuses an administrative reversal without a reason', async () => {
    harness.documents.set(FIRST, {
      recipientUid: 'marta', status: 'bought', priceCents: 1000, reservedByUid: 'ana',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 1000, paid: true }], buyerUids: ['ana'],
      boughtByUid: 'ana', revision: 1, openForMoreCollaborators: false,
    });
    harness.documents.set('groups/g1/ledger/admin/events/w1_2', {
      wishId: 'w1', recipientUid: 'marta', isSurprise: false, revision: 2, buyerUid: 'ana',
      actorUid: 'admin', fromStatus: 'bought', toStatus: 'reserved', amountCents: 1000,
      deltaBoughtCents: -1000, deltaReservedCents: 1000, reason: null, createdAt: new Date(),
    });

    await expect(reopenPurchase({ groupId: 'g1', wish, actorUid: 'admin', isAdmin: true, reason: '   ' }))
      .rejects.toThrow('reason required');
  });

  it('releasing a reservation clears buyers and reverses the reserved balance', async () => {
    harness.documents.set(FIRST, reservedState());

    await releaseWish({ groupId: 'g1', wish, actorUid: 'ana', isAdmin: false });
    expect(harness.documents.get(FIRST)).toMatchObject({ status: 'available', revision: 2, buyers: [] });
    expect(harness.documents.get('groups/g1/ledger/ana/events/w1_2')).toMatchObject({
      deltaBoughtCents: 0, deltaReservedCents: -1000,
    });
  });
});
