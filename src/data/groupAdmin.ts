import { doc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { normalizeSettings } from '../lib/settings';
import type { GameMode, GroupSettings } from '../lib/settings';
import { validateAssignments } from '../lib/draw';
import type { Exclusion } from './groups';
import { AppError } from './groups';

/**
 * Owner/admin operations on a group.
 *
 * Presets are only a starting point: every field of `settings` stays editable after the
 * group exists, at any time, whatever mode it was created with. So there is exactly one
 * write path for rules (`updateGroupSettings`) and it does not care how the group started.
 */

function requireDb() {
  if (!db) throw new AppError('unavailable');
  return db;
}

export async function updateGroupSettings(groupId: string, settings: GroupSettings): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'groups', groupId), {
    settings: normalizeSettings(settings),
    updatedAt: serverTimestamp(),
  });
}

/** Renaming is independent from the rules: a group can change name without touching a preset. */
export async function updateGroupName(groupId: string, name: string): Promise<void> {
  const firestore = requireDb();
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new AppError('unavailable');
  await updateDoc(doc(firestore, 'groups', groupId), { name: trimmed.slice(0, 80), updatedAt: serverTimestamp() });
}

export async function setExclusions(groupId: string, exclusions: Exclusion[]): Promise<void> {
  const firestore = requireDb();
  const normalized = exclusions.map(({ uidA, uidB, proposedBy }) => {
    const [first, second] = [uidA, uidB].sort();
    return { uidA: first ?? uidA, uidB: second ?? uidB, proposedBy };
  });
  await updateDoc(doc(firestore, 'groups', groupId), {
    exclusions: normalized,
    updatedAt: serverTimestamp(),
  });
}

export function toggleExclusion(exclusions: Exclusion[], uidA: string, uidB: string, proposedBy: string): Exclusion[] {
  if (uidA === uidB) return exclusions;
  const [a, b] = [uidA, uidB].sort();
  const exists = exclusions.some((pair) => pair.uidA === a && pair.uidB === b);
  if (exists) return exclusions.filter((pair) => !(pair.uidA === a && pair.uidB === b));
  return [...exclusions, { uidA: a ?? uidA, uidB: b ?? uidB, proposedBy }];
}

export async function saveAssignments(
  groupId: string,
  assignments: Record<string, string[]>,
  memberUids: string[],
  exclusions: Exclusion[],
): Promise<void> {
  const firestore = requireDb();
  const check = validateAssignments(memberUids, assignments, exclusions);
  if (!check.ok) throw new AppError('collision');
  await updateDoc(doc(firestore, 'groups', groupId), {
    assignments,
    assignmentsDrawnAt: serverTimestamp(),
    assignmentsRevealedAt: null,
    updatedAt: serverTimestamp(),
  });
}

/** Only the owner moves roles, and only between admin and member. */
export async function setMemberRole(
  groupId: string,
  memberUid: string,
  role: 'admin' | 'member',
  ownerUid: string,
): Promise<void> {
  const firestore = requireDb();
  await runTransaction(firestore, async (tx) => {
    const groupRef = doc(firestore, 'groups', groupId);
    const snapshot = await tx.get(groupRef);
    if (!snapshot.exists()) throw new AppError('unavailable');
    const group = snapshot.data() as { ownerUid: string; adminUids: string[] };
    if (group.ownerUid !== ownerUid) throw new AppError('unavailable');
    if (memberUid === group.ownerUid) throw new AppError('collision');

    const adminUids = group.adminUids ?? [];
    const next = role === 'admin'
      ? [...new Set([...adminUids, memberUid])]
      : adminUids.filter((uid) => uid !== memberUid);

    tx.update(groupRef, { adminUids: next, updatedAt: serverTimestamp() });
    tx.update(doc(firestore, 'groups', groupId, 'members', memberUid), { role });
  });
}

export async function changeModeKeepingCustomisations(groupId: string, mode: GameMode): Promise<void> {
  const firestore = requireDb();
  const snapshot = await runTransaction(firestore, async (tx) => {
    const ref = doc(firestore, 'groups', groupId);
    const current = await tx.get(ref);
    if (!current.exists()) throw new AppError('unavailable');
    const settings = current.data().settings as GroupSettings;
    // Switching preset rewrites the preset-owned fields but keeps the money module off/on
    // exactly as the owner set it: presets are a starting point, not a straitjacket.
    const next = normalizeSettings({ ...settings, mode });
    tx.update(ref, { settings: next, updatedAt: serverTimestamp() });
    return next;
  });
  void snapshot;
}
