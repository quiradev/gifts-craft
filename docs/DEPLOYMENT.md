# Deployment runbook

Operational reference for shipping GiftsCraft: credentials, the two hosts, how a release happens,
how to prove it happened, and how to undo it. First-time **console** setup (creating the project,
enabling Google sign-in, creating Firestore, creating the App Check key) lives in the
[README](../README.md#firebase-project--step-by-step); this file assumes those exist and covers the
part that repeats.

**Pending on the owner's machine right now:** [`PENDING.md`](PENDING.md) — what is in `main` but not
applied to Firebase, in order, with the commands. Check it before assuming a rule is live.

No secret value belongs in this repository. `.env` is gitignored and holds local development values;
CI gets the same values from repository secrets. If a value ever appears in a commit, rotate it —
removing it from `HEAD` is not enough.

## 1. What this project currently uses

| Thing | Value |
|---|---|
| Firebase / GCP project | `giftscraft-c7c9e` (project number `1032536101047`) |
| Firebase Hosting site | `giftscraft-c7c9e` → <https://giftscraft-c7c9e.web.app> |
| GitHub Pages site | <https://quiradev.github.io/gifts-craft/> (project subpath) |
| Web app id | `1:1032536101047:web:61f39af127d6f479e3fd32` |
| CI service account | `github-hosting-deploy@giftscraft-c7c9e.iam.gserviceaccount.com` |
| Roles on that account | `roles/firebasehosting.admin`, `roles/serviceusage.apiKeysViewer`, `roles/firebaserules.admin`, `roles/serviceusage.serviceUsageConsumer` |
| Deploy workflow | [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) — runs on tags `v*`; jobs `verify`, `pages`, `hosting`, `firestore` |
| CI workflow | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) — tests + type check on `main`/PR, no publishing |

One build, two hosts. `dist/` is host-agnostic on purpose: Vite emits relative URLs
(`base: './'`), the router is hash-based and the service-worker scope is relative, so the same
artifacts are valid at a Hosting root and under a Pages project subpath. Never "fix" one host by
making the build absolute.

## 2. Credentials

### 2.1 Repository secrets — they are not files

GitHub Actions secrets live in *Settings → Secrets and variables → Actions*, encrypted and
write-only (once saved, nobody can read them back, not even you). The workflow injects them as
environment variables at build time, so **nothing is added to the repository** and nothing shows up
in git history.

| Secret | Needed by | Public? | Where its value comes from |
|---|---|---|---|
| `VITE_FIREBASE_API_KEY` | both builds | yes — ships in the bundle | Firebase console → *Project settings → Your apps → Web app → SDK setup and configuration* (`firebaseConfig.apiKey`), or your `.env` |
| `VITE_FIREBASE_AUTH_DOMAIN` | both builds | yes | same snippet (`authDomain`) |
| `VITE_FIREBASE_PROJECT_ID` | both builds | yes | same snippet (`projectId`) |
| `VITE_FIREBASE_STORAGE_BUCKET` | both builds | yes | same snippet (`storageBucket`) |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | both builds | yes | same snippet (`messagingSenderId`) |
| `VITE_FIREBASE_APP_ID` | both builds | yes | same snippet (`appId`) |
| `VITE_FIREBASE_APPCHECK_SITE_KEY` | both builds | yes | Google Cloud console → *Security → Fraud Defense* → the key's **key ID** |
| `FIREBASE_SERVICE_ACCOUNT_GIFTSCRAFT_C7C9E` | `hosting` job only | **no — private key** | Google Cloud console → *IAM & Admin → Service accounts → the CI account → Keys → Add key → Create new key → JSON* |

The seven `VITE_*` values are public by design: they ship inside every client bundle and hiding them
is not security. They live in secrets anyway so that a fork cannot be pointed at someone else's
project, and so that a build without them produces an app that **says it is unconfigured** instead of
a broken one — `src/lib/config.ts` shape-checks the values and the login screen names what is
missing.

The service-account JSON is the opposite: a private key that never expires. It is only needed if CI
should publish Hosting. Locally, Hosting deploys with your own `firebase login` session and needs no
secret at all.

**A local copy of that key never lives in the working tree.** It is now at
`~/.config/giftscraft/deploy-key.json` (it used to sit in the repository root as
`giftscraft-deploy-key-secret.json`, gitignored but one `git add -f` or `npm pack` away from being
published, which is exactly the boundary the rules protect). Point at it explicitly when something
needs it:

