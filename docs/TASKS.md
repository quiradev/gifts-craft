# Task Register — GiftsCraft

Single place where work is declared before it is executed. A task is written here first
(intent, scope, acceptance), then mirrored onto the Hermes kanban board **`giftscraft`**,
where the orchestrator (the `default` profile) decides which agent owns it.

- **Board:** `hermes kanban --board giftscraft`
- **Project:** `hermes project show giftscraft` → `D:\workspace\gifts-craft`
- **Task workspace:** the repo itself (`--workspace dir:D:/workspace/gifts-craft`).
  Scratch workspaces are ephemeral and their output is deleted — never use them here.

## Status vocabulary

| Status | Meaning |
|---|---|
| `backlog` | Written here, not yet on the board. |
| `blocked` | On the board, deliberately parked. The dispatcher will not pick it up. |
| `ready` / `running` | Dispatcher may claim it / an agent is working on it right now. |
| `review` | Delivered, waiting for `critique` or a human read. |
| `done` | Acceptance verified. Kanban task completed with a summary. |

## Workflow (orchestrator)

1. **Write the row** in the table below: ID, title, owner role, acceptance criteria.
2. **Mirror to kanban** as `blocked`, so the dispatcher does not grab it while it is still
   being scoped:
   ```bash
   hermes kanban --board giftscraft create "<title>" \
     --assignee <profile> \
     --body "Acceptance: ..." \
     --workspace dir:D:/workspace/gifts-craft \
     --initial-status blocked --json
   ```
   Record the returned `t_xxxxxxxx` id in the table's **Kanban** column.
3. **Unblock when the work should start** (`hermes kanban --board giftscraft unblock <id>`).
   From that moment the dispatcher can claim it; one task, one agent.
4. **Close the loop:** when the agent reports, verify the acceptance criteria yourself,
   `hermes kanban --board giftscraft complete <id>`, and flip the row to `done` here with a
   one-line result. The kanban task is the execution record; this file is the narrative one.

Rule of thumb: **if it is not in this table, it does not exist.** No agent starts work from
a chat instruction alone — chat produces rows, rows produce kanban tasks.

## Tasks

| ID | Title | Owner | Depends on | Kanban | Status |
|---|---|---|---|---|---|
| T01 | Bootstrap the PWA shell: Vite + TS + Tailwind + installable manifest | `fullstack-dev` | — | `t_fb4ee557` | done |
| T02 | Spec the group screen and the reserve sheet (mobile, en/es copy) | `designer` | T01 | `t_b277d27c` | blocked |
| T03 | Firestore rules v1: public/secret split + negative tests | `architect` | T01 | `t_2b82fb82` | blocked |
| T04 | Wire Google OAuth, App Check and session bootstrap | `fullstack-dev` | T01 | `t_fd741635` | code done · blocked on console |
| T05 | i18n layer: en/es catalogues, persistence, switcher | `fullstack-dev` | T01 | `t_763ec58b` | done |
| T06 | Draw engine with exclusions, validation and unit tests | `architect` | T01 | `t_1c100666` | done |
| T07 | Security review: recipient blindness and hidden-mode anonymity | `critique` | T03, T04 | `t_c8ef588a` | blocked |
| T08 | Verify App Check, PWA install criteria and GitHub Pages limits | `researcher` | — | `t_ec977789` | blocked |
| T09 | Translate the Phase 0 docs to English and align them with the new stack | `architect` | T01 | `t_4aa637d7` | blocked |
| T10 | Group pages: wishes, draw, members, rules editor | `default` | T01 | — | done |
| T11 | Store metadata + multi-store search on wish creation | `default` | T10 | — | done |
| T12 | Surprise gifts: per-recipient path so the recipient cannot even list them | `architect` | T03 | — | backlog |
| T13 | Gift lifecycle chats: negotiation thread + per-recipient chat | `fullstack-dev` | T10, T12 | `t_983b496b` | backlog |
| T14 | Live rules verification script with two throwaway accounts | `default` | T03 | — | done |
| T18 | Delete a group from the UI, cascading to everything under it | `default` | T10 | — | done |
| T19 | Card reveal: reel of member avatars, confetti and the recipient's list | `default` | T10 | — | done |

