import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `deleteGroupCascade` has to survive its own death: a run that removed the children and then
 * stopped (a closed tab, a 429, a lost connection) must be finishable by pressing the button
 * again. What this pins is the invite — its id comes from a field of the group, not from the
 * children query, so a retry used to re-enqueue a document that was already gone. Firestore
 * answers a delete of a missing document by evaluating the rule against `resource == null`,
 * which the invite rule reads as an error: the whole batch failed and the group could never be
 * deleted again (reproduced in the emulator by the review).
 */
const harness = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  return {
    store,
    deletes: [] as string[],
    batches: [] as string[][],
    failGroupDelete: 0,
    path: (parts: unknown[]) => parts.filter((part) => typeof part === 'string').join('/'),
    reset() {
      store.clear();
      store.set('groups/g1', { ownerUid: 'owner', inviteCode: 'ABC123', memberCount: 1 });
      store.set('groups/g1/members/owner', { uid: 'owner' });
      store.set('groups/g1/wishes/w1', { title: 'Cafetera' });
      store.set('groups/g1/wishes/w1/private/state', { status: 'available' });
      store.set('invites/ABC123', { groupId: 'g1', createdByUid: 'owner' });
      store.set('users/owner', { groupIds: ['g1'] });
      this.deletes.length = 0;
      this.batches.length = 0;
      this.failGroupDelete = 0;
    },
  };
});

vi.mock('firebase/firestore', () => {
  const ref = (path: string) => ({ path, id: path.split('/').at(-1) });
  const deleteOp = (path: string) => {
    // The emulator's answer to deleting a document that is gone: the rule reads a null
    // `resource` and the write is rejected with an evaluation error.
    if (!harness.store.has(path)) throw Object.assign(new Error('evaluation error'), { code: 'permission-denied' });
    harness.store.delete(path);
    harness.deletes.push(path);
  };
  return {
    collection: (_db: unknown, ...parts: unknown[]) => ({ path: harness.path(parts) }),
    doc: (_db: unknown, ...parts: unknown[]) => ref(harness.path(parts)),
    getDoc: async (document: { path: string }) => ({
      exists: () => harness.store.has(document.path),
      data: () => harness.store.get(document.path),
    }),
    getDocs: async (collectionRef: { path: string }) => {
      const docs = [...harness.store.entries()]
        .filter(([path]) => path.startsWith(`${collectionRef.path}/`))
        .filter(([path]) => path.slice(collectionRef.path.length + 1).includes('/') === false)
        .map(([path]) => ({
          id: path.slice(collectionRef.path.length + 1),
          ref: ref(path),
          data: () => harness.store.get(path),
        }));
      return { docs };
    },
    deleteDoc: async (document: { path: string }) => {
      if (document.path === 'groups/g1' && harness.failGroupDelete > 0) {
        harness.failGroupDelete -= 1;
        throw Object.assign(new Error('network'), { code: 'unavailable' });
      }
      deleteOp(document.path);
    },
    updateDoc: async () => undefined,
    writeBatch: () => {
      const paths: string[] = [];
      return {
        delete(document: { path: string }) {
          paths.push(document.path);
        },
        update: () => undefined,
        set: () => undefined,
        async commit() {
          harness.batches.push([...paths]);
          for (const path of paths) deleteOp(path);
        },
      };
    },
    arrayRemove: () => 'array-remove',
    arrayUnion: () => 'array-union',
    increment: () => 'increment',
    runTransaction: vi.fn(),
    serverTimestamp: () => 'server-timestamp',
  };
});

vi.mock('../firebase', () => ({ db: {} }));

const { deleteGroupCascade } = await import('./groupAdmin');

describe('deleteGroupCascade', () => {
  beforeEach(() => harness.reset());

  it('deletes the children, the invite and then the group, leaving the creator record', async () => {
    await deleteGroupCascade('g1', 'owner');

    // La ficha del creador **no** se borra ni en el derribo: ningún admin puede quitarla a mano, y
    // ese guardia vale más que un documento huérfano bajo un grupo que ya no existe (T37).
    expect(harness.batches.flat()).toEqual([
      'groups/g1/wishes/w1/private/state',
      'groups/g1/wishes/w1',
      'invites/ABC123',
    ]);
    expect(harness.store.has('groups/g1')).toBe(false);
    expect(harness.store.has('groups/g1/members/owner')).toBe(true);
    expect(harness.store.has('users/owner')).toBe(true);
  });

  it('can be run again after dying before the group document was removed', async () => {
    harness.failGroupDelete = 1;
    await expect(deleteGroupCascade('g1', 'owner')).rejects.toThrow();
    const batchesBefore = harness.batches.length;

    // The retry: the invite and the children are already gone, the group is still alive.
    await deleteGroupCascade('g1', 'owner');

    // Nothing left to delete, so no batch at all — and in particular no second delete of the
    // invite, which is what made the retry fail.
    expect(harness.batches.length).toBe(batchesBefore);
    expect(harness.store.has('groups/g1')).toBe(false);
  });
});
