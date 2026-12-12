/**
 * Live integration check of the Firestore rules against the real project.
 *
 * It mirrors the payloads of `src/data/*.ts` (field names are the contract, so if one
 * drifts the rules fail here) and asserts both directions: what must be allowed and what
 * must be denied. Nothing is mocked.
 *
 * Requirements:
 *   - `.env` with the project config (already true for local development).
 *   - The Email/Password provider ENABLED in the Firebase console, because the script
 *     creates two throwaway accounts to compare "sender" and "recipient" views. Google
 *     sign-in cannot be automated (it needs a human at the Google account chooser).
 *     Turn it off again afterwards if the app is not going to use it.
 *
 * Usage: npm run verify:rules
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, deleteUser, getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getFirestore } from 'firebase/firestore';

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
);

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

const auth = getAuth(app);
const db = getFirestore(app);
const suffix = Date.now().toString(36);

const owner = { email: `giftscraft-owner-${suffix}@example.com`, password: `Test-${suffix}-aA1!` };
const member = { email: `giftscraft-member-${suffix}@example.com`, password: `Test-${suffix}-bB2!` };
const guest = { email: `giftscraft-guest-${suffix}@example.com`, password: `Test-${suffix}-cC3!` };

const results = [];
let failures = 0;

/** Runs `fn` and checks whether the rules allowed it, in either direction. */
async function check(label, fn, { allow }) {
  try {
    await fn();
    const ok = allow;
    if (!ok) failures += 1;
    const line = `${ok ? 'ok  ' : 'FAIL'} | ${allow ? 'allowed' : 'DENIED '} | ${label}${ok ? '' : '  ← should have been ' + (allow ? 'allowed' : 'denied')}`;
    results.push(line);
    console.log(line);
  } catch (error) {
    const code = error?.code ?? String(error);
    const ok = !allow;
    if (!ok) failures += 1;
    const line = `${ok ? 'ok  ' : 'FAIL'} | denied  | ${label} (${code})${ok ? '' : '  ← should have been allowed'}`;
    results.push(line);
    // Printed as it happens: a run that dies at the end (or at a setup write) still shows where
    // it got to, instead of swallowing every result.
    console.log(line);
  }
}

/**
 * An admin access token, refreshed from the Firebase CLI's stored refresh token.
 *
 * The CLI only refreshes `access_token` when the CLI itself runs, so the copy on disk is
 * usually expired: the cleanup below then deleted nothing and left the throwaway profile
 * documents behind without saying so.
 */
const FIREBASE_CLI_OAUTH = {
  // Public identifiers that ship inside firebase-tools; they identify the CLI, not the user.
  clientId: '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com',
  clientSecret: 'j9iVZfS8kkCEFUPaAeJV0sAi',
};

async function adminToken() {
  let store = null;
  try {
    store = JSON.parse(
      readFileSync(join(homedir(), '.config', 'configstore', 'firebase-tools.json'), 'utf8'),
    );
  } catch {
    return null;
  }

  const refreshToken = store?.tokens?.refresh_token;
  if (refreshToken) {
    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: FIREBASE_CLI_OAUTH.clientId,
          client_secret: FIREBASE_CLI_OAUTH.clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
      });
      if (response.ok) {
        const fresh = await response.json();
        if (fresh.access_token) return fresh.access_token;
      }
    } catch {
      /* fall through to whatever is on disk */
    }
  }

  return store?.tokens?.access_token ?? null;
}

function makeUser(record, displayName) {
  const credentials = { email: record.email, password: record.password };
  return {
    credentials,
    displayName,
    async ensure() {
      try {
        const created = await createUserWithEmailAndPassword(auth, credentials.email, credentials.password);
        record.uid = created.user.uid;
      } catch (error) {
        if (error?.code !== 'auth/email-already-in-use') throw error;
        const signed = await signInWithEmailAndPassword(auth, credentials.email, credentials.password);
        record.uid = signed.user.uid;
      }
      return record.uid;
    },
  };
}

const ownerUser = makeUser(owner, 'Test Owner');
const memberUser = makeUser(member, 'Test Member');
const guestUser = makeUser(guest, 'Test Guest');