### T18 — Deleting a group (done)
Owner-only, in the rules tab, behind a two-step confirmation. It is a **cascade**: subcollections
are not removed with their parent, so the button walks the tree bottom-up in batches — every
wish, its `private/state`, the members, the invite code and finally the group — and tidies the
owner's own profile. Two rules had to change for it to be possible at all: deleting a
`private/state` (was `allow delete: if false`, which left orphans nobody could clean up) and
retiring an invite. What it cannot do is strip the id from *other* members' profiles, since a
`users/{uid}` document is writable only by its owner; harmless, because the app lists groups from
`memberUids` on the group. Verified live: 27/27 checks.

Covers the confirmation half of **T17** (a deliberate, two-step delete). T17's other half —
approval by every owner — is not expressible in a client-only app and would need a trusted
backend; leaving that task open for the decision rather than pretending it is done.

### T19 — The card reveal (done)
The first time a member opens the group after a draw, an overlay runs a reel of the group's
avatars and lands on their card with confetti, who they give to, and that person's list inline
with a shortcut to it. Pure CSS animations, no dependency. "Already seen" is stored per member
per **draw**: the key carries the draw timestamp, so re-drawing replays the animation for
everyone, which is exactly the intent.
| T15 | Firestore data durability: backup and restore plan before opening to the public | `architect` | T03, T14 | `t_942ba715` | backlog |
| T16 | Per-user rate limiting for writes (rules-validated counter) | `architect` | T03 | `t_39a67f78` | backlog |
| T17 | Group deletion: deliberate confirmation plus approval by every owner | `architect` | T03, T14 | `t_fe3029eb` | backlog |
| T18 | Technical mode: private developer panel, blurred by default | `fullstack-dev` | T03, T14 | `t_ca28a39d` | backlog |

