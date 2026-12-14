import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const collection = vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join('/'), kind: 'collection' as const }));
  const makeDoc = (first: unknown, ...rest: string[]) => {
    if (first && typeof first === 'object' && 'path' in first) {
      const path = (first as { path: string }).path;
      return { path: `${path}/auto`, id: 'auto' };
    }
    const segments = (first === 'db' ? rest : [String(first), ...rest]).flatMap((part) => part.split('/'));
    return { path: segments.join('/'), id: segments[segments.length - 1]! };
  };
  const doc = vi.fn((first: unknown, ...rest: string[]) => makeDoc(first, ...rest));
  const setDoc = vi.fn(async () => undefined);
  const updateDoc = vi.fn(async () => undefined);
  const deleteDoc = vi.fn(async () => undefined);
  const serverTimestamp = vi.fn(() => 'server-time');
  const onSnapshot = vi.fn(() => () => undefined);
  return { collection, doc, setDoc, updateDoc, deleteDoc, serverTimestamp, onSnapshot };
});

vi.mock('firebase/firestore', () => ({
  collection: mocks.collection,
  doc: mocks.doc,
  setDoc: mocks.setDoc,
  updateDoc: mocks.updateDoc,
  deleteDoc: mocks.deleteDoc,
  serverTimestamp: mocks.serverTimestamp,
  onSnapshot: mocks.onSnapshot,
}));
vi.mock('../firebase', () => ({ db: 'db' }));

const { createAssociation, createTeam, deleteAssociation, deleteTeam, subscribeAssociations, updateAssociation, updateTeam } = await import('./associations');

describe('association data layer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.collection.mockImplementation((_db: unknown, ...segments: string[]) => ({ path: segments.join('/'), kind: 'collection' as const }));
    mocks.doc.mockImplementation((first: unknown, ...rest: string[]) => {
      if (first && typeof first === 'object' && 'path' in first) {
        const path = (first as { path: string }).path;
        return { path: `${path}/auto`, id: 'auto' };
      }
      const segments = (first === 'db' ? rest : [String(first), ...rest]).flatMap((part) => part.split('/'));
      return { path: segments.join('/'), id: segments[segments.length - 1]! };
    });
  });

  it('creates a team and an association with a generated id', async () => {
    await expect(createTeam('g1', { name: 'Casa', memberUids: ['a', 'b'], spendMode: 'wallet' })).resolves.toBe('auto');
    expect(mocks.setDoc).toHaveBeenCalledWith(
      { path: 'groups/g1/teams/auto', id: 'auto' },
      { name: 'Casa', memberUids: ['a', 'b'], spendMode: 'wallet', createdAt: 'server-time', updatedAt: 'server-time' },
    );

    await expect(createAssociation('g1', { fromUnitId: 'a', toUnitId: 'b', mode: 'mixed', active: true })).resolves.toBe('auto');
    expect(mocks.setDoc).toHaveBeenLastCalledWith(
      { path: 'groups/g1/associations/auto', id: 'auto' },
      { fromUnitId: 'a', toUnitId: 'b', mode: 'mixed', active: true, createdAt: 'server-time', updatedAt: 'server-time' },
    );
  });

  it('rejects malformed teams and associations before writing', async () => {
    await expect(createTeam('g1', { name: '', memberUids: ['a'], spendMode: 'wallet' })).rejects.toThrow('collision');
    await expect(createTeam('g1', { name: 'T', memberUids: ['a', 'a'], spendMode: 'even' })).rejects.toThrow('collision');
    await expect(createAssociation('g1', { fromUnitId: 'a', toUnitId: 'a', mode: 'manual', active: true })).rejects.toThrow('collision');
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });

  it('updates and deletes with the scoped path', async () => {
    await updateTeam('g1', 't1', { memberUids: ['b'], spendMode: 'even' });
    expect(mocks.updateDoc).toHaveBeenCalledWith(
      { path: 'groups/g1/teams/t1', id: 't1' },
      { memberUids: ['b'], spendMode: 'even', updatedAt: 'server-time' },
    );

    await updateAssociation('g1', 'a1', { mode: 'draw' });
    expect(mocks.updateDoc).toHaveBeenLastCalledWith(
      { path: 'groups/g1/associations/a1', id: 'a1' },
      { mode: 'draw', updatedAt: 'server-time' },
    );

    await deleteTeam('g1', 't1');
    expect(mocks.deleteDoc).toHaveBeenLastCalledWith({ path: 'groups/g1/teams/t1', id: 't1' });

    await deleteAssociation('g1', 'a1');
    expect(mocks.deleteDoc).toHaveBeenLastCalledWith({ path: 'groups/g1/associations/a1', id: 'a1' });
  });

  it('subscribes to both collections and unsubscribes together', () => {
    const listener = vi.fn();
    const unsubscribeResult = subscribeAssociations('g1', listener);

    expect(mocks.collection).toHaveBeenCalledWith('db', 'groups', 'g1', 'teams');
    expect(mocks.collection).toHaveBeenCalledWith('db', 'groups', 'g1', 'associations');
    expect(mocks.onSnapshot).toHaveBeenCalledTimes(2);

    unsubscribeResult();
    expect(mocks.onSnapshot).toHaveBeenCalledTimes(2);
    expect(listener).not.toHaveBeenCalled();
  });
});