```bash
export GOOGLE_APPLICATION_CREDENTIALS="$HOME/.config/giftscraft/deploy-key.json"
```

Nothing in this repository reads it — `firebase deploy`, the CI workflow and `verify:rules` all use
their own credentials — so moving it broke nothing; that is also why finding it back in the tree
should be treated as a mistake.

### 2.2 Creating the service account

Manual route (what this project used):

1. <https://console.cloud.google.com/iam-admin/serviceaccounts?project=giftscraft-c7c9e> with the
   Firebase project selected.
2. **Create service account** → name it for its job, e.g. `github-hosting-deploy`.
3. Grant exactly the roles the deploy needs:
   - `roles/firebasehosting.admin` — create and release Hosting versions.
   - `roles/serviceusage.apiKeysViewer` — required for deploys made with the Firebase CLI.
   - *Not* `roles/firebaseauth.admin` and *not* `roles/run.viewer`: the first is only needed by
     actions that register preview URLs as Auth domains, the second only when Hosting rewrites
     target Cloud Run. Neither is used here.
4. **Keys → Add key → Create new key → JSON.** The downloaded file *is* the credential; paste its
   whole content as the value of `FIREBASE_SERVICE_ACCOUNT_GIFTSCRAFT_C7C9E` and then delete the file
   (or store it in a password manager). Never copy it into the repo, a chat, or a `.env`.

Automated alternative: `firebase init hosting:github` creates the account, the key and the GitHub
secret in one pass. It needs a GitHub personal access token pasted into its prompt, and it writes its
own `firebase-hosting-*.yml` workflows — delete those if you already have `deploy.yml`, or use it
when you also want per-PR preview channels.

Keyless alternative: Workload Identity Federation (`google-github-actions/auth` with an OIDC
provider) removes the long-lived key entirely. More setup, better posture; the workflow's auth step
is the only thing that changes.

### 2.3 Rotating or revoking

- **Lost or leaked key**: delete it in *Service accounts → the account → Keys*, then create a new one
  and update the secret. Deleting the key takes effect immediately; the next deploy fails until the
  secret is updated.
- **Retire CI deploys**: delete the service account (its role bindings go with it) and delete the
  secret. `npm run deploy:hosting` from a machine that has run `firebase login` still works.
- **Firebase web config or App Check key**: rotate in their consoles and update `.env` plus the
  secrets together — a half-updated pair is exactly the failure the shape check is meant to catch.

## 3. Deploy paths

Production is changed only by a `v*` tag. Pushing `main` or a feature branch runs CI and never
publishes. Agents and the owner cut releases from the terminal; no GitHub UI/PR is needed.

| What you want | What to run | What happens |
|---|---|---|
| **Cut a release** (normal case) | on `main`, clean tree: `npm run release -- 2026.12.18` | Runs `npm test` + `npm run lint`, pushes `main` if it is ahead, creates the annotated `v2026.12.18` tag and pushes it. The tag triggers `deploy.yml`: `verify` gates `pages`, `hosting` and `firestore` |
| **Publish a fix** | merge/fix on `main`, then a new tag (`npm run release -- 2026.12.18.1`) | Same as a release; the previous production tag stays as rollback reference |
| **Re-run a release** | `gh workflow run deploy.yml --ref v2026.12.18` (or GitHub → Actions → Deploy on that tag) | `workflow_dispatch` is accepted only on a `v*` tag; a branch dispatch does nothing |
| **Hosting only, emergency** | `npm run deploy:hosting` | `predeploy` in `firebase.json` runs `npm run build:deploy` first, so the release is never a stale `dist/`. Bypasses CI/release workflow |
| **Firestore rules only** | `firebase deploy --only firestore:rules` | Rules are attempted by the `firestore` release job; until the service account can publish them, use this command / the console |
| **Push to `main` / feature branch** | `git push` | Only CI runs (tests + type check). No production change |

`npm run deploy` is an alias for `npm run release -- <version>`; it does not directly deploy
Hosting any more. The legacy `deploy:hosting` remains for emergencies. A release script refuses a
dirty tree, a branch other than `main`, a `main` behind/diverged from `origin/main`, or a tag that
already exists locally or remotely.

