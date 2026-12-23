import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';
import { AppError } from './groups';
import { normalizeCeremony } from '../lib/ceremony';
import type { CeremonyPrivateGift, CeremonyState } from '../lib/ceremony';

export const ceremonyDocPath = (groupId: string) => `groups/${groupId}/state/ceremony`;

function requireDb(): Firestore {
  if (!db) throw new AppError('unavailable');
  return db;
}

/** Un único listener sobre el documento público de la ceremonia (0 lecturas si no existe). */
export function subscribeCeremony(
  groupId: string,
  onChange: (state: CeremonyState | null) => void,
): () => void {
  if (!db) return () => undefined;
  return onSnapshot(
    doc(db, 'groups', groupId, 'state', 'ceremony'),
    (snapshot) => {
      onChange(snapshot.exists() ? normalizeCeremony({ ...snapshot.data(), updatedAt: snapshot.data().updatedAt }) : null);
    },
    () => onChange(null),
  );
}

export async function startCeremony(groupId: string, state: CeremonyState): Promise<void> {
  const firestore = requireDb();
  await setDoc(doc(firestore, 'groups', groupId, 'state', 'ceremony'), {
    ...state,
    updatedAt: serverTimestamp(),
  });
}

const privateDocRef = (firestore: Firestore, groupId: string, giftId: string) =>
  doc(firestore, 'groups', groupId, 'state', 'ceremony', 'private', giftId);

/**
 * Escribe los subdocs privados de los regalos (autor y título). Solo los leen el autor y un
 * owner/admin del grupo; el gestor no necesita leerlos para llevar el turno.
 */
export async function saveCeremonyPrivate(
  groupId: string,
  entries: readonly CeremonyPrivateGift[],
): Promise<void> {
  if (entries.length === 0) return;
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  for (const entry of entries) {
    batch.set(privateDocRef(firestore, groupId, entry.giftId), {
      fromId: entry.fromId,
      ...(entry.title ? { title: entry.title.slice(0, 200) } : {}),
    });
  }
  await batch.commit();
}

export async function getCeremonyPrivate(
  groupId: string,
  giftId: string,
): Promise<{ fromId: string; title?: string } | null> {
  if (!db) return null;
  try {
    const snapshot = await getDoc(privateDocRef(db, groupId, giftId));
    if (!snapshot.exists()) return null;
    const data = snapshot.data() as { fromId?: unknown; title?: unknown };
    if (typeof data.fromId !== 'string' || !data.fromId) return null;
    return {
      fromId: data.fromId,
      ...(typeof data.title === 'string' ? { title: data.title } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Fase 2: marca los subdocs privados como revelados al cerrar la ceremonia. Los lee el autor y
 * owner/admin; el resto ve el resumen público en Deseos.
 */
export async function markCeremonyPrivateRevealed(
  groupId: string,
  giftIds: readonly string[],
): Promise<void> {
  if (giftIds.length === 0) return;
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  for (const giftId of giftIds) {
    batch.set(privateDocRef(firestore, groupId, giftId), { revealed: true }, { merge: true });
  }
  await batch.commit();
}

export async function patchCeremony(
  groupId: string,
  patch: Partial<Omit<CeremonyState, 'updatedAt'>>,
): Promise<void> {
  const firestore = requireDb();
  await updateDoc(doc(firestore, 'groups', groupId, 'state', 'ceremony'), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}
