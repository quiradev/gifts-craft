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
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, deleteUser, getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { connectAuthEmulator } from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getFirestore } from 'firebase/firestore';
import { connectFirestoreEmulator } from 'firebase/firestore';

const EMULATOR = process.env.RULES_EMULATOR === '1';
const envPath = new URL('../.env', import.meta.url);
const envText = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
if (!EMULATOR && !envText) throw new Error('Missing .env; required for live rules verification. Without it the emulator path needs RULES_EMULATOR=1.');
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
);

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY ?? (EMULATOR ? 'demo-api-key' : undefined),
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.RULES_EMULATOR === '1' ? 'demo-giftscraft' : env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? (EMULATOR ? 'demo-giftscraft.appspot.com' : undefined),
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? (EMULATOR ? '000000000000' : undefined),
  appId: env.VITE_FIREBASE_APP_ID ?? (EMULATOR ? '1:000000000000:web:demo' : undefined),
});

const auth = getAuth(app);
const db = getFirestore(app);
const suffix = Date.now().toString(36);

/**
 * `RULES_EMULATOR=1` points the same suite at the local Firestore + Auth emulators instead of
 * the real project. Same payloads, same rules file, no production writes: it is what lets a
 * rule change be shown failing on the old rules and passing on the new ones.
 */
const EMULATOR_PROJECT = 'demo-giftscraft';
if (EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

const owner = { email: `giftscraft-owner-${suffix}@example.com`, password: `Test-${suffix}-aA1!` };
const member = { email: `giftscraft-member-${suffix}@example.com`, password: `Test-${suffix}-bB2!` };
const guest = { email: `giftscraft-guest-${suffix}@example.com`, password: `Test-${suffix}-cC3!` };
// A third account, because "somebody who is not in this gift" is the point of the state-machine
// checks: the owner is an admin and the member is a buyer, so neither stands in for a plain
// co-member.
const other = { email: `giftscraft-other-${suffix}@example.com`, password: `Test-${suffix}-dD4!` };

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
const otherUser = makeUser(other, 'Test Other');

async function signInAs(record) {
  await signInWithEmailAndPassword(auth, record.email, record.password);
  // Force a fresh ID token before the first write: Firestore attaches whatever token the
  // Auth component holds, and right after a sign-in that can still be the previous (or no)
  // token, which the rules correctly reject as unauthenticated.
  await auth.currentUser?.getIdToken(true);
}

async function cleanup(groupId, wishIds, code, logGroupId = null) {
  if (EMULATOR) return 'skipped — the emulator keeps nothing once the process exits';
  const token = await adminToken();
  if (!token) {
    return 'SKIPPED — no admin credentials in ~/.config/configstore/firebase-tools.json; run `firebase login` to let the script tidy up after itself';
  }

  const base = `https://firestore.googleapis.com/v1/projects/${env.VITE_FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const paths = [
    ...wishIds.flatMap((wishId) => [
      `groups/${groupId}/wishes/${wishId}/private/state`,
      `groups/${groupId}/wishes/${wishId}`,
    ]),
    ...(logGroupId ? [`groups/${logGroupId}`] : []),
    `groups/${groupId}/members/${owner.uid}`,
    `groups/${groupId}/members/${member.uid}`,
    `groups/${groupId}/members/${other.uid}`,
    `groups/${groupId}`,
    `invites/${code}`,
    `users/${owner.uid}`,
    `users/${member.uid}`,
    `users/${other.uid}`,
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

/**
 * Writes a document straight into Firestore, bypassing the rules: a fixture for a shape no
 * client can produce any more (a reservation written before `buyerUids` existed), which is
 * exactly the document the migration branch of the rule has to keep usable. The emulator
 * treats a request with no `Authorization` header as admin; against the real project it needs
 * the CLI's OAuth token, and returns false (the caller reports a skip) when there is none.
 */
const REST_PROJECT = EMULATOR ? EMULATOR_PROJECT : env.VITE_FIREBASE_PROJECT_ID;
const REST_BASE = EMULATOR
  ? `http://127.0.0.1:8080/v1/projects/${REST_PROJECT}/databases/(default)/documents`
  : `https://firestore.googleapis.com/v1/projects/${REST_PROJECT}/databases/(default)/documents`;

function restValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(restValue) } };
  return {
    mapValue: {
      fields: Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, restValue(entry)])),
    },
  };
}