async function signInAs(record) {
  await signInWithEmailAndPassword(auth, record.email, record.password);
  // Force a fresh ID token before the first write: Firestore attaches whatever token the
  // Auth component holds, and right after a sign-in that can still be the previous (or no)
  // token, which the rules correctly reject as unauthenticated.
  await auth.currentUser?.getIdToken(true);
}

async function cleanup(groupId, wishId, code) {
  const token = await adminToken();
  if (!token) {
    return 'SKIPPED — no admin credentials in ~/.config/configstore/firebase-tools.json; run `firebase login` to let the script tidy up after itself';
  }

  const base = `https://firestore.googleapis.com/v1/projects/${env.VITE_FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const paths = [
    `groups/${groupId}/wishes/${wishId}/private/state`,
    `groups/${groupId}/wishes/${wishId}`,
    `groups/${groupId}/members/${owner.uid}`,
    `groups/${groupId}/members/${member.uid}`,
    `groups/${groupId}`,
    `invites/${code}`,
    `users/${owner.uid}`,
    `users/${member.uid}`,
    `groups/${groupId}/members/${guest.uid}`,
    `users/${guest.uid}`,
  ];
  let removed = 0;
  const leftover = [];
  for (const path of paths) {
    const response = await fetch(`${base}/${path}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    if (response.ok) removed += 1;
    // Firestore answers a delete idempotently (200 even when the document is already gone,
    // which is the normal case for the group, the invite and the wish this run removed
    // itself). Anything else — 401 on a stale token, 403 — means documents survived, and
    // they are named: an orphan profile document used to vanish into a silent "0/8".
    else leftover.push(`${path} (HTTP ${response.status})`);
  }
  return leftover.length
    ? `${removed}/${paths.length} documents deleted, LEFT BEHIND: ${leftover.join(', ')}`
    : `${removed}/${paths.length} documents deleted`;
}