**GitHub Pages environment:** releasing from a tag also requires the `github-pages` environment to
allow tags `v*`. In GitHub: *Settings → Environments → github-pages → Deployment branches and tags →
add tag pattern `v*`* (one-time). Without it the `pages` job fails with
`Tag "v..." is not allowed to deploy to github-pages due to environment protection rules` even
though Hosting and the ruleset publish correctly. The tag release `v2026.12.18` hit exactly this:
`verify`, `hosting` and `firestore` were green; `pages` was rejected until the environment allows
the tag.

**Rollback:** deploy an older tag by running the workflow on it
(`gh workflow run deploy.yml --ref v2026.12.17`). Tags are immutable; do not move one. A new tag on
an older commit is also valid, but the rerun-from-tag is simpler and keeps the release record.

Releasing `firestore.rules` after the B4 change needs no backfill: no document in production
carries the `buyerUids` mirror (the deployed rules never asked for it), and the rule keeps a
migration branch — whoever reserved can still confirm or edit, and their first write seeds the
mirror from the rows that are already there. The one gap until that happens: a reservation that
was already pooled by several people before the release lets only its reserver (or an admin)
edit the rows, and it cannot be joined by anybody else either. The seed must be the **complete**
mirror (`buyerUids.size() == buyers.size()`), and the client already writes it that way from
`buyers`; a reserver who seeds a truncated or duplicated mirror is the residual the rules cannot
close without `map()`. `RULES_EMULATOR=1 npm run verify:rules` prints the seeded legacy cases; on
the old rules they fail, on the new ones they pass.

Rules evaluate at most 1,000 expressions per request. Do not hang an admin escape on the end of a
long `||` chain: a write that has to reach it dies at the ceiling first, so even the owner gets 403
and the denial cases "pass" for the wrong reason. Admin overrides belong in their own `allow` rule
(see the `priceCents`/`isSurprise` rule in `firestore.rules`). The standalone emulator jar under a
Spanish locale turns that error into a bare 500; start it with `-Duser.language=en` to read it.

`npm run deploy:hosting` requires the Firebase CLI (`npm i -g firebase-tools`, or use
`npx firebase-tools@15`). If a dev server or `vite preview` is running, Vite's project lock makes a
plain `vite build` fail; that is why `build:deploy` passes `--bypass-lock`.

**Testing a feature before releasing:** run it in the local emulator demo first
(`docs/WORKFLOW-DEMO-TO-DEPLOY.md`): it uses the same rules and code against the `demo-giftscraft`
emulator project, touches neither `giftscraft-c7c9e` nor its statistics, and the published bundle
never carries the emulator flag. Only after the demo is green, cut the `v*` release tag above.

## 4. Verifying a deploy (do not skip)

1. **Hosting headers** — the cache policy is per path and it is the reason this project can update a
   PWA instantly:
   ```bash
   for p in / /index.html /sw.js /manifest.webmanifest; do
     printf '%-22s ' "$p"
     curl -s -o /dev/null -D - "https://giftscraft-c7c9e.web.app$p" | tr -d '\r' | grep -i '^cache-control'
   done
   # expect: no-cache, must-revalidate   for all four
   curl -s -o /dev/null -D - "https://giftscraft-c7c9e.web.app/assets/$(curl -s https://giftscraft-c7c9e.web.app/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1 | cut -d/ -f2)" | tr -d '\r' | grep -i '^cache-control'
   # expect: public, max-age=31536000, immutable
   ```
   Watch out: the header rule for `"/index.html"` does **not** match a request for `/`; both entries
   are required.

2. **The app actually boots from the deployed bundle** — open the site, and check that the config
   check is silent (no "config incomplete" banner) and that the service worker registers with the
   expected scope (`/` on Hosting, `/gifts-craft/` on Pages).

3. **Which release is live and what it contains** (Hosting):
   ```bash
   firebase hosting:channel:list --project giftscraft-c7c9e     # shows the live channel release time
   ```
   Deeper, via the Hosting API (needs an OAuth token; never print or commit it):
   ```bash
   TOKEN=$(python -c "import json,os;print(json.load(open(os.path.expanduser('~/.config/configstore/firebase-tools.json')))['tokens']['access_token'])")
   curl -s -H "Authorization: Bearer $TOKEN" \
     "https://firebasehosting.googleapis.com/v1beta1/sites/giftscraft-c7c9e/releases?pageSize=1"
   ```

