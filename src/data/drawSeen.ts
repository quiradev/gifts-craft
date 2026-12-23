import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * Sorteo ya visto por un miembro (`groups/{gid}/drawSeen/{uid}`): un único documento propio con el
 * id del sorteo vigente. Se lee una vez al entrar; si Firestore falla, queda el respaldo local.
 */
export function drawSeenRef(groupId: string, uid: string) {
  if (!db) return null;
  return doc(db, 'groups', groupId, 'drawSeen', uid);
}

export async function hasSeenDraw(groupId: string, uid: string, drawId: string): Promise<boolean> {
  const ref = drawSeenRef(groupId, uid);
  if (!ref) return false;
  try {
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) return false;
    const data = snapshot.data() as { drawId?: unknown };
    return data.drawId === drawId;
  } catch {
    return false;
  }
}

export async function markDrawSeen(groupId: string, uid: string, drawId: string): Promise<void> {
  const ref = drawSeenRef(groupId, uid);
  if (!ref) return;
  await setDoc(ref, { drawId }, { merge: true }).catch(() => undefined);
}