async function main() {
  await ownerUser.ensure();
  await signInAs(owner);
  const groupRef = doc(collection(db, 'groups'));
  const code = `${suffix.slice(-6).toUpperCase()}`.padEnd(6, 'X');
  const wishRef = doc(collection(db, 'groups', groupRef.id, 'wishes'));

  // ── the shared invite link, signed out ──────────────────────────────────────
  // The link shows a plain sign-in card before it names the group, and that is only honest
  // if an anonymous client really cannot resolve the code: the invite index must stay shut,
  // or anyone could enumerate codes and walk into groups.
  await signOut(auth);
  await check('signed-out client cannot resolve an invite code', () =>
    getDoc(doc(db, 'invites', code)), { allow: false });

  await signInAs(owner);

  // ── identity ────────────────────────────────────────────────────────────────
  await check('user creates their own profile document', () =>
    setDoc(doc(db, 'users', owner.uid), {
      displayName: 'Test Owner',
      email: owner.email,
      photoURL: '',
      groupIds: [],
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    }), { allow: true });

  // ── group creation (group + member + invite in one batch) ───────────────────
  await check('owner creates group + member + invite in one batch', async () => {
    const batch = writeBatch(db);
    batch.set(groupRef, {
      name: 'Rules check',
      inviteCode: code,
      ownerUid: owner.uid,
      adminUids: [],
      memberUids: [owner.uid],
      memberCount: 1,
      settings: {},
      exclusions: [],
      assignments: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', groupRef.id, 'members', owner.uid), {
      uid: owner.uid,
      displayName: 'Test Owner',
      photoURL: '',
      role: 'owner',
      inviteCode: code,
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'invites', code), {
      groupId: groupRef.id,
      groupName: 'Rules check',
      createdByUid: owner.uid,
      createdAt: serverTimestamp(),
      revoked: false,
      uses: 0,
    });
    await batch.commit();
  }, { allow: true });

  await check('stranger cannot read the group', async () => {
    await memberUser.ensure();
    await signInAs(member);
    await getDoc(groupRef);
  }, { allow: false });

  await check('stranger cannot read the invite list', () => getDocs(collection(db, 'invites')), { allow: false });

  // The two reads the invite link makes once there is a session, from a stranger's seat:
  // the code resolves (and names the group, which is what the confirm card shows)…
  await check('stranger resolves an invite code and reads the group name', async () => {
    const invite = await getDoc(doc(db, 'invites', code));
    if (!invite.exists() || invite.data().groupName !== 'Rules check') {
      throw new Error('the invite did not resolve to its group');
    }
  }, { allow: true });

  // …and asking "am I already in this group?" is answered with a denial the app reads as
  // "not a member" (isMemberOf swallows permission-denied on purpose).
  await check('non-member is denied their own membership document', () =>
    getDoc(doc(db, 'groups', groupRef.id, 'members', member.uid)), { allow: false });

  await check('stranger cannot read another user profile', () => getDoc(doc(db, 'users', owner.uid)), { allow: false });

  await check('stranger cannot overwrite another user profile', () =>
    updateDoc(doc(db, 'users', owner.uid), { displayName: 'hacked' }), { allow: false });

  // Still a stranger here (the join happens further down): the dashboard query must come back
  // empty rather than leaking a group they are not in.
  await check('stranger sees no groups in the dashboard query', async () => {
    const snapshot = await getDocs(
      query(collection(db, 'groups'), where('memberUids', 'array-contains', member.uid)),
    );
    if (snapshot.size > 0) throw new Error(`leaked ${snapshot.size} group(s)`);
  }, { allow: true });

  // ── joining by code ─────────────────────────────────────────────────────────
  await check('joiner with the live code joins the group (batch, no reads)', async () => {
    const invite = await getDoc(doc(db, 'invites', code));
    if (!invite.exists()) throw new Error('invite missing');
    // Mirrors src/data/groups.ts joinGroupByCode: member document + group counters in ONE
    // batch with no reads, because a non-member cannot read the group.
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupRef.id, 'members', member.uid), {
      uid: member.uid,
      displayName: 'Test Member',
      photoURL: '',
      role: 'member',
      inviteCode: code,
      joinedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      memberUids: arrayUnion(member.uid),
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'invites', code), { uses: increment(1) });
    await batch.commit();
  }, { allow: true });

  // Opening the same link again: the app probes membership first and goes straight to the
  // group instead of offering to join twice.
  await check('member opening the link again can read their own membership', () =>
    getDoc(doc(db, 'groups', groupRef.id, 'members', member.uid)), { allow: true });

  await check('joiner without a valid code cannot add themselves', async () => {
    const otherRef = doc(collection(db, 'groups'));
    await signInAs(owner);
    await setDoc(otherRef, {
      name: 'No invite',
      inviteCode: 'ZZZZZZ',
      ownerUid: owner.uid,
      adminUids: [],
      memberUids: [owner.uid],
      memberCount: 1,
      settings: {},
      exclusions: [],
      assignments: {},
    });
    await signInAs(member);
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', otherRef.id, 'members', member.uid), {
      uid: member.uid,
      displayName: 'Test Member',
      photoURL: '',
      role: 'member',
      inviteCode: 'AAAAAA',
      joinedAt: serverTimestamp(),
    });
    batch.update(otherRef, {
      memberUids: arrayUnion(member.uid),
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit().catch(async () => {
      await signInAs(owner);
      await deleteDoc(otherRef);
      throw new Error('permission-denied');
    });
    await signInAs(owner);
    await deleteDoc(otherRef);
  }, { allow: false });

  await check('member cannot join twice by inflating memberUids', async () => {
    await signInAs(owner);
    await updateDoc(groupRef, { memberUids: arrayUnion('some-other-uid'), memberCount: increment(1) });
  }, { allow: false });

  // ── the queries the app itself runs (a collection query is a different beast: a rule
  //    that uses exists()/get() cannot be evaluated for one, and the whole query is denied) ──
  await check('member can list their own groups (dashboard query)', async () => {
    const snapshot = await getDocs(
      query(collection(db, 'groups'), where('memberUids', 'array-contains', owner.uid)),
    );
    if (snapshot.size === 0) throw new Error('the query ran but returned nothing');
  }, { allow: true });

  await check('members list loads', () => getDocs(collection(db, 'groups', groupRef.id, 'members')), { allow: true });
  await check('wishes list loads', () => getDocs(collection(db, 'groups', groupRef.id, 'wishes')), { allow: true });

  // ── leaving a group ─────────────────────────────────────────────────────────
  // Mirrors src/data/groupAdmin.ts leaveGroup: one batch with the caller's membership document
  // and the counters. The owner is refused (there is one ownerUid and no succession), nobody
  // can take anyone else out, and the counters cannot be shrunk while the membership document
  // stays behind.
  await signInAs(member);
  await check('member creates their own profile document (the leave batch updates it)', () =>
    setDoc(doc(db, 'users', member.uid), {
      displayName: 'Test Member',
      email: member.email,
      photoURL: '',
      groupIds: [],
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    }), { allow: true });

  await check('a member CANNOT shrink the counters without marking their own record as left', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid),
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  await check('a member CANNOT take someone else out with them', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', owner.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(owner.uid),
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  // El creador **sí** puede irse (esa puerta se prueba al final, con el relevo). Lo que no puede es
  // irse dejando el grupo sin nadie al mando: aquí marca su ficha y sale sin nombrar a nadie, y en
  // este punto del guion `adminUids` está vacío, así que el grupo quedaría sin gobierno.
  await check('the creator CANNOT walk out leaving the group with nobody at the helm', async () => {
    await signInAs(owner);
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', groupRef.id, 'members', owner.uid), { leftAt: serverTimestamp() });
    batch.update(groupRef, {
      memberUids: arrayRemove(owner.uid),
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  await check('a member CAN leave (record marked, counters, own profile)', async () => {
    await signInAs(member);
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { leftAt: serverTimestamp() });
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid),
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', member.uid), { groupIds: arrayRemove(groupRef.id) }, { merge: true });
    await batch.commit();
  }, { allow: true });

  // Nada sobre la salida borra: la ficha se queda como registro de quién pasó por el grupo, y es lo
  // que permitirá nombrar a quien se fue sin duplicar el nombre. El acceso, en cambio, se fue.
  await check("the leaver's record survives, marked as left", async () => {
    await signInAs(owner);
    const record = await getDoc(doc(db, 'groups', groupRef.id, 'members', member.uid));
    if (!record.exists()) throw new Error('the membership record was deleted');
    if (!record.data()?.leftAt) throw new Error('the record is not marked as left');
    if (!record.data()?.displayName) throw new Error('the record lost the name it had');
  }, { allow: true });

  await check('a membership CANNOT be marked as left without leaving memberUids', async () => {
    await signInAs(owner);
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', groupRef.id, 'members', owner.uid), { leftAt: serverTimestamp() });
    await batch.commit();
  }, { allow: false });

  await signInAs(member);
  await check('the group is unreadable to the member who just left', async () => {
    const after = await getDoc(groupRef);
    if (after.exists()) throw new Error('the group was still readable after leaving');
  }, { allow: false });

  await signInAs(member);
  await check('the leaver can come back with the invite code', async () => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupRef.id, 'members', member.uid), {
      uid: member.uid,
      displayName: 'Test Member',
      photoURL: '',
      role: 'member',
      inviteCode: code,
      joinedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      memberUids: arrayUnion(member.uid),
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', member.uid), { groupIds: arrayUnion(groupRef.id) }, { merge: true });
    batch.update(doc(db, 'invites', code), { uses: increment(1) });
    await batch.commit();
  }, { allow: true });

  // The wishes section below acts as the owner again.
  await signInAs(owner);

  // ── wishes: the public/secret split ─────────────────────────────────────────
  await check('owner creates a wish for themselves + its private state', async () => {
    const batch = writeBatch(db);
    batch.set(wishRef, {
      recipientUid: owner.uid,
      createdByUid: owner.uid,
      audience: 'group',
      title: 'Cafetera',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state'), {
      recipientUid: owner.uid,
      status: 'available',
      isSurprise: false,
      priceCents: 4000,
      reservedByUid: null,
      buyers: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await check('recipient CANNOT read the state of their own wish', () =>
    getDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state')), { allow: false });

  await check('recipient CAN still read the public list item', () => getDoc(wishRef), { allow: true });

  await signInAs(member);
  await check('another member CAN read the wish state', () =>
    getDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state')), { allow: true });

  await check('another member reserves the wish', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state'), {
      status: 'reserved',
      reservedByUid: member.uid,
      buyers: [{ uid: member.uid, alias: '#1', amountCents: 2000, paid: false }],
      openForMoreCollaborators: true,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(owner);
  await check('recipient CANNOT touch the state of their own wish', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state'), {
      status: 'bought',
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await check('recipient CANNOT change who a wish is for (field whitelist)', async () => {
    await signInAs(member);
    await updateDoc(wishRef, { recipientUid: member.uid });
  }, { allow: false });

  // ── rules editing: preset is only a starting point ──────────────────────────
  await signInAs(member);
  await check('plain member CANNOT edit the group rules', () =>
    updateDoc(groupRef, { settings: { mode: 'all_to_all', maxGifts: 99 }, updatedAt: serverTimestamp() }), {
    allow: false,
  });

  await signInAs(owner);
  await check('owner promotes a member to admin', async () => {
    await updateDoc(groupRef, { adminUids: arrayUnion(member.uid), updatedAt: serverTimestamp() });
    await updateDoc(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' });
  }, { allow: true });

  await signInAs(member);
  await check('admin CAN edit the group rules afterwards', () =>
    updateDoc(groupRef, {
      settings: {
        mode: 'custom',
        maxGifts: null,
        minGifts: null,
        maxBudgetCents: 8000,
        minBudgetCents: null,
        budgetScope: 'person',
        enableMoneyTracking: true,
        allowCollaborations: true,
        maxCollaboratorsPerGift: 3,
        visibilityMode: 'hidden',
        wishlistMode: 'flexible',
      },
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await check('admin CANNOT delete the group (owner only)', () => deleteDoc(groupRef), { allow: false });

  // ── renaming keeps the invitation card honest ──────────────────────────────
  // The invite document carries a copy of the name because the card has to name the group to
  // a signed-in stranger, who cannot read the group. One batch, or the card lies.
  await check('admin renames the group and its invite in one batch', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, { name: 'Rules check renamed', updatedAt: serverTimestamp() });
    batch.update(doc(db, 'invites', code), { groupName: 'Rules check renamed' });
    await batch.commit();
    const invite = await getDoc(doc(db, 'invites', code));
    if (invite.data()?.groupName !== 'Rules check renamed') {
      throw new Error('the invite kept the old name');
    }
  }, { allow: true });

  // Back to a plain member to prove the rename is an admin privilege.
  await signInAs(owner);
  await updateDoc(groupRef, { adminUids: arrayRemove(member.uid), updatedAt: serverTimestamp() });
  await updateDoc(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'member' });
  await signInAs(member);
  await check('plain member CANNOT rename the invite', () =>
    updateDoc(doc(db, 'invites', code), { groupName: 'hijacked' }), { allow: false });

  // ── removal by an admin ─────────────────────────────────────────────────────
  // The owner can always remove; a member who is an admin can too. Nobody can remove the owner,
  // and nobody can remove themselves this way (that is the leave batch, which also keeps the
  // counters honest). The removed member loses every read at once — `isMember` now needs the
  // membership document AND the uid in `memberUids` — and can still tidy their own profile,
  // which is the "drop it from my device" half of the flow.
  await signInAs(owner);
  await check('owner promotes the member back to admin', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, { adminUids: arrayUnion(member.uid), updatedAt: serverTimestamp() });
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' });
    await batch.commit();
  }, { allow: true });

  await signInAs(member);
  await check('an admin CANNOT remove the owner', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', owner.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(owner.uid),
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  // Removing yourself is, byte for byte, leaving — and leaving is a right (covered above). What
  // the removal branch must not become is a way to move the counters somewhere else: the
  // counter is pinned to exactly one less, so a removal cannot inflate it.
  await check('a removal CANNOT move the counter by anything but one', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', member.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid),
      memberCount: increment(2),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  // …and it cannot be used to grant the remover an admin entry on the way out.
  await check('a removal CANNOT promote the remover in the same write', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', member.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid),
      memberCount: increment(-1),
      adminUids: arrayUnion(owner.uid),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  await signInAs(owner);
  await check('the owner CAN remove a member (record marked + counters in one batch)', async () => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { removedAt: serverTimestamp() });
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid),
      memberCount: increment(-1),
      adminUids: arrayRemove(member.uid),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await signInAs(member);
  await check('the removed member cannot read the group any more', () => getDoc(groupRef), { allow: false });

  await check('the removed member cannot read the wish list any more', () =>
    getDocs(collection(db, 'groups', groupRef.id, 'wishes')), { allow: false });

  await check('the removed member CAN drop the group from their own profile', () =>
    updateDoc(doc(db, 'users', member.uid), { groupIds: arrayRemove(groupRef.id) }), { allow: true });

  // Back inside first (the removal took their membership document with it), then demoted: the
  // point of the next check is the role, not the absence.
  await check('the removed member can come back with the invite code', async () => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupRef.id, 'members', member.uid), {
      uid: member.uid,
      displayName: 'Test Member',
      photoURL: '',
      role: 'member',
      inviteCode: code,
      joinedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      memberUids: arrayUnion(member.uid),
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', member.uid), { groupIds: arrayUnion(groupRef.id) }, { merge: true });
    batch.update(doc(db, 'invites', code), { uses: increment(1) });
    await batch.commit();
  }, { allow: true });

  await signInAs(owner);
  await check('owner demotes the returning member to a plain member', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, { adminUids: arrayRemove(member.uid), updatedAt: serverTimestamp() });
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'member' });
    await batch.commit();
  }, { allow: true });

  await signInAs(member);
  await check('a plain member CANNOT remove anyone', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', owner.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(owner.uid),
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  // ── el relevo del puesto de admin ───────────────────────────────────────────
  // Un admin puede irse, y si era el último admin nombrado deja el puesto a otro miembro en el
  // mismo write set. Esa es la única forma en que un admin escribe el rol de otra persona: sin
  // irse, no puede nombrar a nadie (y el dueño no cambia de manos nunca).
  await guestUser.ensure();
  await signInAs(guest);
  await check('the guest joins with the invite code', async () => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupRef.id, 'members', guest.uid), {
      uid: guest.uid,
      displayName: 'Test Guest',
      photoURL: '',
      role: 'member',
      inviteCode: code,
      joinedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      memberUids: arrayUnion(guest.uid),
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', guest.uid), {
      displayName: 'Test Guest',
      email: guest.email,
      photoURL: '',
      groupIds: [],
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    batch.update(doc(db, 'invites', code), { uses: increment(1) });
    await batch.commit();
  }, { allow: true });

  await signInAs(owner);
  await check('owner promotes the guest to admin', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, { adminUids: arrayUnion(guest.uid), updatedAt: serverTimestamp() });
    batch.update(doc(db, 'groups', groupRef.id, 'members', guest.uid), { role: 'admin' });
    await batch.commit();
  }, { allow: true });

  await signInAs(member);
  await check('a plain member CANNOT hand out the admin seat', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, { adminUids: arrayUnion(member.uid), updatedAt: serverTimestamp() });
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' });
    await batch.commit();
  }, { allow: false });

  await signInAs(guest);
  await check('an admin CANNOT name a new admin while staying in the group', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, { adminUids: arrayUnion(member.uid), updatedAt: serverTimestamp() });
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' });
    await batch.commit();
  }, { allow: false });

  await check('the admin leaving CAN hand the seat to another member', async () => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', groupRef.id, 'members', guest.uid), { leftAt: serverTimestamp() });
    batch.update(groupRef, {
      memberUids: arrayRemove(guest.uid),
      memberCount: increment(-1),
      adminUids: arrayRemove(guest.uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(groupRef, { adminUids: arrayUnion(member.uid) });
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' });
    batch.set(doc(db, 'users', guest.uid), { groupIds: arrayRemove(groupRef.id) }, { merge: true });
    await batch.commit();
  }, { allow: true });

  await signInAs(owner);
  await check('the seat is now the other member\'s', async () => {
    const after = await getDoc(groupRef);
    const data = after.data();
    if (!data || data.adminUids.length !== 1 || data.adminUids[0] !== member.uid) {
      throw new Error(`adminUids is ${JSON.stringify(data?.adminUids)}`);
    }
    const membership = await getDoc(doc(db, 'groups', groupRef.id, 'members', member.uid));
    if (membership.data()?.role !== 'admin') throw new Error('the successor is not an admin');
  }, { allow: true });

  await signInAs(member);
  await check('an admin leaving CANNOT name the owner as their successor', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', member.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid),
      memberCount: increment(-1),
      adminUids: arrayRemove(member.uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(groupRef, { adminUids: arrayUnion(owner.uid) });
    batch.update(doc(db, 'groups', groupRef.id, 'members', owner.uid), { role: 'admin' });
    await batch.commit();
  }, { allow: false });

  await check('an admin leaving CANNOT name somebody outside the group', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', member.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid),
      memberCount: increment(-1),
      adminUids: arrayRemove(member.uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(groupRef, { adminUids: arrayUnion('some-uid-that-never-joined') });
    await batch.commit();
  }, { allow: false });

  await signInAs(owner);

  await signInAs(owner);
  await check('owner CAN delete a wish together with its private state', async () => {
    await deleteDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state'));
    await deleteDoc(wishRef);
  }, { allow: true });

  await check('owner CAN retire the invite code', () => deleteDoc(doc(db, 'invites', code)), { allow: true });

  // ── el creador sale y el grupo sigue vivo (T37) ─────────────────────────────
  // El corazón del cambio: se va el creador, deja el puesto a otro miembro en el mismo write set, y
  // el grupo ni se queda sin gobierno ni sin puerta para cerrarse. Su uid sigue en `ownerUid` — es el
  // fundador histórico — pero fuera del grupo no lee, no gobierna y no borra.
  await signInAs(owner);
  await check('the creator CAN leave, handing the seat to another member', async () => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', groupRef.id, 'members', owner.uid), { leftAt: serverTimestamp() });
    batch.update(groupRef, {
      memberUids: arrayRemove(owner.uid),
      memberCount: increment(-1),
      adminUids: arrayUnion(member.uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' });
    batch.set(doc(db, 'users', owner.uid), { groupIds: arrayRemove(groupRef.id) }, { merge: true });
    await batch.commit();
  }, { allow: true });

  await check('the group is unreadable to the creator who just left', () => getDoc(groupRef), { allow: false });

  await check('the creator who left CANNOT delete the group they founded', () => deleteDoc(groupRef), { allow: false });

  await check('an adminUids seat CANNOT be handed to somebody outside the group', async () => {
    const batch = writeBatch(db);
    batch.update(groupRef, { adminUids: arrayUnion('some-uid-that-never-joined') });
    await batch.commit();
  }, { allow: false });

  await signInAs(member);
  await check('the member who inherited CAN govern: renaming the group', () =>
    updateDoc(groupRef, { name: 'Grupo heredado', updatedAt: serverTimestamp() }), { allow: true });

  await check('the group can still be closed with no creator inside (an admin does it)', () =>
    deleteDoc(groupRef), { allow: true });

  const cleanupReport = await cleanup(groupRef.id, wishRef.id, code);

  for (const record of [owner, member, guest]) {
    await signInAs(record);
    await deleteUser(auth.currentUser);
  }

  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} checks passed`);
  console.log(`cleanup: ${cleanupReport}`);
  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  // Without the stack, a permission-denied thrown *between* checks (a setup write, for instance)
  // only says "could not run" and names nothing.
  console.error('verification could not run:', error?.code ?? error?.message ?? error);
  if (error?.stack) {
    console.error(String(error.stack).split('\n').slice(0, 5).join('\n'));
  }
  process.exitCode = 2;
});