4. **Firestore rules actually released** (not just "compiled locally"):
   ```bash
   TOKEN=$(python -c "import json,os;print(json.load(open(os.path.expanduser('~/.config/configstore/firebase-tools.json')))['tokens']['access_token'])")
   curl -s -H "Authorization: Bearer $TOKEN" \
     "https://firebaserules.googleapis.com/v1/projects/giftscraft-c7c9e/releases"
   ```
   The `cloud.firestore` release must point at a recent `rulesetName`.

5. **Sign-in on every host** — a popup that reaches `accounts.google.com` carrying this project's
   `client_id` proves both the provider is enabled and the origin is authorized. `auth/unauthorized-domain`
   and `auth/operation-not-allowed` are the two failures to look for, and they are per host.

6. **App Check tokens** — in DevTools → Network, a correctly wired client requests
   `www.google.com/recaptcha/enterprise.js?render=explicit` and later
   `content-firebaseappcheck.googleapis.com`. The exchange only happens when the app makes its first
   Firebase call, so it will not appear on the login screen. The authoritative numbers are in the
   console: *Security → App Check → Metrics* (valid vs invalid tokens). Keep enforcement **off** until
   that graph shows valid tokens for a few days on both hosts — what the switch does, why it starts
   off, and the safe order to turn it on: §5.

7. **Pages subpath pre-flight** (before blaming CI) — serve the built `dist/` the way Pages serves it:
   ```bash
   npm run build
   mkdir -p /tmp/pages-preview/gifts-craft && cp -r dist/* /tmp/pages-preview/gifts-craft/
   python -m http.server 8137 --directory /tmp/pages-preview
   # open http://127.0.0.1:8137/gifts-craft/ and check the SW scope is /gifts-craft/
   ```

8. **Cold-visit weight** (measure, do not guess). In DevTools console, after unregistering the service
   worker and clearing caches, else the service worker answers and every number reads 0:
   ```js
   performance.getEntriesByType('resource').reduce((a, r) => a + r.transferSize, 0) / 1024 + ' KB'
   ```
   Reference points measured on this app: ~292 KB cold without App Check, ~650 KB once the reCAPTCHA
   Enterprise script is wired (that script is ~358 KB and comes from `gstatic.com`, so it counts
   against the user's data, not against Hosting's egress).

## 5. App Check: why enforcement is off, and how to turn it on

**Registering the app is not enforcing anything.** Registering it in *App Check → Apps* only lets the
service issue tokens; every request is still accepted while enforcement is off. Enforcement is a
separate, **per-service** switch (*App Check → APIs*): Firestore, Authentication, Cloud Storage,
Functions each have their own. That is why the app can be fully wired for App Check and still be
"unenforced" — and why turning it on is a deliberate, reversible act, not a side effect of the setup.

**It is not off because it "doesn't work locally".** Local development is a different problem with a
different answer: a production key must not list `localhost`, so `localhost` genuinely cannot obtain a
token from the real provider. The supported path for that is the **debug provider** — set
`VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` in `.env`, and register that token in *App Check → Apps → your
app → ⋮ → Manage debug tokens*. Development then attests with the debug token while production attests
with reCAPTCHA, and enforcement can be on in production without breaking anyone's `npm run dev`.

**It is off because the failure mode is severe and silent until you look.** With enforcement on, any
request without a valid token is rejected: that client simply cannot read or write Firestore. Real
clients that cannot obtain a token, none of which you can see from your machine:

- browsers or extensions that block `www.google.com/recaptcha/…` or `gstatic.com` (uBlock Origin, Brave
  shields, strict privacy modes, some corporate proxies) — the script never loads, no token, no data;
- a host missing from the key's domain list. Every host is checked separately, so Hosting being listed
  proves nothing about Pages;
- token refresh failing after the TTL (1 hour by default) on a long-lived tab.

None of those produce an error you would notice until the metrics say so. Hence the order below.

**How to turn it on safely:**

1. Leave it off while you build. The app works unenforced; nothing else in this project depends on it.
2. Deploy with the key in place and get several days of real traffic on **both** hosts.
3. Open *Security → App Check → Metrics* and look at **verified vs unverified** requests per service.
   A healthy state is essentially all verified. Unverified requests are the users who would be locked
   out.
