import { describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs } from 'firebase/firestore';
import { auth, db } from './firebase';
import { createWish, deleteWish } from './data/wishes';

/**
 * The client against the rules, in the emulator — the test the suite could not be.
 *
 * `scripts/verify-rules.mjs` writes every document **by hand**, which is the right way to pin what
 * a rule accepts and what it refuses... and exactly why it cannot see a mismatch between what the
 * *client* sends and what the rule allows. That hole opened on 2026-12-17: the hidden-wish counter
 * was added to the same batch as a surprise, and the only way to know that a real `createWish` still
 * lands is to run a real `createWish`.
 *
 * It needs the emulators and the right project id:
 *
 *   RULES_EMULATOR=1 npx firebase-tools@15 emulators:exec --only firestore,auth \\
 *     --project "$(grep VITE_FIREBASE_PROJECT_ID .env | cut -d= -f2)" "npx vitest run src/client-against-rules.test.ts"
 *
 * Skipped without `RULES_EMULATOR=1`, so `npm test` stays offline and never touches a project.
 * The project id matters: `src/firebase.ts` reads it from `.env`, and a seed written under another
 * project id makes every single read look denied — which is a red herring that costs an hour.
 */
const enabled = process.env.RULES_EMULATOR === '1';
const PROJECT = import.meta.env.VITE_FIREBASE_PROJECT_ID ?? 'demo-giftscraft';
const REST = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;

/** Seeding with the rules bypassed: the emulator accepts `Bearer owner`. */
async function seed(path: string, fields: unknown) {
  const res = await fetch(`${REST}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`seed ${path}: ${res.status} ${await res.text()}`);
}

describe.skipIf(!enabled)('the client, against the deployed rules', () => {
  it('creates a surprise (face + buyer space + hidden counter) and deletes it again', async () => {
    connectAuthEmulator(auth!, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db!, '127.0.0.1', 8080);

    const suffix = Date.now().toString(36);
    const credential = await createUserWithEmailAndPassword(auth!, `client-${suffix}@example.com`, 'Client-aaaa1!');
    const me = credential.user.uid;

    // The person the surprise is for: their record has to exist and be in the group, but nobody has
    // to be signed in as them.
    const guest = initializeApp({ apiKey: 'demo-api-key', projectId: PROJECT, appId: `1:0:web:${suffix}` }, `client-${suffix}`);
    const guestAuth = getAuth(guest);
    connectAuthEmulator(guestAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const them = (await createUserWithEmailAndPassword(guestAuth, `client-other-${suffix}@example.com`, 'Client-bbbb2!')).user.uid;

    const groupId = `client-${suffix}`;
    await seed(`groups/${groupId}`, {
      name: { stringValue: 'Grupo de prueba' },
      ownerUid: { stringValue: me },
      memberUids: { arrayValue: { values: [{ stringValue: me }, { stringValue: them }] } },
      settings: { mapValue: { fields: {} } },
    });
    for (const uid of [me, them]) {
      await seed(`groups/${groupId}/members/${uid}`, {
        displayName: { stringValue: uid === me ? 'Yo' : 'Tú' },
        photoURL: { stringValue: '' },
        role: { stringValue: uid === me ? 'owner' : 'member' },
        joinedAt: { timestampValue: new Date().toISOString() },
      });
    }

    // The form's own probe before it offers a surprise: list the other person's bucket.
    await expect(
      getDocs(collection(db!, 'groups', groupId, 'recipientWishes', them, 'surprises')),
    ).resolves.toBeDefined();

    const wishId = await createWish(groupId, {
      title: 'Regalo sorpresa',
      description: null,
      category: 'Hogar',
      url: null,
      imageUrl: 'emoji:🎁',
      storeName: null,
      priceCents: 2500,
      priority: 3,
      recipientUid: them,
      createdByUid: me,
    });

    const space = ['groups', groupId, 'recipientWishes', them, 'surprises', wishId] as const;
    const face = await getDoc(doc(db!, ...space));
    expect(face.exists()).toBe(true);
    expect(face.data()?.title).toBe('Regalo sorpresa');
    const state = await getDoc(doc(db!, ...space, 'private', 'state'));
    expect(state.exists()).toBe(true);
    const counter = await getDoc(doc(db!, 'groups', groupId, 'hidden', them));
    expect(counter.data()?.count).toBe(1);

    // And the way back: deleting it takes the count down with it, in one transaction.
    await deleteWish(groupId, { id: wishId, recipientUid: them, createdByUid: me, type: undefined });
    expect((await getDoc(doc(db!, 'groups', groupId, 'hidden', them))).data()?.count).toBe(0);
    expect((await getDoc(doc(db!, ...space))).exists()).toBe(false);
  }, 60000);
});