### T14 — Live rules verification (done)
`npm run verify:rules` creates two accounts on the real project and asserts both directions of
every rule: 21 checks, including membership, the wish public/secret split (the recipient is
denied their own gift's state in read *and* write) and the rules-editing path an admin needs.
It found two real defects the first time it ran — see the log.

### T15 — Firestore data durability
**Why:** a service incident does not lose data; a delete does. On Spark there is no managed backup,
and the rules currently allow a group owner to delete a group (Firestore does not cascade, so the
subcollections are orphaned instead).
**Acceptance:** a written decision, in `docs/DEPLOYMENT.md §9`, between Blaze + scheduled backups/PITR
and a recurring manual export; a tested recursive export (collections *and* subcollections) and a
restore path proven against a scratch project or the emulator; and a review of the delete surface the
rules expose, since that is the real data-loss vector.
**Output:** `docs/DEPLOYMENT.md` (decision + procedure), any script it needs, log entry.

### T16 — Per-user rate limiting
**Why:** Firestore has no per-user quota — the free limits are per project (50k reads/day). App Check
removes anonymous abuse but a signed-in client can still hammer the project and burn the daily quota
for everyone.
**Acceptance:** writes throttled by a rules-validated counter (`rateLimits/{uid}` with `windowStart` +
`count`), where the rule requires `count == resource.data.count + 1` and
`request.time < windowStart + window`, rejecting anything over the cap; negative cases tested (over
cap, replayed window, tampered count). Reads are out of scope by design: Firestore cannot gate a read
on a client-maintained counter without a write per read, so reads stay controlled by listener scope,
`limit()` and the project quota.
**Output:** `firestore.rules`, the client path that maintains the counter, tests, log entry.

### T17 — Group deletion
**Why:** today an owner can delete a group in one click, Firestore does not cascade, and the
subcollections are left orphaned — the same path a mistake or a client bug would take. Leaving a group
is the common case and must stay easy.
**Acceptance:**
1. Deleting is never one action: an explicit confirm step states what disappears (group, members,
   wishes and their history) and requires a deliberate act — typing the group name, or a held press —
   before the request is recorded.
2. With a single owner that request is enough. With **more than one owner** it is a *request* that
   every owner must approve; until then the group is intact and a banner names who is still to
   approve. The requester may withdraw and an approval may be revoked.
3. A member — and an owner — can always **leave** the group instead, with its own confirmation.
   Leaving as the last owner is refused unless it goes through the deletion path.
4. Model decision first: today there is a single `ownerUid` plus `adminUids`, so "every owner" needs
   either multiple owners or an approver set of owner + admins. Record the choice in
   `docs/DATA-MODEL.md`.
5. Rules enforce every transition server-side: a partial approval deletes nothing and nobody can forge
   the state. Negative cases belong in `npm run verify:rules`.
6. Decide the cascade: the approved flow deletes the subcollections deliberately, or marks the group
   `deletedAt` for a later sweep. Orphans are not an acceptable end state.
**Output:** `firestore.rules`, `docs/DATA-MODEL.md`, the group admin UI, verification-script cases.

### T18 — Technical mode
**Why:** the developer needs to see every group and its state to debug, without that panel being
reachable by accident and without exposing gift details to whoever is looking over their shoulder.
**Acceptance:**
1. **Who is a technician is data, not code.** A Firestore registry decides it — `technicians/{uid}`, or
   a `role: 'technician'` field on `users/{uid}` — so the answer comes from the database in the same
   session. The client reads its own record and only then renders the technical-mode entry point; no
   other account sees the button, and the route shows nothing to a non-technician even when typed by
   URL.
2. **The registry must not be client-writable.** The rules deny every client write to it, on create as
   well as on update: a self-service promotion path — even one hidden behind a UI gate — turns a
   debugging panel into a public one. Registering a technician is done from the console, the CLI or a
   privileged script.
3. Across-group reads are granted by the rules to whatever uid the registry lists
   (`exists(/databases/$(database)/documents/technicians/$(uid()))`), never to a uid hardcoded in the
   rules. Mind the cost: `get`/`exists` are limited per rule evaluation, so the check lives in one
   helper used once per match block rather than repeated per branch.
4. **Blurred by default**: gift name, image, price/amounts and payment state render blurred until the
   technician unblurs, globally from a control at the top right or per item. Non-sensitive context
   (author, dates, group name, member count, status transitions) may stay readable; state is per
   session, with a visible indication that technical mode is on.
5. The panel reports rule-denied documents as "denied", never as "missing" — that distinction is what
   makes it useful for debugging rules.
6. The member-facing recipient-blindness invariants must not be weakened to make it work, and
   `npm run verify:rules` must stay green, including a case proving a non-technician gets nothing.
7. The blur is a shoulder-surfing measure, **not** a security boundary: whatever the browser receives
   is readable in DevTools, so no access decision may rest on it. Access control lives in the rules.
8. **Decision taken** (owner, 2026-12-11): the panel ships in the same published bundle. The code
   being readable is accepted, because the entry point is invisible and the rules deny everyone the
   registry does not list — so no separate build is needed unless that changes.
**Output:** `docs/DATA-MODEL.md`, `firestore.rules`, the technical-mode route, panel UI.

### T10 — Group pages (done)
Four tabs behind `#/g/:id/<tab>`: wishes (per-member sections, add sheet, reserve sheet),
draw (veto matrix + draw + assignments), members (roles), rules (full settings editor).
**The point of the rules tab:** a preset only pre-fills the form. `updateGroupSettings`
writes whatever the owner saves at any moment, so a group created as Secret Santa can end
up behaving like a Kings gift and vice versa. Verified: build + 29 unit tests green,
`firestore.rules` compiled and released to the project.

### T11 — Metadata and store search (done)
`src/lib/metadata.ts`: URL normalisation (tracking params stripped), Microlink lookup with
an 8s hard timeout, and a manual fallback that never blocks saving. Store search cards for
Amazon.es, AliExpress, El Corte Inglés, PcComponentes, MediaMarkt and Google Shopping.

### T12 — Surprise gifts (blocked by design work)
Firestore rejects a whole collection query when any candidate document fails the rule, so
surprises cannot live beside the recipient's own list items. They need a per-recipient
path. See the correction note in `docs/DATA-MODEL.md`.

### T13 — Chats
Negotiation thread per reserved gift (with aliases in `hidden` mode) and the per-recipient
chat the recipient can never read.

### T01 — Bootstrap the PWA shell
**Why:** nothing else can be parallelised until the repo has a build, a router and a
design-token pipeline.
**Scope:** `package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `src/main.tsx`,
`src/app/*`, `src/styles/*`, `public/icons/*`, `.github/workflows/deploy.yml`.
**Acceptance:** `npm run build` passes; manifest + service worker registered; app shell
renders Login and Dashboard with hash routing; no secret in the bundle; `dist/` deployable
to a project subpath (`base` correct).

### T02 — Group screen and reserve sheet
**Acceptance:** anatomy top-to-bottom, state matrix (empty / loading / error / offline /
no-permission), exact `en` and `es` strings, tokens from `DESIGN.md`, no new colour.
**Output:** `docs/specs/group-screen.md`.

### T03 — Firestore rules v1
**Acceptance:** the recipient cannot read `wishes/{id}/private/state`, negotiation thread
messages, or `recipientChats/{recipientUid}` about themselves; buyer anonymity holds in
`visibility_mode = 'hidden'`; negative cases documented and exercised.
**Output:** `firestore.rules`, `docs/DATA-MODEL.md` (English), rules test notes.

### T04 — Auth + App Check
**Acceptance:** `signInWithPopup` with redirect fallback, App Check attached when
`VITE_FIREBASE_APPCHECK_SITE_KEY` is set, session restored on reload, sign-out clears
listeners and cache.
**Output:** `src/firebase.ts`, `src/auth/*`, `.env.example`.

### T05 — i18n layer
**Acceptance:** typed `en`/`es` catalogues, no hard-coded UI string in components, locale
from `navigator.languages` persisted in `localStorage`, switcher in the header, date and
currency formatted per locale.
**Output:** `src/i18n/*`.

### T06 — Draw engine
**Acceptance:** no self-assignment, exclusions honoured, deterministic with a seeded RNG,
impossible graphs rejected with the blocking exclusion list, `vitest` green.
**Output:** `src/lib/draw.ts`, `src/lib/draw.test.ts`.

### T07 — Security review
**Acceptance:** verdict plus findings with `file:line`, reproduction path and severity
(`BLOCKER` / `MAJOR` / `MINOR` / `NIT`). No code changes.
**Output:** `docs/reviews/<date>-security.md`.

### T08 — Platform verification
**Acceptance:** dated primary-source answers on App Check on `*.github.io`, Chrome
installability criteria, service-worker scope under a project subpath, and the free-tier
limits that matter. Each claim labelled `confirmed` / `measured` / `estimated`.
**Output:** `docs/RESEARCH.md`.

## Log

| Date | Entry |
|---|---|
| 2026-12-11 | Phase 0 docs created (`DESIGN.md`, `docs/*`). Task register introduced; board `giftscraft` created with T01–T08. |
| 2026-12-11 | Kanban dispatch auto-claims tasks the moment they are `ready`. First batch was spawned into ephemeral scratch workspaces and had to be reclaimed and archived. From now on every task is created `blocked`. |
| 2026-12-11 | T01 done (orchestrator, `default`): Vite 8 + TS 7 + React 19 + Tailwind 4 + vite-plugin-pwa shell, hash router, typed en/es i18n, App Check hook, `firestore.rules` v1, Actions deploy workflow. Verified: `npm test` 10/10, `npm run build` green, browser run on the production build (es→en switch, SW registered, 448px column). Found and fixed a real token collision: `spacing.md` in DESIGN.md exported as `--spacing-md`, which Tailwind picked up for `max-w-md` (28rem → 16px); tokens renamed `spacing.gutter-*`. |
| 2026-12-11 | T05 and T06 closed as delivered by the shell (i18n catalogues + switcher; draw engine with 6 passing cases). T04 code wrapped up with a watchdog so a silent Auth leaves the app on a spinner never again, plus code→sentence error mapping. |
| 2026-12-11 | Firebase project `giftscraft-c7c9e` wired into `.env` (apiKey, appId, authDomain, projectId, bucket, sender id all valid). Server-side probe of `accounts:createAuthUri` returns `CONFIGURATION_NOT_FOUND` and the browser returns `auth/configuration-not-found`: **Google sign-in is not enabled yet**. App Check site key and debug token are still placeholders, so App Check stays off (by design). |
| 2026-12-11 | `.env` values are now shape-checked (`src/lib/config.ts`): a config still holding console templates disables the sign-in button and names the exact variables to paste, instead of enabling a button that can only fail. |
| 2026-12-11 | T10 + T11 built by the orchestrator: four group tabs (wishes, draw, members, rules), wish creation from a URL with metadata fallback and multi-store search, reservation sheet with split calculator, veto matrix and draw, and a rules editor that edits any group at any time. Presets renamed: `all_to_all` shows as **Regalo de Reyes** (en: *Three Kings gift*), `secret_santa` as *Amigo invisible*. `firestore.rules` extended with the wishes + `private/state` split, compiled and **released to project `giftscraft-c7c9e`**. |
| 2026-12-11 | Design correction found while writing the rules: an `audience` field cannot separate recipient-visible from recipient-hidden documents, because Firestore fails the whole query when any candidate document is denied. `wishes` now carries one uniform member rule; surprises move to a per-recipient path (T12). `.firebaserc` fixed: it pointed at a project id that does not exist. |
| 2026-12-11 | Sign-in path proven up to Google: the popup reaches `accounts.google.com` carrying the project's `client_id` and Firebase's `__/auth/handler`. Completing it needs a real account, so the signed-in walk-through is handed to the owner. |
| 2026-12-11 | **Production outage found and fixed.** Firestore had App Check *enforced* while the CI artifact carried **no** App Check site key: the repository secret `VITE_FIREBASE_APPCHECK_SITE_KEY` did not exist, and GitHub substitutes a missing secret with an empty string, so the workflow stayed green. Every Firestore request from a signed-in user was rejected. Fix: the secret now exists, `initAppCheck()` logs a loud error when the key is absent in a production build, and enforcement is switched back to `UNENFORCED` until a deploy that carries the key has been verified (three-step check written into `DEPLOYMENT.md §5`). |
| 2026-12-11 | **Joining a group was broken.** `joinGroupByCode` read the group inside a transaction, and a non-member cannot read a group, so the whole join was denied; a rule fix that dropped the membership requirement then let anyone who knew a group id join without the code. Both were caught by the new verification script. Final shape: the join is one batch with **no reads**, and the group-update rule checks `getAfter()` on the caller's membership document, so the invite code is required and write order stops mattering. |
| 2026-12-11 | T03 acceptance met: `npm run verify:rules` runs 21 live checks against `giftscraft-c7c9e` and passes 21/21 — membership, invite-code gating, the wish public/secret split in both directions, and rule editing by owner/admin vs plain member. |
| 2026-12-11 | **The group list never loaded.** The dashboard query `where('memberUids','array-contains', uid)` was answered with `permission-denied` because the rule was `allow read: if isMember(gid)` — an `exists()` lookup cannot be evaluated for a *collection query*, only for a document read or a subcollection list (both of which worked, which is why it looked like "no data"). The client had no error callback, so it rendered the empty state for ever: indistinguishable from "you have no groups". Fixed by making the rule provable from the document (`uid() in resource.data.memberUids`), adding error callbacks to the three subscriptions so a denied read is visible, and adding list queries to `verify-rules.mjs` — the harness only tested document reads, which is exactly why it passed 21/21 while the app could not list anything. Now 25/25. |
| 2026-12-11 | Two-person groups can now draw. `MIN_MEMBERS` was 3 and refused a couple or two friends for no reason — with two people the only legal cycle is each gifting the other, which the algorithm already builds. `validateSettings` carried the same hard-coded 3 and the settings tab printed raw issue codes at the reader; both now speak in sentences (`issue.*` in en/es, numbers interpolated). 30 unit tests, tsc clean. |
| 2026-12-11 | T18 + T19 built: owner-only group deletion with a full cascade (wishes, their private state, members, invite, group) behind a two-step confirmation, and the card reveal (avatar reel → confetti card with the recipient's list). Draw is now owner-only, re-draw always allowed but confirmed, and the full assignment table is rendered for the owner alone; `PRODUCT-SPEC` F3 and `RULES-ENGINE` §5.5 updated to match. Rules deployed; `npm run verify:rules` now 27/27 including the delete permissions the cascade needs. |
| 2026-12-11 | Cleanup after verification: the throwaway accounts and every document the script created were deleted; the project now holds exactly the owner's real group (`Navidad 2026 QuiRa-Friends`, 1 member) and their profile. The Email/Password provider is still enabled because `npm run verify:rules` needs it — turn it off in *Authentication → Sign-in method* if you would rather not keep it. |
| 2026-12-11 | App Check wiring verified on the **deployed** artifact this time: both hosts serve a bundle containing the site key, and the page loads `recaptcha/enterprise.js` and completes `exchangeRecaptchaEnterpriseToken` with no console errors. Enforcement stays `UNENFORCED` until the metrics show verified requests after a signed-in session — that is the last step of the three in `DEPLOYMENT.md §5`. |
| 2026-12-11 | GitHub Actions secrets created; repository Pages source set to **GitHub Actions**. Run `f1ca1917` is green on both jobs with nothing skipped: CI published the Pages site **and** released Firestore-backed Hosting (release `1797000573979000`). Verified live: `https://quiradev.github.io/gifts-craft/` returns 200, the app boots configured (no missing-config banner), the service worker registers with scope `/gifts-craft/`, the manifest resolves under the subpath, and the Google popup opens carrying this project's `client_id` — so `quiradev.github.io` is authorized for sign-in. Hosting still serves `no-cache` on `/`, `index.html`, `sw.js` and the manifest, where Pages serves `max-age=600`: that difference is by design, not drift. Remaining: turn App Check *enforcement* on only after the console metrics show valid tokens on both hosts. |
| 2026-12-11 | Two product tasks declared by the owner and mirrored to the board as `blocked`: **T17** (`t_fe3029eb`) group deletion behind an explicit confirmation plus approval by every owner, with leaving the group as the always-available alternative; **T18** (`t_ca28a39d`) a developer panel behind a deliberate *technical mode*, readable across groups only by that account through the rules, with gift name, image and prices blurred by default. Both record the decisions they need first — the single-`ownerUid` model, the missing cascade on delete, and whether the panel ships inside the published bundle (its blur is a shoulder-surfing measure; the rules are the access control). |
| 2026-12-11 | **App Check enforcement ON for Firestore** (`firestore.googleapis.com` → `ENFORCED`, set and read back through the App Check API; Authentication deliberately left `UNENFORCED` so sign-in cannot break while the switch is watched). Local development keeps working through a registered debug token now in `.env` (`VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`, verified against the `exchangeDebugToken` endpoint before being written — the API never returns an existing token's value, and the token id in the resource name is *not* the token). Recorded in `DEPLOYMENT.md §5` with the rollback one-liner. Still open and now declared as tasks: **T15** (backup + restore plan, because PITR and managed backups are outside the free quota and the rules do allow an owner to delete a group) and **T16** (per-user write throttling, since Firestore has no per-user quota) — both mirrored to the board as `blocked`. The rules themselves *are* exercised against negative cases: `npm run verify:rules` (T14) runs 21 assertions against the real project with two throwaway accounts. |
| 2026-12-11 | `docs/ARCHITECTURE.md` aligned with the real code (it still described the Phase 0 vanilla-JS layout): stack table, layer diagram, file tree, data flow, startup order, implementation rules and phase status now match `src/`. Added a risk row and a runbook section (`DEPLOYMENT.md §5`) for App Check *enforcement*: it is a separate per-service switch, off because the failure mode is silent (clients whose reCAPTCHA is blocked, or a host missing from the key, lose Firestore outright), and local development is covered by the debug provider rather than by `localhost` in a production key. T09 (English translation of the Phase 0 docs) remains open and untouched. |
| 2026-12-11 | Dual hosting wired (GitHub Pages + Firebase Hosting) from a single `dist/`: `firebase.json` gains a `hosting` block on `dist` with per-path `Cache-Control` and a `predeploy` build; `deploy.yml` grew a `hosting` job that skips itself while the service-account secret is absent; Auth authorized domains now include `quiradev.github.io`; the App Check client moved to `ReCaptchaEnterpriseProvider` to match the console registration. Runbook in `docs/DEPLOYMENT.md` (secrets, deploy paths, verification, rotation). `docs/ARCHITECTURE.md §9` corrected: it prescribed *Deploy from a branch* as the Pages source, which `deploy-pages` cannot use — the real cause of the failing `pages` job. |