4. Enable enforcement **one service at a time**, starting with Firestore — that is the service holding
   the data this app protects. Watch the metrics for a day.
5. Then do Authentication. Cloud Storage and Functions are unused today, so leave them alone.

**Rollback is immediate and total:** switch the service's enforcement back off in *App Check → APIs*
(or `PATCH …/services/firestore.googleapis.com?updateMask=enforcementMode` with `UNENFORCED`).
Requests are accepted again within seconds. That switch is the reason it is safe to try.

### Current state

| Service | Enforcement | Since |
|---|---|---|
| `firestore.googleapis.com` | **UNENFORCED** (turned back off 2026-12-11) | was ENFORCED 15:21 → 16:2x |
| `identitytoolkit.googleapis.com` (Authentication) | `UNENFORCED` | — (deliberate: one service at a time) |

**Correction to an earlier claim in this runbook.** Enforcement had been switched on because "the
client wiring was verified on the live bundle". That verification was done against a *local*
build — which reads `.env` — while the artifact the CI publishes reads repository **secrets**, and
`VITE_FIREBASE_APPCHECK_SITE_KEY` was not among them. The deployed bundle therefore initialised no
App Check at all (`initAppCheck()` returns false without a key), and with Firestore enforced every
request from a signed-in user was rejected: sign-in worked, nothing else did. The secret has been
created, and enforcement is back off until a build that carries the key has been verified.

Before enforcing, run these three checks — in this order:

1. **The secret exists**: `GET /repos/{owner}/{repo}/actions/secrets` lists
   `VITE_FIREBASE_APPCHECK_SITE_KEY`. A missing secret is not an error in GitHub Actions: the
   workflow silently substitutes an empty string, which is how this was missed.
2. **The published artifact carries it**: `curl -s <site>/assets/index-*.js | grep -c '<siteKey>'`
   must be ≥ 1. Checking the local `dist/` proves nothing about the deploy.
3. **The browser obtains a token**: on the deployed site, the first Firestore call triggers an
   exchange against `content-firebaseappcheck.googleapis.com`; App Check → Metrics then shows
   verified requests. Only then flip the switch.

What enforcement means in practice:

- Sign-in is unaffected while Auth stays unenforced; the browser obtains an App Check token on the
  first Firestore call.
- **Local development needs the debug provider**, or Firestore calls are rejected. `.env` carries a
  registered debug token in `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`; it only applies to the dev server
  (`import.meta.env.DEV`), so a local `npm run preview` of a production build has no token and
  cannot reach Firestore. `npm run verify:rules` hits the same wall: run it while enforcement is
  off, or register a debug token for the web app in the console (*App Check → Apps → Manage debug
  tokens*).
- Honest limit: a script driving a **real browser** still obtains valid tokens. App Check removes
  `curl`, the raw REST API and naive scrapers; it does not turn the client into a trusted party.
  Nothing does — the client is untrusted by definition.

