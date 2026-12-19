import { doc, deleteDoc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';
import { wishDocPath } from '../lib/wishes';
import type { WishRef } from './wishes';
import { AppError } from './groups';

/**
 * The photo of a wish, as its own document.
 *
 * `groups/{gid}/wishes/{id}/media/photo` (or the same under a surprise). Why not a field of the
 * wish: every writable field of the public face is in the rules' whitelist and every list snapshot
 * carries the whole document, so a 400 KB data URL there would be downloaded again by everybody in
 * the group with every change to the item. Here it is one read, once, when the card asks for it.
 *
 * There is no Cloud Storage in this project (see `src/lib/images.ts`), so the document holds the
 * already-reduced JPEG as a data URL, and the rules pin its shape and its size.
 */
export const WISH_IMAGE_ID = 'photo';

export const wishImagePath = (groupId: string, wish: WishRef) =>
  `${wishDocPath(groupId, wish)}/media/${WISH_IMAGE_ID}`;

export const wishImageRef = (firestore: Firestore, groupId: string, wish: WishRef) =>
  doc(firestore, wishImagePath(groupId, wish));

/** The stored photo, or `null` — including when it is simply not there, which is not an error. */
export async function readWishImage(groupId: string, wish: WishRef): Promise<string | null> {
  if (!db) return null;
  try {
    const snapshot = await getDoc(wishImageRef(db, groupId, wish));
    if (!snapshot.exists()) return null;
    const data = snapshot.data() as { dataUrl?: unknown };
    return typeof data.dataUrl === 'string' && data.dataUrl ? data.dataUrl : null;
  } catch {
    // A missing or not-yet-deployed `media` branch answers `permission-denied`. The card falls
    // back to the initials, which is exactly what a wish without a photo looks like.
    return null;
  }
}

/**
 * Watches the stored photo so a card can show it the moment it lands.
 *
 * `getDoc` once was not enough during a save: the wish document gets the `media` marker before
 * the photo document exists (create writes both in sequence, and an edit writes the marker in
 * one call and the photo in another), so the single read came back empty and the card stayed on
 * initials until some unrelated snapshot happened. A listener answers the initial read *and*
 * fires when the photo arrives, changes or is removed.
 */
export function subscribeWishImage(
  groupId: string,
  wish: WishRef,
  onImage: (src: string | null) => void,
): () => void {
  if (!db) {
    onImage(null);
    return () => undefined;
  }
  return onSnapshot(
    wishImageRef(db, groupId, wish),
    (snapshot) => {
      if (!snapshot.exists()) {
        onImage(null);
        return;
      }
      const data = snapshot.data() as { dataUrl?: unknown };
      onImage(typeof data.dataUrl === 'string' && data.dataUrl ? data.dataUrl : null);
    },
    () => {
      // A ruleset without the `media` branch answers `permission-denied`: treat it as "no photo".
      onImage(null);
    },
  );
}

export async function saveWishImage(groupId: string, wish: WishRef, dataUrl: string): Promise<void> {
  if (!db) throw new AppError('unavailable');
  await setDoc(wishImageRef(db, groupId, wish), { dataUrl, updatedAt: serverTimestamp() });
}

export async function deleteWishImage(groupId: string, wish: WishRef): Promise<void> {
  if (!db) return;
  await deleteDoc(wishImageRef(db, groupId, wish));
}