async function seedRaw(path, fields) {
  const headers = { 'Content-Type': 'application/json' };
  if (EMULATOR) {
    // The emulator's admin bypass: a request carrying `Bearer owner` skips the rules.
    headers.Authorization = 'Bearer owner';
  } else {
    const token = await adminToken();
    if (!token) return false;
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${REST_BASE}/${path}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, restValue(value)])),
    }),
  });
  if (!response.ok) {
    throw new Error(`seed ${path}: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  }
  return true;
}

async function main() {
  await ownerUser.ensure();
  await signInAs(owner);
  const groupRef = doc(collection(db, 'groups'));
  const code = `${suffix.slice(-6).toUpperCase()}`.padEnd(6, 'X');
  const wishRef = doc(collection(db, 'groups', groupRef.id, 'wishes'));
  const stateRef = doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state');
  const wish2Ref = doc(collection(db, 'groups', groupRef.id, 'wishes'));
  const state2Ref = doc(db, 'groups', groupRef.id, 'wishes', wish2Ref.id, 'private', 'state');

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

  // ── el Registro (T78) ───────────────────────────────────────────────────────
  // Append-only: a member adds a line, every member reads them, and nobody rewrites one. The shape
  // is pinned (a closed type list and no free-form fields) so the reader never has to interpret a
  // sentence written by a client.
  //
  // The log lives in its own group on purpose: the lines of a join and of the creation of a group
  // are written *after* their batch commits (the rule asks for `isMember`, and a log that can
  // refuse the action it is logging would be worse than a log missing a line), so this mirrors the
  // two flows the app really runs — create a group, then write in its log.
  const logRef = doc(collection(db, 'groups'));
  const logCode = `L${suffix.slice(-5).toUpperCase()}`.padEnd(6, 'L');
  if (process.env.RULES_DEBUG === '1') {
    console.log(`DEBUG-ID | signed in as ${auth.currentUser?.uid} | member.uid ${member.uid}`);
  }
  await check('a founder creates a second group (the log\'s own sandbox)', () =>
    setDoc(logRef, {
      name: 'Log check',
      inviteCode: logCode,
      ownerUid: member.uid,
      adminUids: [],
      memberUids: [member.uid],
      memberCount: 1,
      settings: {},
      exclusions: [],
      assignments: {},
    }), { allow: true });

  await check('and their own membership document', () =>
    setDoc(doc(db, 'groups', logRef.id, 'members', member.uid), {
      uid: member.uid,
      displayName: 'Test Member',
      photoURL: '',
      role: 'owner',
      inviteCode: logCode,
      joinedAt: serverTimestamp(),
    }), { allow: true });

  await check('and a line can be written in its log', () =>
    setDoc(doc(collection(db, 'groups', logRef.id, 'events')), {
      type: 'group.created',
      actorUid: member.uid,
      subjectUid: null,
      detail: null,
      at: serverTimestamp(),
    }), { allow: true });

  const eventRef = doc(collection(db, 'groups', logRef.id, 'events'));
  await check('and a member can write a line after joining', () =>
    setDoc(eventRef, {
      type: 'member.joined',
      actorUid: member.uid,
      subjectUid: member.uid,
      detail: null,
      at: serverTimestamp(),
    }), { allow: true });

  await check('a member writes a line that names the settings it changed', () =>
    setDoc(doc(collection(db, 'groups', logRef.id, 'events')), {
      type: 'settings.changed',
      actorUid: member.uid,
      subjectUid: null,
      detail: 'enableMoneyTracking,visibilityMode',
      at: serverTimestamp(),
    }), { allow: true });

  await check('every member reads the log', () =>
    getDocs(query(collection(db, 'groups', logRef.id, 'events'), orderBy('at', 'desc'))), { allow: true });

  await check('a written line cannot be edited', () =>
    updateDoc(eventRef, { detail: 'nada' }), { allow: false });

  await check('a written line cannot be deleted', () => deleteDoc(eventRef), { allow: false });

  await check('an event type nobody knows is refused', () =>
    setDoc(doc(collection(db, 'groups', logRef.id, 'events')), {
      type: 'purchase',
      actorUid: member.uid,
      subjectUid: null,
      detail: null,
      at: serverTimestamp(),
    }), { allow: false });

  await check('the line cannot be backdated with the client clock', () =>
    setDoc(doc(collection(db, 'groups', logRef.id, 'events')), {
      type: 'group.renamed',
      actorUid: member.uid,
      subjectUid: null,
      detail: null,
      at: new Date(),
    }), { allow: false });

  await check('a stranger cannot write in the log', async () => {
    await guestUser.ensure();
    await signInAs(guest);
    await setDoc(doc(collection(db, 'groups', logRef.id, 'events')), {
      type: 'member.joined',
      actorUid: guest.uid,
      subjectUid: guest.uid,
      detail: null,
      at: serverTimestamp(),
    });
  }, { allow: false });

  // The founder's own membership record is left behind on purpose, exactly as the main flow's
  // creator record is: no admin can delete it while it is the owner's.
  await signInAs(member);
  await deleteDoc(logRef);

  // A third member, so the gift-state checks below have somebody who is neither the buyer nor
  // an admin. Same batch shape as the join above.
  await check('a third account joins with the same invite code', async () => {
    await otherUser.ensure();
    await signInAs(other);
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupRef.id, 'members', other.uid), {
      uid: other.uid,
      displayName: 'Test Other',
      photoURL: '',
      role: 'member',
      inviteCode: code,
      joinedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      memberUids: arrayUnion(other.uid),
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'invites', code), { uses: increment(1) });
    await batch.commit();
  }, { allow: true });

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

  // Nada de una salida borra: la ficha se queda como registro de quién pasó por el grupo, y es lo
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
      buyerUids: [],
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
      buyerUids: [member.uid],
      openForMoreCollaborators: true,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  // The review's "reservation emptied by a third party": not a buyer, not an admin.
  await signInAs(other);
  await check('a third party CANNOT release somebody else reservation', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state'), {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      updatedAt: serverTimestamp(),
    }), { allow: false });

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

  // ── T12: a surprise lives in the recipient's bucket, and the recipient cannot read it ─────
  // The item is written under `recipientWishes/{rid}/surprises`, so the person it is for never
  // receives it — not "receives it with hidden fields", which is what the old single collection
  // did. What follows pins both halves: the recipient gets nothing, everybody else gets it.
  const surpriseRef = doc(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'surprises'));

  await signInAs(owner);
  await check('the author writes a surprise into a member bucket (+ its state)', async () => {
    const batch = writeBatch(db);
    batch.set(surpriseRef, {
      recipientUid: member.uid,
      createdByUid: owner.uid,
      audience: 'group',
      title: 'Sorpresa',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, surpriseRef.path + '/private/state'), {
      recipientUid: member.uid,
      status: 'available',
      isSurprise: true,
      priceCents: 2500,
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await signInAs(member);
  await check('the person it is for CANNOT read the surprise', () => getDoc(surpriseRef), { allow: false });
  await check('the person it is for CANNOT list its own bucket', () =>
    getDocs(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'surprises')), { allow: false });
  await check('the person it is for CANNOT read the surprise state', () =>
    getDoc(doc(db, surpriseRef.path + '/private/state')), { allow: false });

  await signInAs(other);
  await check('any other member CAN read the surprise and list the bucket', async () => {
    await getDoc(surpriseRef);
    await getDocs(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'surprises'));
  }, { allow: true });

  await signInAs(owner);
  await check('the author CAN edit the surprise', () =>
    updateDoc(surpriseRef, { url: 'https://example.com/sorpresa', updatedAt: serverTimestamp() }), { allow: true });

  // The surprise path carries the same purchase rules as the main list: the buyer closes the
  // purchase (and names themselves as payer), a non-buyer cannot, and the undo clears the stamp.
  const surpriseStateRef = doc(db, surpriseRef.path + '/private/state');
  await seedRaw(surpriseStateRef.path, {
    recipientUid: member.uid,
    status: 'reserved',
    isSurprise: true,
    priceCents: 2500,
    reservedByUid: other.uid,
    buyers: [{ uid: other.uid, alias: '#1', amountCents: 2500, paid: false }],
    buyerUids: [other.uid],
    openForMoreCollaborators: false,
    maxCollaborators: null,
    boughtAt: null,
    boughtByUid: null,
    paidByUid: null,
    priceConfirmedByUid: null,
    revision: 1,
    updatedAt: new Date(),
  });

  await signInAs(owner);
  await check('a non-buyer owner CANNOT close a surprise purchase', () =>
    updateDoc(surpriseStateRef, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: owner.uid,
      paidByUid: owner.uid,
      priceCents: 2500,
      openForMoreCollaborators: false,
      revision: 2,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await signInAs(other);
  await check('the buyer CAN close a surprise purchase', () =>
    updateDoc(surpriseStateRef, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: other.uid,
      paidByUid: other.uid,
      priceCents: 2500,
      openForMoreCollaborators: false,
      revision: 2,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await check('the buyer CAN undo a surprise purchase', () =>
    updateDoc(surpriseStateRef, {
      status: 'reserved',
      boughtAt: null,
      boughtByUid: null,
      paidByUid: null,
      priceConfirmedByUid: null,
      openForMoreCollaborators: false,
      revision: 3,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(owner);
  await check('the author CAN take it back, with its state', async () => {
    await deleteDoc(doc(db, surpriseRef.path + '/private/state'));
    await deleteDoc(surpriseRef);
  }, { allow: true });

  // ── T74: an idea is a proposal seen by a named few, and never by the person it is for ──────
  // The class of visibility is the path (`ideas`, not `surprises`) and the audience is a list the
  // rules can prove from the document's own fields — which is the whole reason the client's
  // `where('viewerUids','array-contains', uid())` is answerable. The recipient is kept out by both
  // halves: their own bucket is never queried for them, and the list refuses to name them.
  // The uid of every account has to be resolved before it can be named in a list; this block is
  // earlier in the script than the places that `ensure` it, and a `undefined` inside
  // `viewerUids` would write a list that reads back as "nobody else can see this".
  await ownerUser.ensure();
  await memberUser.ensure();
  await otherUser.ensure();

  const ideaRef = doc(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas'));
  const ideaFace = (viewerUids) => ({
    recipientUid: member.uid,
    createdByUid: owner.uid,
    audience: 'buyers',
    type: 'idea',
    viewerUids,
    title: 'Idea privada',
    description: null,
    category: null,
    url: null,
    imageUrl: null,
    storeName: null,
    priority: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await signInAs(owner);
  await check('the author writes an idea only they can read', () => setDoc(ideaRef, ideaFace([owner.uid])), {
    allow: true,
  });

  await check('the author CAN read it, and list it with the filter the client uses', async () => {
    await getDoc(ideaRef);
    await getDocs(
      query(
        collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas'),
        where('viewerUids', 'array-contains', owner.uid),
      ),
    );
  }, { allow: true });

  await signInAs(member);
  await check('the person the idea is for CANNOT read it', () => getDoc(ideaRef), { allow: false });
  await check('the person the idea is for CANNOT list its ideas', () =>
    getDocs(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas')), { allow: false });

  await signInAs(other);
  await check('a member who is not a viewer CANNOT read it', () => getDoc(ideaRef), { allow: false });
  await check('...and the filtered query answers "nothing", not an error', async () => {
    const found = await getDocs(
      query(
        collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas'),
        where('viewerUids', 'array-contains', other.uid),
      ),
    );
    if (!found.empty) throw new Error('the query handed over an idea it should not');
  }, { allow: true });

  await signInAs(owner);
  await check('the author CAN add a viewer afterwards', () =>
    updateDoc(ideaRef, { viewerUids: [owner.uid, other.uid], updatedAt: serverTimestamp() }), { allow: true });

  await signInAs(other);
  // Read it the way the client does — a filtered query — and not with a getDoc, which can answer
  // from a cached snapshot written before the list of viewers changed.
  await check('the new viewer CAN read it', async () => {
    const found = await getDocs(
      query(
        collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas'),
        where('viewerUids', 'array-contains', other.uid),
      ),
    );
    if (found.empty || !found.docs.some((entry) => entry.id === ideaRef.id)) {
      throw new Error('the viewer list update did not reach this document');
    }
  }, { allow: true });
  await check('but a viewer CANNOT rewrite it or its list', () =>
    updateDoc(ideaRef, { viewerUids: [other.uid] }), { allow: false });

  await signInAs(owner);
  await check('the author CAN take it back', () => deleteDoc(ideaRef), { allow: true });

  await check('an idea cannot name the person it is for as a viewer', () =>
    setDoc(doc(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas')), ideaFace([owner.uid, member.uid])), {
    allow: false,
  });
  await check('an idea cannot name somebody outside the group as a viewer', () =>
    setDoc(doc(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas')), ideaFace([owner.uid, 'some-uid-that-never-joined'])), {
    allow: false,
  });
  await check('an idea cannot leave its author out of the list', () =>
    setDoc(doc(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas')), ideaFace([member.uid])), {
    allow: false,
  });

  // An admin is not a reader (T49), and the ideas branch is where that could leak: an `isAdmin`
  // clause here would hand every admin the private proposals of the whole group.
  await check('an admin who is not a viewer still CANNOT read it', async () => {
    const seeded = doc(collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas'));
    await setDoc(seeded, ideaFace([owner.uid]));
    await updateDoc(groupRef, { adminUids: arrayUnion(other.uid), updatedAt: serverTimestamp() });
    await updateDoc(doc(db, 'groups', groupRef.id, 'members', other.uid), { role: 'admin' });
    await signInAs(other);
    await getDoc(seeded);
  }, { allow: false });

  await signInAs(owner);
  await check('...and it goes back to being unreadable once the role is taken away', async () => {
    await updateDoc(groupRef, { adminUids: arrayRemove(other.uid), updatedAt: serverTimestamp() });
    await updateDoc(doc(db, 'groups', groupRef.id, 'members', other.uid), { role: 'member' });
  }, { allow: true });

  await signInAs(owner);
  await check('an idea left over from the check is removed', async () => {
    const left = await getDocs(
      query(
        collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'ideas'),
        where('viewerUids', 'array-contains', owner.uid),
      ),
    );
    for (const entry of left.docs) await deleteDoc(entry.ref);
  }, { allow: true });

  // ── T73: subgroups and associations ────────────────────────────────────────
  // Structural data: every member reads it (a subgroup has no price and no buyer, so it cannot
  // leak a purchase), and only the owner and admins write it — a member who could edit an edge
  // could redirect someone else's gift.
  const teamOf = () => doc(collection(db, 'groups', groupRef.id, 'teams'));
  const associationOf = () => doc(collection(db, 'groups', groupRef.id, 'associations'));
  const teamBody = (over = {}) => ({
    name: 'Casa',
    memberUids: [owner.uid, member.uid],
    spendMode: 'even',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...over,
  });
  const associationBody = (over = {}) => ({
    fromUnitId: owner.uid,
    toUnitId: member.uid,
    mode: 'manual',
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...over,
  });

  const teamRef = teamOf();
  const associationRef = associationOf();

  await signInAs(owner);
  await check('the owner writes a subgroup of group members', () => setDoc(teamRef, teamBody()), { allow: true });
  await check('a subgroup cannot name somebody outside the group', () =>
    setDoc(teamOf(), teamBody({ memberUids: [owner.uid, 'some-uid-that-never-joined'] })), { allow: false });
  await check('a subgroup cannot be empty', () => setDoc(teamOf(), teamBody({ memberUids: [] })), { allow: false });
  await check('a subgroup with a spend mode the app does not know is refused', () =>
    setDoc(teamOf(), teamBody({ spendMode: 'split' })), { allow: false });

  await check('the owner writes an association between two units', () => setDoc(associationRef, associationBody()), { allow: true });
  await check('an association pointing a unit at itself is refused', () =>
    setDoc(associationOf(), associationBody({ toUnitId: owner.uid })), { allow: false });
  await check('an association with a mode the app does not know is refused', () =>
    setDoc(associationOf(), associationBody({ mode: 'random' })), { allow: false });
  await check('an association without a boolean active flag is refused', () =>
    setDoc(associationOf(), associationBody({ active: 'yes' })), { allow: false });

  await signInAs(member);
  await check('a plain member CAN read the subgroups and associations', async () => {
    await getDocs(collection(db, 'groups', groupRef.id, 'teams'));
    await getDocs(collection(db, 'groups', groupRef.id, 'associations'));
  }, { allow: true });
  await check('a plain member CANNOT write a subgroup', () => setDoc(teamOf(), teamBody()), { allow: false });
  await check('a plain member CANNOT write an association', () => setDoc(associationOf(), associationBody()), { allow: false });
  await check('a plain member CANNOT edit or delete what the owner built', async () => {
    await updateDoc(teamRef, { name: 'nope', updatedAt: serverTimestamp() });
  }, { allow: false });

  await signInAs(owner);
  await check('the owner CAN rename and then delete a subgroup, and delete its association', async () => {
    await updateDoc(teamRef, { name: 'Casa 2', updatedAt: serverTimestamp() });
    await deleteDoc(teamRef);
    await deleteDoc(associationRef);
  }, { allow: true });

  // ── B2: the recipient of the buyer space comes from the wish, not from the copy ───────
  // The request that used to hand the buyer list to the person the gift is for: a wish written
  // for the owner, with a private state that names somebody else. `create` now ties the copy to
  // the parent wish (`getAfter`, both documents arrive in one batch).
  await check('a private state whose recipient copy is off cannot be created', async () => {
    await signInAs(member);
    const face = doc(collection(db, 'groups', groupRef.id, 'wishes'));
    const batch = writeBatch(db);
    batch.set(face, {
      recipientUid: owner.uid,
      createdByUid: member.uid,
      audience: 'group',
      title: 'Seeded',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', groupRef.id, 'wishes', face.id, 'private', 'state'), {
      // The lie: the wish is the owner's, the copy says it is the member's.
      recipientUid: member.uid,
      status: 'available',
      isSurprise: true,
      priceCents: 1000,
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  await signInAs(owner);
  await check('the recipient of a wish CANNOT read its buyer space', () =>
    getDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state')), { allow: false });

  // ── M1: `strict_list` is a server rule, not a form ─────────────────────────────────────
  await signInAs(owner);
  await check('the owner switches the list to strict_list', () =>
    updateDoc(groupRef, { settings: { wishlistMode: 'strict_list' }, updatedAt: serverTimestamp() }),
    { allow: true });

  await signInAs(member);
  await check('in strict_list a member CANNOT write a wish into somebody else list', async () => {
    const face = doc(collection(db, 'groups', groupRef.id, 'wishes'));
    const batch = writeBatch(db);
    batch.set(face, {
      recipientUid: owner.uid,
      createdByUid: member.uid,
      audience: 'group',
      title: 'Not mine to add',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', groupRef.id, 'wishes', face.id, 'private', 'state'), {
      recipientUid: owner.uid,
      status: 'available',
      isSurprise: true,
      priceCents: null,
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });

  await check('in strict_list a member CAN still write their own list', async () => {
    const face = doc(collection(db, 'groups', groupRef.id, 'wishes'));
    const batch = writeBatch(db);
    batch.set(face, {
      recipientUid: member.uid,
      createdByUid: member.uid,
      audience: 'group',
      title: 'Mi lista',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', groupRef.id, 'wishes', face.id, 'private', 'state'), {
      recipientUid: member.uid,
      status: 'available',
      isSurprise: false,
      priceCents: null,
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    // The same pair the app deletes together: the state is no longer admin-only, or every
    // wish its owner deleted would leave a document nobody can reach.
    const removal = writeBatch(db);
    removal.delete(doc(db, 'groups', groupRef.id, 'wishes', face.id, 'private', 'state'));
    removal.delete(face);
    await removal.commit();
  }, { allow: true });

  await signInAs(owner);
  await check('the owner puts the list back to flexible', () =>
    updateDoc(groupRef, { settings: { wishlistMode: 'flexible' }, updatedAt: serverTimestamp() }),
    { allow: true });

  // ── M2: a wish belongs to its recipient and its creator ───────────────────────────────
  await signInAs(member);
  await check('a member CANNOT rewrite somebody else wish', () =>
    updateDoc(wishRef, { url: 'https://evil.example' }), { allow: false });

  await signInAs(owner);
  await check('the recipient CAN rewrite their own wish', () =>
    updateDoc(wishRef, { url: 'https://example.com/cafetera' }), { allow: true });

  // ── priority: a rank from 1 to 5, and nothing else ───────────────────────────────────
  // It is the recipient's own declaration and it is painted as a five-mark scale, so the range is
  // pinned at the write instead of being trusted from the form.
  await check('the recipient CAN rank their wish', () =>
    updateDoc(wishRef, { priority: 5, updatedAt: serverTimestamp() }), { allow: true });
  await check('the recipient CANNOT rank it 6', () =>
    updateDoc(wishRef, { priority: 6, updatedAt: serverTimestamp() }), { allow: false });
  await check('the recipient CANNOT rank it with a word', () =>
    updateDoc(wishRef, { priority: 'alta', updatedAt: serverTimestamp() }), { allow: false });

  await check('a wish CAN be born with a rank', () =>
    setDoc(doc(collection(db, 'groups', groupRef.id, 'wishes')), {
      recipientUid: owner.uid,
      createdByUid: owner.uid,
      audience: 'group',
      title: 'Prioridad tres',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      priority: 3,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await check('a wish CANNOT be born with rank 6', () =>
    setDoc(doc(collection(db, 'groups', groupRef.id, 'wishes')), {
      recipientUid: owner.uid,
      createdByUid: owner.uid,
      audience: 'group',
      title: 'Prioridad imposible',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      priority: 6,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }), { allow: false });

  // ── the glyph that stands in for a photo ─────────────────────────────────────────────
  // An emoji or a Material icon travels in `imageUrl` as `emoji:🎁` / `icon:home`
  // (`src/lib/symbols.ts`): the same field the photo marker uses, and these rules pin *which*
  // fields may change, never the shape of this one. These three checks hold exactly that, so a
  // future "imageUrl must be a URL" guard lights up here instead of on a phone.
  await check('a wish CAN be born identified by an emoji', () =>
    setDoc(doc(collection(db, 'groups', groupRef.id, 'wishes')), {
      recipientUid: owner.uid,
      createdByUid: owner.uid,
      audience: 'group',
      title: 'Con emoji',
      description: null,
      category: 'Cocina',
      url: null,
      imageUrl: 'emoji:🎁',
      storeName: null,
      priority: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await check('its owner CAN swap the emoji for an icon', () =>
    updateDoc(wishRef, { imageUrl: 'icon:home', updatedAt: serverTimestamp() }), { allow: true });

  await check('its owner CAN take the glyph away again', () =>
    updateDoc(wishRef, { imageUrl: null, updatedAt: serverTimestamp() }), { allow: true });

  // ── the photo a person picked off their phone ────────────────────────────────────────
  // `imageUrl == 'media'` is a pointer to this document, not a URL, and the document is a data
  // URL because this project has no Storage bucket. Shape and ceiling are pinned server-side: the
  // client re-encodes before it writes, so the rule is what refuses a full-size phone photo from a
  // hand-crafted request.
  const jpeg = 'data:image/jpeg;base64,Z2lmdHNjcmFmdC1waG90bw==';
  const photoDoc = (wishId) => doc(db, 'groups', groupRef.id, 'wishes', wishId, 'media', 'photo');
  const photoPayload = (dataUrl) => ({ dataUrl, updatedAt: serverTimestamp() });

  await signInAs(owner);
  await check('the list owner CAN store a photo for their wish', () =>
    setDoc(photoDoc(wishRef.id), photoPayload(jpeg)), { allow: true });

  await check('a photo that is not an image data URL is refused', () =>
    setDoc(photoDoc(wishRef.id), photoPayload('data:text/html;base64,PHNjcmlwdD4=')), { allow: false });

  await check('a photo over the size ceiling is refused', () =>
    setDoc(photoDoc(wishRef.id), photoPayload(`data:image/jpeg;base64,${'A'.repeat(600001)}`)),
    { allow: false });

  await check('a photo with extra fields is refused', () =>
    setDoc(photoDoc(wishRef.id), { ...photoPayload(jpeg), owner: owner.uid }), { allow: false });

  await signInAs(member);
  await check('any member CAN read the photo of a wish', () => getDoc(photoDoc(wishRef.id)), { allow: true });
  await check('a member CANNOT put a photo in somebody else list', () =>
    setDoc(photoDoc(wishRef.id), photoPayload(jpeg)), { allow: false });

  // A surprise's photo follows the surprise, not the group: the person it is for must not see it.
  await signInAs(owner);
  const photoSurprise = doc(
    collection(db, 'groups', groupRef.id, 'recipientWishes', member.uid, 'surprises'),
  );
  await setDoc(photoSurprise, {
    recipientUid: member.uid,
    createdByUid: owner.uid,
    audience: 'group',
    title: 'Sorpresa con foto',
    description: null,
    category: null,
    url: null,
    imageUrl: 'media',
    storeName: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await check('its author CAN store a photo on a surprise', () =>
    setDoc(doc(db, `${photoSurprise.path}/media/photo`), photoPayload(jpeg)), { allow: true });

  await signInAs(member);
  await check('the person a surprise is for CANNOT read its photo', () =>
    getDoc(doc(db, `${photoSurprise.path}/media/photo`)), { allow: false });

  await signInAs(other);
  await check('a co-member CANNOT write a photo on somebody else surprise', () =>
    setDoc(doc(db, `${photoSurprise.path}/media/photo`), photoPayload(jpeg)), { allow: false });

  await signInAs(owner);
  await check('its author CAN take the surprise photo away', () =>
    deleteDoc(doc(db, `${photoSurprise.path}/media/photo`)), { allow: true });
  await deleteDoc(photoSurprise);

  await signInAs(owner);
  await check('the list owner CAN remove their wish photo', () =>
    deleteDoc(photoDoc(wishRef.id)), { allow: true });

  // ── B4: the state machine and the money ───────────────────────────────────────────────
  // The wish above is `reserved` by the member. A purchase is confirmed by a buyer, and after
  // that the reservation is not something the group gets to empty.
  await signInAs(member);
  await check('a buyer CAN confirm the purchase', () =>
    updateDoc(stateRef, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: member.uid,
      paidByUid: member.uid,
      buyerUids: [member.uid],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(other);
  await check('a co-member CANNOT empty a bought reservation', () =>
    updateDoc(stateRef, {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await check('a co-member CANNOT reprice somebody else gift', () =>
    updateDoc(stateRef, { priceCents: 1, updatedAt: serverTimestamp() }), { allow: false });

  await signInAs(member);
  await check('a buyer CANNOT reprice the present either', () =>
    updateDoc(stateRef, { priceCents: 1, updatedAt: serverTimestamp() }), { allow: false });

  await check('a buyer CANNOT walk a bought gift back to available', () =>
    updateDoc(stateRef, {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      updatedAt: serverTimestamp(),
    }), { allow: false });

  // ── B4 (round 2): who the caller is comes from the STORED document ────────────────────
  // The "same status" branch used to ask `request.resource.data.buyerUids`, which is the
  // payload the caller writes: any co-member named themselves there in the same write and
  // then rewrote every row of a gift that was already bought. The row's `paid` flag is the
  // part `priceCents` did not cover.
  await signInAs(member);
  await check('a buyer CAN mark their own contribution paid', () =>
    updateDoc(stateRef, {
      buyers: [{ uid: member.uid, alias: '#1', amountCents: 2000, paid: true }],
      buyerUids: [member.uid],
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(other);
  await check('a co-member CANNOT rewrite the buyers of a bought gift', () =>
    updateDoc(stateRef, {
      buyers: [{ uid: other.uid, alias: '#1', amountCents: 0, paid: true }],
      buyerUids: [other.uid],
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await check('a co-member CANNOT insert themselves into a bought gift', () =>
    updateDoc(stateRef, {
      buyers: [
        { uid: member.uid, alias: '#1', amountCents: 2000, paid: true },
        { uid: other.uid, alias: '#2', amountCents: 0, paid: false },
      ],
      buyerUids: [member.uid, other.uid],
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await check('a co-member CANNOT clear the paid flag of the real buyer', () =>
    updateDoc(stateRef, {
      buyers: [{ uid: member.uid, alias: '#1', amountCents: 2000, paid: false }],
      // Naming themselves is what made the old branch believe they were a buyer.
      buyerUids: [member.uid, other.uid],
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await check('a co-member CANNOT flip the surprise flag of somebody else gift', () =>
    updateDoc(stateRef, { isSurprise: false, updatedAt: serverTimestamp() }), { allow: false });

  // A second wish, this one for the member, so an admin who is not the recipient can be shown
  // reopening a purchase: bought → reserved is the only way back, and it is the admin's.
  await signInAs(owner);
  await check('the owner creates a wish for the member', async () => {
    const batch = writeBatch(db);
    batch.set(wish2Ref, {
      recipientUid: member.uid,
      createdByUid: owner.uid,
      audience: 'group',
      title: 'Taza',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(state2Ref, {
      recipientUid: member.uid,
      status: 'available',
      revision: 0,
      isSurprise: false,
      priceCents: 1500,
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await signInAs(member);
  await check('the member CANNOT read the buyer space of the wish that is for them', () =>
    getDoc(state2Ref), { allow: false });

  await signInAs(other);
  async function writeReservedState(revision, reservedByUid, buyerUid = other.uid) {
    const batch = writeBatch(db);
    batch.set(state2Ref, {
      recipientUid: member.uid,
      status: 'reserved',
      revision,
      reservedByUid,
      buyers: [{ uid: buyerUid, alias: '#1', amountCents: 1500, paid: false }],
      buyerUids: [buyerUid],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    });
  }

  const state2Event1 = doc(db, 'groups', groupRef.id, 'ledger', other.uid, 'events', `${wish2Ref.id}_1`);
  const state2Event2 = doc(db, 'groups', groupRef.id, 'ledger', other.uid, 'events', `${wish2Ref.id}_2`);
  await check('a member CAN reserve an available wish with its ledger event atomically', async () => {
    const batch = writeBatch(db);
    batch.update(state2Ref, {
      status: 'reserved',
      revision: 1,
      reservedByUid: other.uid,
      buyers: [{ uid: other.uid, alias: '#1', amountCents: 1500, paid: false }],
      buyerUids: [other.uid],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    });
    batch.set(state2Event1, {
      wishId: wish2Ref.id,
      recipientUid: member.uid,
      isSurprise: false,
      revision: 1,
      buyerUid: other.uid,
      actorUid: other.uid,
      fromStatus: 'available',
      toStatus: 'reserved',
      amountCents: 1500,
      deltaBoughtCents: 0,
      deltaReservedCents: 1500,
      reason: null,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await check('the buyer CAN read their own ledger event', () => getDoc(state2Event1), { allow: true });
  await signInAs(owner);
  await check('an admin CANNOT read another buyer ledger event', () => getDoc(state2Event1), { allow: false });


  await check('a buyer CANNOT seed the reserved state of a wish they do not own', async () => {
    const batch = writeBatch(db);
    batch.update(state2Ref, {
      status: 'reserved',
      revision: 1,
      reservedByUid: other.uid,
      buyers: [{ uid: other.uid, alias: '#1', amountCents: 1500, paid: false }],
      buyerUids: [other.uid],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    });
    batch.set(state2Event1, {
      wishId: wish2Ref.id, recipientUid: member.uid, isSurprise: false, revision: 1,
      buyerUid: other.uid, actorUid: other.uid, fromStatus: 'available', toStatus: 'reserved',
      amountCents: 1500, deltaBoughtCents: 0, deltaReservedCents: 1500,
      reason: null, createdAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: false });
  await signInAs(other);
  await check('a buyer CANNOT create an orphan ledger event', () => setDoc(
    doc(db, 'groups', groupRef.id, 'ledger', other.uid, 'events', `${wish2Ref.id}_orphan`),
    {
      wishId: wish2Ref.id,
      recipientUid: member.uid,
      isSurprise: false,
      revision: 99,
      buyerUid: other.uid,
      actorUid: other.uid,
      fromStatus: 'reserved',
      toStatus: 'reserved',
      amountCents: 1500,
      deltaBoughtCents: 0,
      deltaReservedCents: 0,
      reason: null,
      createdAt: serverTimestamp(),
    },
  ), { allow: false });

  await check('a buyer CAN confirm the purchase of the second wish', () =>
    updateDoc(state2Ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: other.uid,
      paidByUid: other.uid,
      buyerUids: [other.uid],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  // The recipient of *this* wish is `member`, so the co-member who undoes it is the creator: the
  // point of the case is that it is nobody's purchase, not that the blind person may touch it.
  await signInAs(owner);
  // Since 2026-12-17 undoing a purchase is organisational, not a privilege: the group is looking at
  // the same present on the same evening and whoever notices the mistake taps it back.
  await check('a co-member CAN undo a purchase somebody else marked bought', () =>
    updateDoc(state2Ref, {
      status: 'reserved',
      boughtAt: null,
      boughtByUid: null,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(other);
  await check('the buyer who marked it bought CAN undo the purchase', () =>
    updateDoc(state2Ref, {
      status: 'reserved',
      boughtAt: null,
      boughtByUid: null,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await check('and CAN mark it bought again afterwards', () =>
    updateDoc(state2Ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: other.uid,
      paidByUid: other.uid,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(owner);
  await check('the admin CANNOT wipe a bought gift back to available', () =>
    updateDoc(state2Ref, {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await check('an admin CAN reverse a purchase too, and no reason is asked for any more', async () => {
    const batch = writeBatch(db);
    batch.update(state2Ref, {
      status: 'reserved',
      revision: 2,
      boughtAt: null,
      boughtByUid: null,
      updatedAt: serverTimestamp(),
    });
    batch.set(state2Event2, {
      wishId: wish2Ref.id, recipientUid: member.uid, isSurprise: false, revision: 2,
      buyerUid: other.uid, actorUid: owner.uid, fromStatus: 'bought', toStatus: 'reserved',
      amountCents: 1500, deltaBoughtCents: -1500, deltaReservedCents: 1500,
      reason: null, createdAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await check('the admin CAN release a reservation afterwards', () =>
    updateDoc(state2Ref, {
      status: 'available',
      reservedByUid: null,
      buyers: [],
      buyerUids: [],
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  // Price correction lives in its own rule since round 3: folded into the state-machine chain
  // it was unreachable (the evaluation hit Firestore's 1,000-expression ceiling), so the two
  // denials above were passing for the wrong reason. This is the positive counterpart.
  await check('the admin CAN correct the price of a gift', () =>
    updateDoc(state2Ref, { priceCents: 1800, updatedAt: serverTimestamp() }), { allow: true });

  // ── B4 (round 2): joining a pooled reservation ────────────────────────────────────────
  // The joining branch is the only one that may add a row: one row more, and it is the
  // caller's. Without it the pooling that `joinWish` implements would simply be forbidden.
  await signInAs(owner);
  await check('a member CAN open the second wish to collaborators', () =>
    updateDoc(state2Ref, {
      status: 'reserved',
      reservedByUid: owner.uid,
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: 1500, paid: false }],
      buyerUids: [owner.uid],
      openForMoreCollaborators: true,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(other);
  await check('a member CAN join an open reservation', () =>
    updateDoc(state2Ref, {
      buyers: [
        { uid: owner.uid, alias: '#1', amountCents: 1500, paid: false },
        { uid: other.uid, alias: '#2', amountCents: 500, paid: false },
      ],
      buyerUids: [owner.uid, other.uid],
      updatedAt: serverTimestamp(),
    }), { allow: true });

  await check('a buyer CANNOT close the purchase naming the other buyer as payer', () =>
    updateDoc(state2Ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: other.uid,
      paidByUid: owner.uid,
      priceCents: 2400,
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  // Closing the purchase is not a back door to rewrite the mirror: a buyer who drops their
  // co-buyer here would lock that person out of their own row on the next write.
  await check('a buyer CANNOT close the purchase while dropping a co-buyer from the mirror', () =>
    updateDoc(state2Ref, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: other.uid,
      buyers: [
        { uid: owner.uid, alias: '#1', amountCents: 1500, paid: false },
        { uid: other.uid, alias: '#2', amountCents: 500, paid: false },
      ],
      buyerUids: [other.uid],
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await signInAs(owner);
  await check('a buyer CANNOT add two rows to a reservation in one write', () =>
    updateDoc(state2Ref, {
      buyers: [
        { uid: owner.uid, alias: '#1', amountCents: 1500, paid: false },
        { uid: other.uid, alias: '#2', amountCents: 500, paid: false },
        { uid: member.uid, alias: '#3', amountCents: 0, paid: false },
      ],
      buyerUids: [owner.uid, other.uid, member.uid],
      updatedAt: serverTimestamp(),
    }), { allow: false });


  // ── what a reservation could not do (owner, 2026-12-17) ────────────────────────────────
  // Four moves the state machine was missing: walking out with your own row, flipping "solo yo"
  // and "con más gente" after the fact, closing the purchase (the payer, with the real total) and
  // undoing it (any buyer or admin). Each is a branch of its own, so each gets its own checks here.
  const wish3Ref = doc(collection(db, 'groups', groupRef.id, 'wishes'));
  const state3Ref = doc(db, 'groups', groupRef.id, 'wishes', wish3Ref.id, 'private', 'state');

  await signInAs(member);
  await check('a wish for one member exists, with its buyer space', async () => {
    const batch = writeBatch(db);
    batch.set(wish3Ref, {
      recipientUid: member.uid, createdByUid: member.uid, audience: 'group',
      title: 'Fondo común', description: null, category: null, url: null, imageUrl: null,
      storeName: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    batch.set(state3Ref, {
      recipientUid: member.uid, status: 'available', isSurprise: false, priceCents: 3000,
      reservedByUid: null, buyers: [], buyerUids: [], openForMoreCollaborators: false,
      maxCollaborators: null, revision: 0, boughtAt: null, boughtByUid: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await signInAs(owner);
  await check('a member reserves it on their own, closed', () =>
    updateDoc(state3Ref, {
      status: 'reserved', revision: 1, reservedByUid: owner.uid,
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: 3000, paid: false }],
      buyerUids: [owner.uid], openForMoreCollaborators: false, updatedAt: serverTimestamp(),
    }), { allow: true });

  // "Solo yo" → "con más gente": the switch the form never offered after the reservation.
  await check('the reserver CAN open a closed reservation afterwards', () =>
    updateDoc(state3Ref, { openForMoreCollaborators: true, revision: 2, updatedAt: serverTimestamp() }),
    { allow: true });

  await signInAs(other);
  await check('somebody who did not reserve it CANNOT flip the switch', () =>
    updateDoc(state3Ref, { openForMoreCollaborators: false, revision: 3, updatedAt: serverTimestamp() }),
    { allow: false });

  // The purchase, now only by the payer, who is a buyer (owner, 2026-12-18): a plain member who
  // is not in the gift cannot close it, and neither can a buyer closing on someone else's behalf.
  // The caller is `other`; `owner` is the admin and the buyer.
  await check('a plain member CANNOT close the purchase of a gift they are not in', () =>
    updateDoc(state3Ref, {
      status: 'bought', boughtAt: serverTimestamp(), boughtByUid: other.uid,
      paidByUid: owner.uid,
      priceCents: 2400,
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: 2400, paid: false }],
      buyerUids: [owner.uid], openForMoreCollaborators: false, revision: 3,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  // The payer has to be one of the buyers: marking a purchase is not paying for it, and a name
  // outside the gift would create a debt nobody can owe.
  await signInAs(owner);
  await check('the buyer CANNOT close it naming a payer who is not a buyer', () =>
    updateDoc(state3Ref, {
      status: 'bought', boughtAt: serverTimestamp(), boughtByUid: owner.uid,
      paidByUid: other.uid,
      priceCents: 2400,
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: 2400, paid: false }],
      buyerUids: [owner.uid], openForMoreCollaborators: false, revision: 3,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await check('the buyer CAN close the purchase with the real total and who paid', () =>
    updateDoc(state3Ref, {
      status: 'bought', boughtAt: serverTimestamp(), boughtByUid: owner.uid,
      paidByUid: owner.uid,
      priceCents: 2400,
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: 2400, paid: false }],
      buyerUids: [owner.uid], openForMoreCollaborators: false, revision: 3,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  // Undoing it, with the ledger event the client writes and a reason nobody is obliged to give.
  // A plain member who is not in it cannot flip a bought gift back either.
  await signInAs(other);
  await check('a plain member CANNOT undo a purchase they are not part of', () =>
    updateDoc(state3Ref, {
      status: 'reserved', boughtAt: null, boughtByUid: null, paidByUid: null, revision: 4,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await signInAs(owner);
  await check('a buyer CAN undo it, with a note the ledger keeps', async () => {
    const batch = writeBatch(db);
    batch.update(state3Ref, {
      status: 'reserved', boughtAt: null, boughtByUid: null, paidByUid: null, revision: 4,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', groupRef.id, 'ledger', owner.uid, 'events', `${wish3Ref.id}_4`), {
      wishId: wish3Ref.id, recipientUid: member.uid, isSurprise: false, revision: 4,
      buyerUid: owner.uid, actorUid: owner.uid, fromStatus: 'bought', toStatus: 'reserved',
      amountCents: 2400, deltaBoughtCents: -2400, deltaReservedCents: 2400,
      reason: 'El ticket era otro', createdAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await signInAs(member);
  await check('the person the gift is for CANNOT close it (they never see the buyer space)', () =>
    updateDoc(state3Ref, {
      status: 'bought', boughtAt: serverTimestamp(), boughtByUid: member.uid, revision: 5,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  // The last one out returns the gift to the list, and they do not need to be the reserver for it.
  await signInAs(other);
  await check('a buyer who joined CANNOT empty a reservation whose author is still inside', () =>
    updateDoc(state3Ref, {
      status: 'available', reservedByUid: null, buyers: [], buyerUids: [], revision: 5,
      openForMoreCollaborators: false, maxCollaborators: null, updatedAt: serverTimestamp(),
    }), { allow: false });

  await signInAs(owner);
  await check('the last buyer out CAN return the gift to the list', () =>
    updateDoc(state3Ref, {
      status: 'available', reservedByUid: null, buyers: [], buyerUids: [],
      openForMoreCollaborators: false, maxCollaborators: null, boughtAt: null, boughtByUid: null,
      revision: 5, updatedAt: serverTimestamp(),
    }), { allow: true });

  // Walking out of a shared gift: your row, and only yours.
  const wish4Ref = doc(collection(db, 'groups', groupRef.id, 'wishes'));
  const state4Ref = doc(db, 'groups', groupRef.id, 'wishes', wish4Ref.id, 'private', 'state');

  await signInAs(member);
  await check('a second wish to pool exists', async () => {
    const batch = writeBatch(db);
    batch.set(wish4Ref, {
      recipientUid: member.uid, createdByUid: member.uid, audience: 'group',
      title: 'Regalo a medias', description: null, category: null, url: null, imageUrl: null,
      storeName: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    batch.set(state4Ref, {
      recipientUid: member.uid, status: 'available', isSurprise: false, priceCents: 3000,
      reservedByUid: null, buyers: [], buyerUids: [], openForMoreCollaborators: false,
      maxCollaborators: null, revision: 0, boughtAt: null, boughtByUid: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });

  await signInAs(owner);
  await check('two members put their name in it', async () => {
    await updateDoc(state4Ref, {
      status: 'reserved', revision: 1, reservedByUid: owner.uid,
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: 1500, paid: false }],
      buyerUids: [owner.uid], openForMoreCollaborators: true, updatedAt: serverTimestamp(),
    });
    await signInAs(other);
    await updateDoc(state4Ref, {
      buyers: [
        { uid: owner.uid, alias: '#1', amountCents: 1500, paid: false },
        { uid: other.uid, alias: '#2', amountCents: 1500, paid: false },
      ],
      buyerUids: [owner.uid, other.uid], revision: 2, updatedAt: serverTimestamp(),
    });
  }, { allow: true });

  await check('a buyer walks out with their own row, and the gift stays reserved for the other', () =>
    updateDoc(state4Ref, {
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: 1500, paid: false }],
      buyerUids: [owner.uid], reservedByUid: owner.uid, revision: 3, updatedAt: serverTimestamp(),
    }), { allow: true });

  await check('a buyer CANNOT take somebody else row out with their own', () =>
    updateDoc(state4Ref, {
      buyers: [], buyerUids: [], revision: 4, updatedAt: serverTimestamp(),
    }), { allow: false });

  await signInAs(owner);
  await check('the buyer who is not the author CANNOT hand the reservation to nobody', () =>
    updateDoc(state4Ref, {
      reservedByUid: null, revision: 4, updatedAt: serverTimestamp(),
    }), { allow: false });

  // ── the number of wishes hidden from somebody ─────────────────────────────────────────
  // The recipient is denied every surprise document, so a number in its own document is the only
  // thing that crosses that wall: it starts at one, moves by one, never goes below zero, and the
  // person it is hidden from can read it but not write it.
  const counterDoc = doc(db, 'groups', groupRef.id, 'hidden', member.uid);
  await signInAs(owner);
  await check('a member CAN count the first hidden wish of somebody else', () =>
    setDoc(counterDoc, { count: 1, updatedAt: serverTimestamp() }), { allow: true });

  await check('and CAN add one more', () =>
    updateDoc(counterDoc, { count: 2, updatedAt: serverTimestamp() }), { allow: true });

  await check('but CANNOT jump by two', () =>
    updateDoc(counterDoc, { count: 4, updatedAt: serverTimestamp() }), { allow: false });

  await check('and CANNOT write a negative count', () =>
    updateDoc(counterDoc, { count: -1, updatedAt: serverTimestamp() }), { allow: false });

  await check('removing one is allowed too', () =>
    updateDoc(counterDoc, { count: 1, updatedAt: serverTimestamp() }), { allow: true });

  await check('the counter cannot be born at two', () =>
    setDoc(doc(db, 'groups', groupRef.id, 'hidden', other.uid), { count: 2, updatedAt: serverTimestamp() }),
    { allow: false });

  await signInAs(member);
  await check('the person it is hidden from CAN read the number', () => getDoc(counterDoc), { allow: true });
  await check('but CANNOT write it', () =>
    updateDoc(counterDoc, { count: 0, updatedAt: serverTimestamp() }), { allow: false });

  // Exactly what the client sends when somebody adds a surprise: `increment(1)` with `merge`, on a
  // document that may not exist yet. The cases above write a literal number, and a literal number
  // is not what the app writes — if the rules engine sees the increment as anything other than the
  // resolved integer, the whole batch of a surprise is denied and the form says "the rules are not
  // deployed". This is that case, and it is why it is here.
  await signInAs(owner);
  await check('the counter as the CLIENT writes it (increment + merge) CAN be born', () =>
    setDoc(doc(db, 'groups', groupRef.id, 'hidden', other.uid), {
      count: increment(1), updatedAt: serverTimestamp(),
    }, { merge: true }), { allow: true });

  await check('and CAN be incremented again the same way', () =>
    setDoc(doc(db, 'groups', groupRef.id, 'hidden', other.uid), {
      count: increment(1), updatedAt: serverTimestamp(),
    }, { merge: true }), { allow: true });

  await check('and CAN be decremented the same way when a surprise is deleted', () =>
    setDoc(doc(db, 'groups', groupRef.id, 'hidden', other.uid), {
      count: increment(-1), updatedAt: serverTimestamp(),
    }, { merge: true }), { allow: true });

  // ── B4 (round 3): the row-edit branch pins who reserved ───────────────────────────────
  // It pinned the row count and the mirror but left `reservedByUid` free, so a buyer who
  // joined (not the reserver) could name themselves reserver in one write and then release
  // somebody else's reservation in the next — the guard the card asked for.
  await signInAs(other);
  await check('a co-buyer CANNOT make themselves the reserver', () =>
    updateDoc(state2Ref, { reservedByUid: other.uid, updatedAt: serverTimestamp() }),
    { allow: false });

  // ── B4 (round 2): a reservation written before `buyerUids` existed ────────────────────
  // No client can produce this shape any more (the create requires `buyerUids: []`), so it is
  // seeded with the rules bypassed: it is the document the deployed rules left in production,
  // and its reserver must still be able to confirm it.
  const legacyWishId = 'before-the-mirror';
  let legacySeeded = false;
  try {
    legacySeeded =
      (await seedRaw(`groups/${groupRef.id}/wishes/${legacyWishId}`, {
        recipientUid: other.uid,
        createdByUid: other.uid,
        audience: 'group',
        title: 'Reserva anterior al espejo',
        description: null,
        category: null,
        url: null,
        imageUrl: null,
        storeName: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })) &&
      (await seedRaw(`groups/${groupRef.id}/wishes/${legacyWishId}/private/state`, {
        recipientUid: other.uid,
        status: 'reserved',
        isSurprise: true,
        priceCents: 3000,
        reservedByUid: member.uid,
        buyers: [{ uid: member.uid, alias: '#1', amountCents: 3000, paid: false }],
        openForMoreCollaborators: false,
        maxCollaborators: null,
        updatedAt: new Date(),
      }));
  } catch (error) {
    console.log(`skip  | seeding the legacy reservation failed: ${error.message}`);
  }

  if (legacySeeded) {
    const legacyState = doc(db, 'groups', groupRef.id, 'wishes', legacyWishId, 'private', 'state');
    await signInAs(member);
    await check('the reserver of a reservation without buyerUids CAN still confirm it', () =>
      updateDoc(legacyState, {
        status: 'bought',
        boughtAt: serverTimestamp(),
        boughtByUid: member.uid,
        paidByUid: member.uid,
        buyerUids: [member.uid],
        updatedAt: serverTimestamp(),
      }), { allow: true });

    await signInAs(other);
    await check('that migration branch does not let a co-member close it', () =>
      updateDoc(legacyState, {
        status: 'reserved',
        updatedAt: serverTimestamp(),
      }), { allow: false });
  }

  // ── B4 (round 3): a legacy reservation is joinable only once its mirror is complete ───
  // `buyerUids` did not exist under the rules deployed until now, so a pooled reservation in
  // production has `buyers` and no mirror. Its reserver may seed it, but only complete:
  // otherwise a newcomer could write a mirror that names only themselves and lock the real
  // buyer out of their own row (the hole the reviewer reproduced).
  const legacyPoolId = 'legacy-pool';
  const legacyHoleId = 'legacy-pool-hole';

  async function seedLegacyPool(id, title) {
    const faceOk = await seedRaw(`groups/${groupRef.id}/wishes/${id}`, {
      recipientUid: owner.uid,
      createdByUid: member.uid,
      audience: 'group',
      title,
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    if (!faceOk) return false;
    return seedRaw(`groups/${groupRef.id}/wishes/${id}/private/state`, {
      recipientUid: owner.uid,
      status: 'reserved',
      isSurprise: false,
      priceCents: 4000,
      reservedByUid: member.uid,
      buyers: [{ uid: member.uid, alias: '#1', amountCents: 4000, paid: false }],
      openForMoreCollaborators: true,
      maxCollaborators: null,
      updatedAt: new Date(),
    });
  }

  let poolSeeded = false;
  let holeSeeded = false;
  try {
    poolSeeded = await seedLegacyPool(legacyPoolId, 'Reserva antigua abierta');
  } catch (error) {
    console.log(`skip  | seeding a legacy pooled reservation failed: ${error.message}`);
  }
  try {
    holeSeeded = await seedLegacyPool(legacyHoleId, 'Reserva antigua sin espejo');
  } catch (error) {
    console.log(`skip  | seeding the legacy hole reservation failed: ${error.message}`);
  }

  if (poolSeeded) {
    const poolState = doc(db, 'groups', groupRef.id, 'wishes', legacyPoolId, 'private', 'state');
    await signInAs(member);
    await check('the reserver CAN seed a complete uid mirror on a legacy reservation', () =>
      updateDoc(poolState, { buyerUids: [member.uid], updatedAt: serverTimestamp() }),
      { allow: true });
    await signInAs(other);
    await check('a member CAN join a legacy reservation once the mirror is complete', () =>
      updateDoc(poolState, {
        buyers: [
          { uid: member.uid, alias: '#1', amountCents: 4000, paid: false },
          { uid: other.uid, alias: '#2', amountCents: 500, paid: false },
        ],
        buyerUids: [member.uid, other.uid],
        updatedAt: serverTimestamp(),
      }), { allow: true });
  }

  if (holeSeeded) {
    const holeState = doc(db, 'groups', groupRef.id, 'wishes', legacyHoleId, 'private', 'state');
    await signInAs(other);
    await check('a member CANNOT join a legacy reservation naming only themselves', () =>
      updateDoc(holeState, {
        buyers: [
          { uid: member.uid, alias: '#1', amountCents: 4000, paid: false },
          { uid: other.uid, alias: '#2', amountCents: 0, paid: false },
        ],
        // The mirror the old join branch accepted: it names the newcomer and drops the buyer
        // who was already in the reservation.
        buyerUids: [other.uid],
        updatedAt: serverTimestamp(),
      }), { allow: false });
  }

  // ── nit (round 3): the recipient cannot re-seed the buyer space of an existing wish ────
  // The create rule now mirrors read/update: the recipient is excluded, except for the face
  // born in the same batch (writing your own list writes its empty state too).
  const freshWishId = 'fresh-state-target';
  const reseedWishId = 'reseed-attempt';
  let freshSeeded = false;
  let reseedSeeded = false;
  const seedBareFace = (id) =>
    seedRaw(`groups/${groupRef.id}/wishes/${id}`, {
      recipientUid: owner.uid,
      createdByUid: member.uid,
      audience: 'group',
      title: 'Cara sin estado',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  try {
    freshSeeded = await seedBareFace(freshWishId);
  } catch (error) {
    console.log(`skip  | seeding the fresh face failed: ${error.message}`);
  }
  try {
    reseedSeeded = await seedBareFace(reseedWishId);
  } catch (error) {
    console.log(`skip  | seeding the re-seed face failed: ${error.message}`);
  }

  const emptyState = {
    status: 'available',
    isSurprise: false,
    priceCents: 900,
    reservedByUid: null,
    buyers: [],
    buyerUids: [],
    openForMoreCollaborators: false,
    maxCollaborators: null,
    updatedAt: serverTimestamp(),
  };

  if (freshSeeded) {
    const freshState = doc(db, 'groups', groupRef.id, 'wishes', freshWishId, 'private', 'state');
    await signInAs(member);
    await check('a member CAN seed the state of an existing wish they do not own', () =>
      setDoc(freshState, emptyState), { allow: true });
  }

  if (reseedSeeded) {
    const reseedState = doc(db, 'groups', groupRef.id, 'wishes', reseedWishId, 'private', 'state');
    await signInAs(owner);
    await check('the recipient CANNOT seed a buyer space onto an existing wish', () =>
      setDoc(reseedState, emptyState), { allow: false });
  }

  // ── m3: an invite belongs to the group its author owns ────────────────────────────────
  await signInAs(member);
  await check('a member CANNOT mint an invite for a group they do not own', () =>
    setDoc(doc(db, 'invites', `${code.slice(0, 5)}Y`), {
      groupId: groupRef.id,
      groupName: 'Not theirs',
      createdByUid: member.uid,
      createdAt: serverTimestamp(),
      revoked: false,
      uses: 0,
    }), { allow: false });

  // The B1 case of the review — `assignments` read by a non-owner — cannot be expressed until
  // the draw leaves the group document for `groups/{gid}/assignments/{giverUid}`; that is a
  // data-shape decision (architect card), not a condition on the current paths.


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

  // ── the anchor and the brake: the shape the rules accept ────────────────────
  // Settings drive the wish and price branches below, so a malformed map used to fall through
  // to a permissive default instead of failing at the write. Known fields are pinned here, and
  // the anchor is one of the three the client knows.
  const settingsWith = (changes) => ({
    settings: {
      mode: 'custom',
      maxGifts: null,
      minGifts: null,
      maxBudgetCents: 8000,
      minBudgetCents: null,
      budgetScope: 'gift',
      budgetMode: 'strict',
      maxSpendPerGiverCents: null,
      enableMoneyTracking: true,
      allowCollaborations: true,
      maxCollaboratorsPerGift: 3,
      visibilityMode: 'hidden',
      wishlistMode: 'flexible',
      ...changes,
    },
    updatedAt: serverTimestamp(),
  });

  await signInAs(member);
  await check('admin CAN anchor the money on the recipient and keep a brake', () =>
    updateDoc(groupRef, settingsWith({ budgetScope: 'recipient', maxSpendPerGiverCents: 12000 })),
    { allow: true });

  await check('admin CAN store the v2 birthday-pot dimensions', () =>
    updateDoc(groupRef, settingsWith({
      mode: 'birthday_pot', topology: 'many_to_one', participantUnit: 'individual',
      accountingScope: 'per_recipient', amountMode: 'equal_pot', giftCountMode: 'unlimited',
      giftCountUnit: null, subgroupMultiplier: null, splitMode: 'even', potTargetCents: 50000,
      activeParticipantCount: 6,
    })), { allow: true });
  await check('admin CANNOT pair an unassigned topology with a recipient budget', () =>
    updateDoc(groupRef, settingsWith({ topology: 'unassigned', accountingScope: 'per_recipient' })),
    { allow: false });
  await check('admin CANNOT store an unknown accounting scope', () =>
    updateDoc(groupRef, settingsWith({ accountingScope: 'per-donor' })), { allow: false });
  await check('admin CANNOT store an unknown topology', () =>
    updateDoc(groupRef, settingsWith({ topology: 'star' })), { allow: false });
  await check('admin CAN store the collective present mode in a team Secret Santa', () =>
    updateDoc(groupRef, settingsWith({
      mode: 'secret_santa', topology: 'one_to_one', allowCollaborations: true,
      participantUnit: 'subgroup', teamGiftMode: 'collective', enableCoordination: true,
    })), { allow: true });
  await check('admin CANNOT store an unknown collective gift mode', () =>
    updateDoc(groupRef, settingsWith({ teamGiftMode: 'surprise-me' })), { allow: false });

  await check('admin CANNOT pair an individual unit with a subgroup multiplier', () =>
    updateDoc(groupRef, settingsWith({ subgroupMultiplier: 'per_emitter_member' })), { allow: false });
  await check('admin CANNOT store fixed amount mode with unequal bounds', () =>
    updateDoc(groupRef, settingsWith({ amountMode: 'fixed', minBudgetCents: 100, maxBudgetCents: 200 })),
    { allow: false });
  await check('admin CANNOT store an exact gift count with unequal bounds', () =>
    updateDoc(groupRef, settingsWith({ giftCountMode: 'exact', minGifts: 1, maxGifts: 2 })),
    { allow: false });

  // Negative cases next to the positive one: a later widening of the shape fails here.
  await check('admin CANNOT store an anchor nobody knows', () =>
    updateDoc(groupRef, settingsWith({ budgetScope: 'per-donor' })), { allow: false });
  await check('admin CANNOT store a negative amount', () =>
    updateDoc(groupRef, settingsWith({ maxBudgetCents: -1 })), { allow: false });
  await check('admin CANNOT store a gift count the app refuses', () =>
    updateDoc(groupRef, settingsWith({ maxGifts: 99 })), { allow: false });
  await check('admin CANNOT store a brake that is not a number', () =>
    updateDoc(groupRef, settingsWith({ maxSpendPerGiverCents: '12' })), { allow: false });

  // Back to the per-gift anchor, strictly, for the ceiling cases below.
  await check('admin CAN pin the money to the price of one gift', () =>
    updateDoc(groupRef, settingsWith({})), { allow: true });

  // ── a single gift cannot be priced above the ceiling ────────────────────────
  await signInAs(owner);
  await check('a list owner CANNOT price their wish above the per-gift ceiling', () =>
    updateDoc(stateRef, { priceCents: 8001, updatedAt: serverTimestamp() }), { allow: false });
  await check('a list owner CAN price it exactly at the ceiling', () =>
    updateDoc(stateRef, { priceCents: 8000, updatedAt: serverTimestamp() }), { allow: true });

  const cappedWishId = 'over-ceiling-attempt';
  let cappedSeeded = false;
  try {
    cappedSeeded = await seedRaw(`groups/${groupRef.id}/wishes/${cappedWishId}`, {
      recipientUid: owner.uid,
      createdByUid: owner.uid,
      audience: 'group',
      title: 'Cara cara',
      description: null,
      category: null,
      url: null,
      imageUrl: null,
      storeName: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  } catch (error) {
    console.log(`skip  | seeding the over-ceiling face failed: ${error.message}`);
  }
  if (cappedSeeded) {
    // A member who is not the recipient: the recipient of a wish that already exists cannot seed
    // its buyer space at all (T12's asymmetry), which would make these two cases pass for the
    // wrong reason.
    await signInAs(member);
    const cappedState = doc(db, 'groups', groupRef.id, 'wishes', cappedWishId, 'private', 'state');
    await check('a wish CANNOT be born above the ceiling', () =>
      setDoc(cappedState, { ...emptyState, priceCents: 8001, updatedAt: serverTimestamp() }), { allow: false });
    await check('a wish CAN be born exactly at the ceiling', () =>
      setDoc(cappedState, { ...emptyState, priceCents: 8000, updatedAt: serverTimestamp() }), { allow: true });
  }

  // ── with money tracking on, a purchase is a number, not an intention ────────────────
  const priceRequiredWishId = 'price-required';
  const priceRequiredFace = await seedRaw(`groups/${groupRef.id}/wishes/${priceRequiredWishId}`, {
    recipientUid: owner.uid,
    createdByUid: member.uid,
    audience: 'group',
    title: 'Con importe',
    description: null,
    category: null,
    url: null,
    imageUrl: null,
    storeName: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  if (priceRequiredFace) {
    await seedRaw(`groups/${groupRef.id}/wishes/${priceRequiredWishId}/private/state`, {
      recipientUid: owner.uid,
      status: 'reserved',
      isSurprise: false,
      priceCents: 1000,
      reservedByUid: member.uid,
      buyers: [{ uid: member.uid, alias: '#1', amountCents: 1000, paid: false }],
      buyerUids: [member.uid],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      revision: 1,
      updatedAt: new Date(),
    });
    await signInAs(member);
    const priceRequiredState = doc(db, 'groups', groupRef.id, 'wishes', priceRequiredWishId, 'private', 'state');
    await check('a buyer CANNOT close with money tracking on and no price', () =>
      updateDoc(priceRequiredState, {
        status: 'bought',
        boughtAt: serverTimestamp(),
        boughtByUid: member.uid,
        paidByUid: member.uid,
        openForMoreCollaborators: false,
        updatedAt: serverTimestamp(),
      }), { allow: false });

    await check('a buyer CAN close with money tracking on with a price', () =>
      updateDoc(priceRequiredState, {
        status: 'bought',
        boughtAt: serverTimestamp(),
        boughtByUid: member.uid,
        paidByUid: member.uid,
        priceCents: 1234,
        priceConfirmedByUid: member.uid,
        openForMoreCollaborators: false,
        updatedAt: serverTimestamp(),
      }), { allow: true });
  }

  // The same tracked purchase on the surprise path: the branch carries the same conditions.
  const trackedSurpriseId = 'price-required-surprise';
  await seedRaw(
    `groups/${groupRef.id}/recipientWishes/${owner.uid}/surprises/${trackedSurpriseId}/private/state`,
    {
      recipientUid: owner.uid,
      status: 'reserved',
      isSurprise: true,
      priceCents: 1000,
      reservedByUid: member.uid,
      buyers: [{ uid: member.uid, alias: '#1', amountCents: 1000, paid: false }],
      buyerUids: [member.uid],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      revision: 1,
      updatedAt: new Date(),
    },
  );
  const trackedSurpriseState = doc(
    db, 'groups', groupRef.id, 'recipientWishes', owner.uid, 'surprises', trackedSurpriseId, 'private', 'state',
  );
  await signInAs(other);
  await check('a non-buyer CANNOT close a tracked surprise purchase', () =>
    updateDoc(trackedSurpriseState, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: other.uid,
      paidByUid: other.uid,
      priceCents: 1234,
      priceConfirmedByUid: other.uid,
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    }), { allow: false });

  await signInAs(member);
  await check('a buyer CAN close a tracked surprise purchase with a price', () =>
    updateDoc(trackedSurpriseState, {
      status: 'bought',
      boughtAt: serverTimestamp(),
      boughtByUid: member.uid,
      paidByUid: member.uid,
      priceCents: 1234,
      priceConfirmedByUid: member.uid,
      openForMoreCollaborators: false,
      updatedAt: serverTimestamp(),
    }), { allow: true });

  // Flexible prices turn the amount into a guide: the same write stops being refused.
  await signInAs(member);
  await check('admin CAN go back to flexible prices', () =>
    updateDoc(groupRef, settingsWith({ budgetMode: 'flexible' })), { allow: true });
  await signInAs(owner);
  await check('with flexible prices the ceiling only advises', () =>
    updateDoc(stateRef, { priceCents: 8001, updatedAt: serverTimestamp() }), { allow: true });

  // Back to the admin: the next check is about the admin's (lack of) right to delete.
  await signInAs(member);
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

  // The account panel: a person keeps their own name and photo in step across the groups they
  // belong to, and nothing else about a membership document is theirs to touch.
  await check('a member CAN update their own name and photo in a group', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', member.uid), {
      displayName: 'Test Member',
      photoURL: 'https://example.com/member.png',
    }), { allow: true });

  await check('a member CANNOT promote themselves through that door', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' }), { allow: false });

  await check('a member CANNOT rename someone else in the group', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', owner.uid), { displayName: 'Nope' }), { allow: false });

  await check('a member CANNOT write a name past the limit', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', member.uid), {
      displayName: 'a'.repeat(61),
    }), { allow: false });

  await check('a member CAN save an edited name with the flag that protects it', () =>
    updateDoc(doc(db, 'users', member.uid), {
      displayName: 'Test Member',
      profileCustomised: true,
    }), { allow: true });

  await check('a member CAN store their interface language', () =>
    updateDoc(doc(db, 'users', member.uid), { preferences: { locale: 'es' } }), { allow: true });

  await check('a member CANNOT smuggle another field into their own profile', () =>
    updateDoc(doc(db, 'users', member.uid), { email: 'someone.else@example.com' }), { allow: false });

  // ── la lista negra de cada persona ───────────────────────────────────────────
  // Vive en su ficha de miembro, que ya lee todo el grupo: por eso sirve de aviso y por eso el
  // servidor solo deja escribirla a su dueño. El tope lo valida el servidor (20 y 800 caracteres).
  const memberRecord = doc(db, 'groups', groupRef.id, 'members', member.uid);
  await check('a member CAN write their own blacklist', () =>
    updateDoc(memberRecord, { avoid: ['cremas', 'camisetas'] }), { allow: true });

  await check('a member CANNOT write somebody else blacklist', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', owner.uid), { avoid: ['nada'] }),
    { allow: false });

  await check('a blacklist past the cap is refused', () =>
    updateDoc(memberRecord, { avoid: Array.from({ length: 21 }, (_, index) => `cosa ${index}`) }),
    { allow: false });

  await check('a blacklist that is not a list is refused', () =>
    updateDoc(memberRecord, { avoid: 'cremas' }), { allow: false });


  // ── el relevo del puesto de admin ───────────────────────────────────────────
  // Un admin puede irse, y si era el último admin nombrado deja el puesto a otro miembro en el
  // mismo write set. Esa es la única forma en que un admin escribe el rol de otra persona: sin
  // irse, no puede nombrar a nadie (y el dueño no cambia de manos nunca).
  await guestUser.ensure();
  await signInAs(guest);
  await check('the guest joins with the invite code', async () => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupRef.id, 'members', guest.uid), {
      uid: guest.uid, displayName: 'Test Guest', photoURL: '', role: 'member',
      inviteCode: code, joinedAt: serverTimestamp(),
    });
    batch.update(groupRef, {
      memberUids: arrayUnion(guest.uid), memberCount: increment(1), updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', guest.uid), {
      displayName: 'Test Guest', email: guest.email, photoURL: '', groupIds: [],
      createdAt: serverTimestamp(), lastSeenAt: serverTimestamp(),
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
      memberUids: arrayRemove(guest.uid), memberCount: increment(-1),
      adminUids: arrayRemove(guest.uid), updatedAt: serverTimestamp(),
    });
    batch.update(groupRef, { adminUids: arrayUnion(member.uid) });
    batch.update(doc(db, 'groups', groupRef.id, 'members', member.uid), { role: 'admin' });
    batch.set(doc(db, 'users', guest.uid), { groupIds: arrayRemove(groupRef.id) }, { merge: true });
    await batch.commit();
  }, { allow: true });

  await signInAs(owner);
  await check("the seat is now the other member's", async () => {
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
      memberUids: arrayRemove(member.uid), memberCount: increment(-1),
      adminUids: arrayRemove(member.uid), updatedAt: serverTimestamp(),
    });
    batch.update(groupRef, { adminUids: arrayUnion(owner.uid) });
    batch.update(doc(db, 'groups', groupRef.id, 'members', owner.uid), { role: 'admin' });
    await batch.commit();
  }, { allow: false });

  await check('an admin leaving CANNOT name somebody outside the group', async () => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupRef.id, 'members', member.uid));
    batch.update(groupRef, {
      memberUids: arrayRemove(member.uid), memberCount: increment(-1),
      adminUids: arrayRemove(member.uid), updatedAt: serverTimestamp(),
    });
    batch.update(groupRef, { adminUids: arrayUnion('some-uid-that-never-joined') });
    await batch.commit();
  }, { allow: false });

  await signInAs(owner);

  // ── coordinación: alias, sala secreta y comentarios de un regalo ───────────
  // El alias es uno por usuario y grupo en su membresía; la sala de `member.uid` y los
  // comentarios del deseo que es para `member.uid` los lee todo el grupo menos esa persona.
  const messageRef = doc(db, 'groups', groupRef.id, 'secretRooms', member.uid, 'messages', 'msg-coord-1');
  const commentRef = doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'comments', 'cmt-coord-1');
  const roomMessage = (text = '¿Qué talla le pedimos?') => ({
    authorUid: owner.uid,
    alias: 'Oliver',
    text,
    wishId: null,
    wishTitle: null,
    wishPriceCents: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    editedAt: null,
  });
  // `wishRef` sigue siendo para `owner` (el intento de cambiar el destinatario se denegó):
  // el comentarista de fuera es `member`, que ya es admin del grupo.
  const wishComment = (text = 'Lo compro yo si queréis.') => ({
    authorUid: member.uid,
    alias: 'Comprador #1',
    text,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    editedAt: null,
  });

  await check('a member writes their own secret alias on their membership', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', owner.uid), { aliasSecreto: 'Oliver' }), { allow: true });

  await check('a secret alias longer than 20 characters is refused', () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', owner.uid), { aliasSecreto: 'x'.repeat(21) }), { allow: false });

  await check("a member CANNOT write somebody else's secret alias", () =>
    updateDoc(doc(db, 'groups', groupRef.id, 'members', member.uid), { aliasSecreto: 'Santa' }), { allow: false });

  await check('a non-recipient member writes in the secret room', () => setDoc(messageRef, roomMessage()), { allow: true });

  await check('any non-recipient member reads the secret room', () => getDocs(collection(db, 'groups', groupRef.id, 'secretRooms', member.uid, 'messages')), { allow: true });

  await check('the recipient CANNOT read their own secret room', async () => {
    await signInAs(member);
    await getDocs(collection(db, 'groups', groupRef.id, 'secretRooms', member.uid, 'messages'));
  }, { allow: false });

  await check('the recipient CANNOT write in their own secret room', () =>
    setDoc(doc(db, 'groups', groupRef.id, 'secretRooms', member.uid, 'messages', 'msg-coord-2'), {
      ...roomMessage('No debería poder escribir esto'),
      authorUid: member.uid,
    }), { allow: false });

  await signInAs(owner);

  await check('the author edits their own room message', () =>
    updateDoc(messageRef, { text: '¿Qué talla le pedimos? Creo que la M.', editedAt: serverTimestamp(), updatedAt: serverTimestamp() }), { allow: true });

  await check('somebody else cannot edit a room message', async () => {
    await signInAs(member);
    await updateDoc(messageRef, { text: 'secuestrado', updatedAt: serverTimestamp() });
  }, { allow: false });

  await signInAs(owner);

  await check('the author deletes their own room message', () => deleteDoc(messageRef), { allow: true });

  await signInAs(member);

  // Un regalo con una sola persona reservada ya tiene comentarios: cualquiera del grupo que no sea
  // el destinatario puede pedir entrar y quien reservó contestarle (decisión del dueño, 2026-12-18).
  await seedRaw(`groups/${groupRef.id}/wishes/${wishRef.id}/private/state`, {
    recipientUid: owner.uid,
    status: 'reserved',
    isSurprise: false,
    priceCents: 4000,
    reservedByUid: member.uid,
    buyers: [{ uid: member.uid, alias: '#1', amountCents: 4000, paid: false }],
    buyerUids: [member.uid],
    openForMoreCollaborators: false,
    maxCollaborators: null,
    updatedAt: new Date(),
  });
  const singleCommentRef = doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'comments', 'cmt-single-1');

  await check('the buyer of a solo reservation reads its comments', async () => {
    await getDocs(collection(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'comments'));
  }, { allow: true });

  await check('the buyer of a solo reservation comments on it', () =>
    setDoc(singleCommentRef, wishComment()), { allow: true });

  await signInAs(other);
  await check('another member reads the comments of a solo reservation', async () => {
    await getDocs(collection(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'comments'));
  }, { allow: true });

  await check('another member asks to join in the comments of a solo reservation', () =>
    setDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'comments', 'cmt-single-2'), {
      ...wishComment('Quiero participar en este regalo.'),
      authorUid: other.uid,
      alias: 'Test Other',
    }), { allow: true });

  await signInAs(member);

  await seedRaw(`groups/${groupRef.id}/wishes/${wishRef.id}/private/state`, {
    recipientUid: owner.uid,
    status: 'reserved',
    isSurprise: false,
    priceCents: 4000,
    reservedByUid: member.uid,
    buyers: [
      { uid: member.uid, alias: '#1', amountCents: 2000, paid: false },
      { uid: 'co-buyer', alias: '#2', amountCents: 2000, paid: false },
    ],
    buyerUids: [member.uid, 'co-buyer'],
    openForMoreCollaborators: true,
    maxCollaborators: null,
    updatedAt: new Date(),
  });

  await check('a non-recipient member comments on a wish', () => setDoc(commentRef, wishComment()), { allow: true });

  await check('the author edits their own wish comment', () =>
    updateDoc(commentRef, { text: 'Lo compro yo, decidme la talla.', editedAt: serverTimestamp(), updatedAt: serverTimestamp() }), { allow: true });

  await signInAs(owner);

  await check('the recipient CANNOT read comments on their own wish', async () => {
    await getDocs(collection(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'comments'));
  }, { allow: false });

  await check('the recipient CANNOT comment on their own wish', () =>
    setDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'comments', 'cmt-coord-2'), {
      ...wishComment('no debería'),
      authorUid: owner.uid,
    }), { allow: false });

  await signInAs(member);

  await check('the author deletes their own wish comment', () => deleteDoc(commentRef), { allow: true });

  await signInAs(owner);

  await check('owner CAN delete a wish together with its private state', async () => {
    await deleteDoc(doc(db, 'groups', groupRef.id, 'wishes', wishRef.id, 'private', 'state'));
    await deleteDoc(wishRef);
    await deleteDoc(doc(db, 'groups', groupRef.id, 'wishes', wish2Ref.id, 'private', 'state'));
    await deleteDoc(wish2Ref);
    await deleteDoc(doc(db, 'groups', groupRef.id, 'wishes', legacyWishId, 'private', 'state'));
    await deleteDoc(doc(db, 'groups', groupRef.id, 'wishes', legacyWishId));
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

  // ── el corte del sorteo 1:1 en las reglas ───────────────────────────────────
  // Antes del sorteo nadie lee ni reserva la lista de otro; después, solo el asignado. Se monta
  // un grupo `secret_santa` con el bypass de administración (seedRaw) y se pregunta como miembros.
  const drawGroupId = `${groupRef.id}-draw`;
  const drawCode = `${suffix.slice(-4).toUpperCase()}DR`.padEnd(6, 'X');
  const drawWishBy = (label) => `draw-${label}-${suffix}`;
  const drawWishOwner = drawWishBy('owner');
  const drawWishMember = drawWishBy('member');
  const drawWishOther = drawWishBy('other');
  const drawWishIds = [drawWishOwner, drawWishMember, drawWishOther];
  const drawState = (recipientUid, id) => ({
    recipientUid,
    status: 'available',
    isSurprise: false,
    priceCents: null,
    reservedByUid: null,
    buyers: [],
    buyerUids: [],
    openForMoreCollaborators: false,
    maxCollaborators: null,
    boughtAt: null,
    boughtByUid: null,
    revision: 0,
    updatedAt: new Date(),
  });
  const seedDrawGroup = async (assignments) => {
    // The secret assignments live in `assignments/{giverUid}`; the group only carries the draw
    // marker. The admin-bypass seed writes both.
    const drawId = Object.keys(assignments).length > 0
      ? `d-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      : '';
    await seedRaw(`groups/${drawGroupId}`, {
      name: 'Sorteo gate',
      inviteCode: drawCode,
      ownerUid: owner.uid,
      adminUids: [],
      memberUids: [owner.uid, member.uid, other.uid],
      memberCount: 3,
      settings: { mode: 'secret_santa', topology: 'one_to_one' },
      exclusions: [],
      assignmentsId: drawId,
      assignmentsDrawnAt: new Date(),
      assignedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    for (const [giver, recipients] of Object.entries(assignments)) {
      await seedRaw(`groups/${drawGroupId}/assignments/${giver}`, { recipients, drawId });
    }
    for (const [record, role] of [[owner, 'owner'], [member, 'member'], [other, 'member']]) {
      await seedRaw(`groups/${drawGroupId}/members/${record.uid}`, {
        uid: record.uid,
        displayName: `Test ${role}`,
        photoURL: '',
        role,
        inviteCode: drawCode,
        joinedAt: new Date(),
      });
    }
    await seedRaw(`invites/${drawCode}`, {
      groupId: drawGroupId,
      groupName: 'Sorteo gate',
      createdByUid: owner.uid,
      revoked: false,
      uses: 0,
      createdAt: new Date(),
    });
    for (const [record, id] of [[owner, drawWishOwner], [member, drawWishMember], [other, drawWishOther]]) {
      await seedRaw(`groups/${drawGroupId}/wishes/${id}`, {
        recipientUid: record.uid,
        createdByUid: record.uid,
        audience: 'group',
        title: `Deseo de ${record === owner ? 'owner' : record === member ? 'member' : 'other'}`,
        description: null,
        category: null,
        url: null,
        imageUrl: null,
        storeName: null,
        priority: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await seedRaw(`groups/${drawGroupId}/wishes/${id}/private/state`, drawState(record.uid));
    }
  };
  // The draw is saved into the secret per-giver documents plus the draw markers on the group:
  // the exact payload `saveAssignments` sends. Nobody — owner and admins included — can read
  // somebody else's assignment; only the giver reads their own.
  await seedDrawGroup({});
  await signInAs(owner);
  const drawId = `draw-${Date.now().toString(36)}`;
  const assignmentRef = (uid) => doc(db, 'groups', drawGroupId, 'assignments', uid);
  await check('the owner CAN save the draw into the secret per-giver documents', async () => {
    const batch = writeBatch(db);
    batch.set(assignmentRef(owner.uid), { recipients: [member.uid], drawId });
    batch.set(assignmentRef(member.uid), { recipients: [other.uid], drawId });
    batch.set(assignmentRef(other.uid), { recipients: [owner.uid], drawId });
    batch.update(doc(db, 'groups', drawGroupId), {
      assignmentsId: drawId,
      assignmentsDrawnAt: serverTimestamp(),
      assignmentsRevealedAt: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }, { allow: true });
  await check('the owner CAN read their own assignment', () => getDoc(assignmentRef(owner.uid)), { allow: true });
  await check('the owner CANNOT read somebody else’s assignment', () =>
    getDoc(assignmentRef(member.uid)), { allow: false });
  await check('the draw cannot be smuggled back onto the group document', () =>
    updateDoc(doc(db, 'groups', drawGroupId), { assignments: { [owner.uid]: [member.uid] } }), { allow: false });
  await signInAs(member);
  await check('a plain member CANNOT save the draw', async () => {
    const batch = writeBatch(db);
    batch.set(assignmentRef(owner.uid), { recipients: [member.uid], drawId });
    batch.update(doc(db, 'groups', drawGroupId), { assignmentsId: 'other' });
    await batch.commit();
  }, { allow: false });
  await check('a plain member CAN read their own assignment', () => getDoc(assignmentRef(member.uid)), { allow: true });
  await check('a plain member CANNOT read somebody else’s assignment', () =>
    getDoc(assignmentRef(owner.uid)), { allow: false });
  await check('an assignment cannot carry extra fields', () =>
    setDoc(assignmentRef(member.uid), { recipients: [other.uid], drawId, note: 'x' }), { allow: false });

  await seedDrawGroup({});
  await signInAs(member);
  const drawWishes = collection(db, 'groups', drawGroupId, 'wishes');

  await check('before the draw a member loads their own list', () =>
    getDocs(query(drawWishes, where('recipientUid', '==', member.uid))), { allow: true });
  await check('before the draw a member CANNOT load another list by query', () =>
    getDocs(query(drawWishes, where('recipientUid', '==', other.uid))), { allow: false });
  await check('before the draw a member CANNOT list the whole collection', () =>
    getDocs(drawWishes), { allow: false });
  await check('before the draw a member CANNOT read another list item', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishOther)), { allow: false });
  await check('before the draw a member CANNOT read another buyer space', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishOther, 'private', 'state')), { allow: false });
  await check('before the draw a member CANNOT reserve another list item', () => {
    const ref = doc(db, 'groups', drawGroupId, 'wishes', drawWishOther, 'private', 'state');
    return updateDoc(ref, {
      status: 'reserved',
      reservedByUid: member.uid,
      buyers: [{ uid: member.uid, alias: '#1', amountCents: null, paid: false }],
      buyerUids: [member.uid],
      openForMoreCollaborators: false,
      revision: 1,
      updatedAt: serverTimestamp(),
    });
  }, { allow: false });
  await check('before the draw a member CANNOT read another user’s surprises', () =>
    getDocs(collection(db, 'groups', drawGroupId, 'recipientWishes', other.uid, 'surprises')), { allow: false });

  await seedDrawGroup({
    [member.uid]: [other.uid],
    [owner.uid]: [member.uid],
    [other.uid]: [owner.uid],
  });
  await signInAs(member);

  await check('after the draw a member CAN load the assigned list by query', () =>
    getDocs(query(drawWishes, where('recipientUid', '==', other.uid))), { allow: true });
  await check('after the draw a member CANNOT load a list they were not assigned', () =>
    getDocs(query(drawWishes, where('recipientUid', '==', owner.uid))), { allow: false });
  await check('after the draw a member CANNOT read an unassigned wish item', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishOwner)), { allow: false });
  await check('after the draw a member CAN read the assigned wish item', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishOther)), { allow: true });
  await check('after the draw a member CAN read the assigned buyer space', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishOther, 'private', 'state')), { allow: true });
  await check('after the draw a member CANNOT read an unassigned buyer space', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishOwner, 'private', 'state')), { allow: false });
  await check('after the draw the assigned giver CAN reserve the assigned wish', () => {
    const ref = doc(db, 'groups', drawGroupId, 'wishes', drawWishOther, 'private', 'state');
    return updateDoc(ref, {
      status: 'reserved',
      reservedByUid: member.uid,
      buyers: [{ uid: member.uid, alias: '#1', amountCents: null, paid: false }],
      buyerUids: [member.uid],
      openForMoreCollaborators: false,
      revision: 1,
      updatedAt: serverTimestamp(),
    });
  }, { allow: true });
  await signInAs(owner);
  await check('after the draw a non-assigned member CANNOT reserve somebody else’s wish', () => {
    const ref = doc(db, 'groups', drawGroupId, 'wishes', drawWishOther, 'private', 'state');
    return updateDoc(ref, {
      status: 'reserved',
      reservedByUid: owner.uid,
      buyers: [{ uid: owner.uid, alias: '#1', amountCents: null, paid: false }],
      buyerUids: [owner.uid],
      openForMoreCollaborators: false,
      revision: 2,
      updatedAt: serverTimestamp(),
    });
  }, { allow: false });
  await check('after the draw a member CAN read the assigned bucket of surprises', () => {
    const target = collection(db, 'groups', drawGroupId, 'recipientWishes', other.uid, 'surprises');
    return signInAs(member).then(() => getDocs(target));
  }, { allow: true });

  // ── ceremonia de entrega, subdocs privados, drawSeen y congelación de archivados ───────────
  const ceremonyPath = doc(db, 'groups', drawGroupId, 'state', 'ceremony');
  const privatePath = doc(db, 'groups', drawGroupId, 'state', 'ceremony', 'private', 'gift-1');
  await signInAs(owner);
  await check('manager creates the ceremony document', () =>
    setDoc(ceremonyPath, {
      active: true,
      mode: 'reyes',
      openerId: other.uid,
      managerId: owner.uid,
      gifts: [{ id: 'gift-1', title: 'Prueba', opened: false, guessedById: null }],
      playedUids: [],
      guesses: {},
      verdicts: {},
      aiFinalGuessId: null,
      aiFinalRevealed: false,
      aiFinalCorrect: null,
      updatedAt: serverTimestamp(),
    }), { allow: true });
  await check('manager creates a private gift subdocument', () =>
    setDoc(privatePath, { fromId: member.uid, title: 'Prueba' }), { allow: true });
  await signInAs(other);
  await check('the active Reyes opener CAN read their own buyer space', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishOther, 'private', 'state')), { allow: true });
  await signInAs(member);
  await check('a non-opener recipient still CANNOT read their own buyer space', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishMember, 'private', 'state')), { allow: false });
  await signInAs(member);
  await check('the giver reads their own private gift subdocument', () =>
    getDoc(privatePath), { allow: true });
  await check('a plain member records a guess without touching gifts', () =>
    updateDoc(ceremonyPath, { guesses: { 'gift-1': member.uid }, updatedAt: serverTimestamp() }), { allow: true });
  await check('a plain member cannot rewrite the gifts list', () =>
    updateDoc(ceremonyPath, {
      gifts: [{ id: 'gift-1', title: 'Cambiado', opened: true, guessedById: null }],
      updatedAt: serverTimestamp(),
    }), { allow: false });
  await check('a plain member cannot change the opener', () =>
    updateDoc(ceremonyPath, { openerId: member.uid, updatedAt: serverTimestamp() }), { allow: false });
  await check('a member writes their own drawSeen marker', () =>
    setDoc(doc(db, 'groups', drawGroupId, 'drawSeen', member.uid), { drawId: 'draw-1' }), { allow: true });
  await check('a member cannot write someone else’s drawSeen marker', () =>
    setDoc(doc(db, 'groups', drawGroupId, 'drawSeen', other.uid), { drawId: 'draw-1' }), { allow: false });
  await signInAs(other);
  await check('another member cannot read a private gift they do not give', () =>
    getDoc(privatePath), { allow: false });
  await check('the opener cannot close the ceremony', () =>
    updateDoc(ceremonyPath, { active: false, updatedAt: serverTimestamp() }), { allow: false });
  await signInAs(owner);
  await check('manager records playedUids for the next turn', () =>
    updateDoc(ceremonyPath, { playedUids: [other.uid], updatedAt: serverTimestamp() }), { allow: true });
  await check('manager archives the group', () =>
    updateDoc(doc(db, 'groups', drawGroupId), {
      archived: true, archivedAt: serverTimestamp(), archivedBy: owner.uid, updatedAt: serverTimestamp(),
    }), { allow: true });
  await check('archived group refuses content writes even from an admin', () =>
    updateDoc(doc(db, 'groups', drawGroupId), { name: 'No se debe guardar' }), { allow: false });
  await signInAs(member);
  await check('archived group refuses a member guess', () =>
    updateDoc(ceremonyPath, { guesses: { 'gift-1': other.uid }, updatedAt: serverTimestamp() }), { allow: false });
  await signInAs(owner);
  await check('owner unarchives the group', () =>
    updateDoc(doc(db, 'groups', drawGroupId), {
      archived: false, archivedAt: serverTimestamp(), archivedBy: owner.uid, updatedAt: serverTimestamp(),
    }), { allow: true });

  await signInAs(owner);
  await check('manager saves the reveal history', () =>
    updateDoc(ceremonyPath, {
      history: [{
        openerId: other.uid,
        gifts: [{
          id: 'gift-1', title: 'Prueba', opened: true, guessedById: member.uid,
          correct: false, giverId: member.uid,
        }],
        aiFinalGuessId: null,
        aiFinalCorrect: null,
      }],
      updatedAt: serverTimestamp(),
    }), { allow: true });
  await check('an admin sets the reveal prizes', () =>
    updateDoc(ceremonyPath, {
      prizes: {
        winner: 'Un regalo extra', loser: 'Comprar el regalón de Reyes',
        second: 'Un chocolate', third: 'Una vela',
      },
      prizeMode: 'podium',
      updatedAt: serverTimestamp(),
    }), { allow: true });
  await signInAs(member);
  await check('a plain member cannot change the reveal prizes', () =>
    updateDoc(ceremonyPath, {
      prizes: { winner: 'Trampa', loser: '', second: '', third: '' }, updatedAt: serverTimestamp(),
    }), { allow: false });
  await check('a plain member cannot change the prize mode', () =>
    updateDoc(ceremonyPath, { prizeMode: 'winner', updatedAt: serverTimestamp() }), { allow: false });
  await check('a plain member cannot rewrite the reveal history', () =>
    updateDoc(ceremonyPath, { history: [], updatedAt: serverTimestamp() }), { allow: false });

  await signInAs(owner);
  await check('manager closes the ceremony', () =>
    updateDoc(ceremonyPath, { active: false, updatedAt: serverTimestamp() }), { allow: true });
  await signInAs(member);
  await check('after the Reyes ceremony is closed a member CAN read their own buyer space', () =>
    getDoc(doc(db, 'groups', drawGroupId, 'wishes', drawWishMember, 'private', 'state')), { allow: true });


  await cleanup(drawGroupId, drawWishIds, drawCode);

  const cleanupReport = await cleanup(groupRef.id, [wishRef.id, wish2Ref.id, legacyWishId], code, logRef.id);

  for (const record of [owner, member, other, guest]) {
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