## 6. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `pages` job fails at **`actions/configure-pages`** with "Get Pages site failed … Not Found" | Pages is not enabled on the repository. | *Settings → Pages → Source: **GitHub Actions***. |
| `pages` job fails at **`actions/deploy-pages`** | Pages is enabled but publishing from a branch, which cannot consume a workflow artifact. | Same setting: the Source must be **GitHub Actions**, not "Deploy from a branch". |
| `GET /repos/{owner}/{repo}/pages` returns 404 | **Misleading on its own**: the endpoint requires authentication, so anonymous calls 404 whether or not Pages is enabled. | Trust the workflow step that fails, or query it with a token. |
| `hosting` job succeeds but nothing is published | The service-account secret is missing; the job skips the deploy steps on purpose and prints a notice. | Add `FIREBASE_SERVICE_ACCOUNT_GIFTSCRAFT_C7C9E`, or deploy locally with `npm run deploy:hosting`. |
| Sign-in works, then **every** Firestore call fails with a generic `permission-denied` | App Check is enforced on Firestore and the build has no site key, so requests carry no token. A missing GitHub secret is substituted with an empty string, so the workflow stays green. | Create the `VITE_FIREBASE_APPCHECK_SITE_KEY` secret, redeploy, grep the published `index-*.js` for the key, and only then re-enable enforcement. |
| Hosting deploy fails with a permissions error | The service account is missing `roles/firebasehosting.admin`, or `roles/serviceusage.apiKeysViewer` for CLI deploys. | Grant them on the project. |
| `firebase deploy` dies with "Found another Vite build process for this project (PID …)" | A dev server or `vite preview` holds the project lock; `predeploy` inherits it. | Use `npm run build:deploy` (`--bypass-lock`); `predeploy` already does. |
| Sign-in fails with `auth/unauthorized-domain` on one host but not the other | Authorized domains are per origin. | Add that host under *Authentication → Settings → Authorized domains*. |
| Sign-in fails with `auth/operation-not-allowed` | Google provider disabled. | *Authentication → Sign-in method → Google → Enable*. |
| App Check tokens rejected although the client looks right | The registered provider and the client provider disagree (Enterprise vs v3), or the host is missing from the key's domain list. | The client uses `ReCaptchaEnterpriseProvider`; the App Check registration must be reCAPTCHA **Enterprise** and the key's domain list must name every host — host only, never a path, and never `localhost`. |
| App Check logs "skipped: … still a placeholder" | `VITE_FIREBASE_APPCHECK_SITE_KEY` is empty. | App Check is optional; fill the key when you are ready. Local development uses `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` instead, because production keys must not list `localhost`. |
| A change is not visible after a deploy | An open tab keeps the build it loaded — by design since T31. | The banner says "a new version is ready"; tap reload. A tab left open checks when it becomes visible and every 30 minutes. See 6.1. |
| The app shows a white page after being reopened | The tab was open across a deploy and the chunk it needs is gone: it is not in the new precache and the file is not on the host. | It no longer can: the stale-chunk guard paints a reload panel instead of leaving nothing. If no panel appears, the failure is earlier than the bundle — check what the host returns for `index.html`. |

### 6.1 How an update reaches an open tab (measured 2026-12-12)

The worker is registered in **prompt** mode (`vite.config.ts`: `registerType: 'prompt'`,
`injectRegister: null`). The generated `sw.js` calls `skipWaiting` only from the `SKIP_WAITING`
message and never calls `clientsClaim`, so a new build **waits** instead of taking over the page.
The banner is `src/components/UpdatePrompt.tsx`; the tab asks for a newer worker when it registers,
on every `visibilitychange` to visible and every 30 minutes (`UPDATE_CHECK_MS` in `src/lib/pwa.ts`).

Sequence used to prove it — real Chromium against `vite preview` on `localhost:4173`:

| Step | Observed |
|---|---|
| Load v1, reload | `serviceWorker.controller` = `/sw.js` — a first load is uncontrolled on purpose |
| Build v2 with a different asset hash, leave the tab open | — |
| Reload the tab running v1 | still `index-DEXCllih.js`, `registration.waiting` = true, banner "Hay una versión nueva" |
| Tap *Recargar* | page loads `index-DaGUrHtE.js`, no waiting worker, app rendered |
| `import()` the v1 chunk, which no longer exists | unhandled rejection → `#giftscraft-reload-panel`, copy "esta pestaña se ha quedado atrás", `role="alertdialog"` |

On production after the release: `/assets/index-CN8znlHr.js` — the chunk the previous build served —
answers **404**, and `sw.js` carries `skipWaiting` only inside the message handler, no `clientsClaim`.

**Accepted, not fixed:** GitHub Pages cannot set headers and serves `index.html` with `max-age=600`,
so a *hard* reload can hand back a ten-minute-old document. That does not break the handshake — the
browser always revalidates the top-level `sw.js` (`updateViaCache` defaults to `imports`), and a
controlled tab loads the document from the precache. So on Pages a manual reload can still show the
previous build for up to ten minutes and recovers on the next check; Hosting's `no-cache` is
immediate.

**Not exercised:** the *installed* PWA (standalone window) across a deploy. Same worker, same
banner, but nobody has installed it on a device and watched it update.

## 7. Tests worth running before a release

| Command | What it proves |
|---|---|
| `npm test` | Pure domain logic: money in cents, draw with exclusions, config shape checks, auth error mapping, wish permissions and recipient redaction. Fast, no network. |
| `npm run build` | Types plus the production bundle. |
| `npm run verify:rules` | **Against the live project**: creates two throwaway accounts and asserts both directions of the security rules — what a member may read and write, and what the recipient must be denied. Needs the Email/Password provider enabled (turn it off again if the app does not use it) and App Check enforcement off, or a registered debug token. |
| `RULES_EMULATOR=1 npm run verify:rules` | The same suite against the local Firestore + Auth emulators (`firebase emulators:exec --only firestore,auth --project demo-giftscraft`), same payloads, no production writes. Needs a JDK: **firebase-tools 15 refuses Java 17**, it wants 21+ (25 is what was tested). Use it to show a rule change failing on the old rules and passing on the new ones. |

## 8. Cost and quota notes

- **Hosting (Spark)**: no-cost up to 10 GB/month of data transfer; past it, Spark **disables** the
  site until the next month, while Blaze bills overage (~$0.15/GiB). Adding a budget alert, and a
  quota cap if you want a hard stop, is the cheap insurance.
- **Firestore (Spark)**: 50k document reads and 20k writes per day, 1 GiB stored, 10 GiB/month egress.
  For a collaborative app with live listeners this is the quota that binds first, not Hosting.
- **App Check / reCAPTCHA Enterprise**: no-cost up to 10k assessments per month, then paid. The token
  TTL decides how often a session re-attests (the library refreshes at roughly half the TTL, so the
  1-hour default is ~2 per hour per active session).
- **GitHub Pages**: 1 GB published site, ~100 GB/month soft bandwidth, 10 builds/hour (not applicable
  when publishing through a custom Actions workflow, which this repo does).

## 9. Data durability and backups

**A service incident does not lose your data; a delete does.** Firestore is managed and replicated, and
none of this project's deploy paths touch documents — Hosting releases and rules releases are separate
from data. The realistic ways to lose data here, in order:

1. a client bug or a bad rule that deletes documents;
2. a manual `firebase firestore:delete` or a bulk delete from the console;
3. an accidental project deletion;
4. a mistaken migration.

**What the rules currently allow to be deleted** (review this before opening to the public): a group
owner may delete the group document, and a member may delete their own membership. Firestore does *not*
cascade deletes, so an owner deleting a group leaves orphaned `wishes`/`members` documents behind — that
is a data-integrity bug rather than a data-loss one, but it is the same code path a destructive mistake
would take.

**On Spark there is no managed backup.** The Firestore quotas page lists PITR data, Backup data,
Restore, Clone and TTL deletes as features that *"don't include free usage"* and need billing enabled.
So either enable Blaze (with a budget alert) and schedule backups, or keep your own exports. This is
task **T15**.

**Free alternative, scriptable today.** The Firestore REST API with a privileged credential
(Application Default Credentials — the Firebase CLI's own login works) can read the entire database.
Reads only, so it costs quota but no money. Two calls make a recursive walk, and both were verified
against this project with `firestore.googleapis.com` **ENFORCED**:

```bash
# 1. root collections
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  "https://firestore.googleapis.com/v1/projects/giftscraft-c7c9e/databases/(default)/documents:listCollectionIds"
# → {"collectionIds":["groups","invites","users"]}          (verified 200)

# 2. documents of one collection, paged
curl -s -H "Authorization: Bearer $TOKEN" \
  "https://firestore.googleapis.com/v1/projects/giftscraft-c7c9e/databases/(default)/documents/groups?pageSize=300"
# repeat with &pageToken=... until it is absent               (verified 200)

# 3. subcollections of a document — this is the recursion step
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  "https://firestore.googleapis.com/v1/projects/giftscraft-c7c9e/databases/(default)/documents/groups/<id>:listCollectionIds"
```

**App Check enforcement does not block any of this.** A request carrying only the public apiKey is
rejected now, while an IAM-authenticated one (console, CLI, ADC scripts, anything with a service
account) returns 200 — verified after enforcement was switched on. Privileged access is deliberately
outside App Check's reach; enforcement guards the client path, not your own tooling.

**Restoring** is the part money decides: `firebase firestore:import` and `databases:importDocuments`
need Blaze, so the free path is to replay a JSON/NDJSON dump with a small script against the same two
endpoints (`PATCH …/documents/<path>` per document). For a database this size that is minutes of work;
for a large one, upgrade and use a real import. Whichever you pick, **write the restore procedure down
before you need it**, and run it once against a scratch project so it is not theory — that is the
acceptance criterion of T15.
