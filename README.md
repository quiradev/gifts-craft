# GiftsCraft

Collaborative group-gift and Secret Santa web app. Static PWA on **Firebase Hosting and GitHub
Pages** (one build, two hosts), backend on **Firebase** (Google auth + Firestore real time + App
Check), bilingual UI (**en / es**).

The design system lives in [`DESIGN.md`](DESIGN.md); the architecture, data model, rules engine and
task register live in [`docs/`](docs/); credentials, deploy paths and verification are in
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

> ⏳ **Hay pasos pendientes de aplicar en la máquina del dueño** (publicar las reglas de Firestore,
> verificar y volver a crear un deseo): [`docs/PENDING.md`](docs/PENDING.md) tiene el orden y los
> comandos. Se tacha al hacerlo.

---

## Stack

| Layer | Choice |
|---|---|
| Build | Vite 8 + TypeScript 7, ES modules, hash routing |
| UI | React 19 + Tailwind CSS 4 (tokens exported from `DESIGN.md`) |
| Backend | Firebase Auth (Google), Cloud Firestore, App Check (reCAPTCHA Enterprise) |
| PWA | `vite-plugin-pwa` (Workbox): app shell precached, Firestore/Auth **NetworkOnly** |
| i18n | Typed `en`/`es` catalogues, browser detection, `localStorage` override |
| Icons | Google **Material Icons**, self-hosted from `@fontsource/material-icons` (no CDN, so the glyphs are precached and survive offline) — `src/components/Icon.tsx` |
| Tests | Vitest (pure domain logic: money, draw engine, rule normalisation) |
| Deploy | GitHub Actions → **Firebase Hosting + GitHub Pages** from one `dist/` (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)) |

## Local development

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests
npm run build        # tsc --noEmit && vite build  → dist/
npm run preview      # serve the production build
npm run verify:rules # live check of firestore.rules against the real project
npm run tokens       # regenerate src/styles/theme.css from DESIGN.md
```

Without a `.env`, the app builds and renders, but sign-in is disabled and it says so.

## Firebase project — step by step

Do these once; they take about ten minutes.

1. **Create the project** — <https://console.firebase.google.com> → *Add project* → any name
   (this repo's is `giftscraft-c7c9e`) → Google Analytics is optional.
2. **Register the web app** — project overview → the `</>` icon → nickname `gifts-craft`
   web → *Register app*. Firebase shows a `firebaseConfig` object: **copy it**, it is
   what step 7 needs. Skip the CLI snippets it offers.
3. **Enable Google sign-in** — *Build → Authentication → Get started → Sign-in method →
   Google → Enable*, pick a support email, *Save*.
4. **Authorise your domains** — *Authentication → Settings → Authorized domains → Add
   domain*:
   - `localhost` (already there)
   - `<project-id>.firebaseapp.com` and `<project-id>.web.app` (Hosting — usually already
     there once Hosting is set up)
   - `<your-github-user>.github.io` (Pages: the **host** only, never the `/repo/` path)
   - your custom domain, if you have one
   The list is per origin, so a missing entry fails on that host only, with
   `auth/unauthorized-domain`.
5. **Create Firestore** — *Build → Firestore Database → Create database → Production
   mode* → region `europe-west1` (or `europe-west3`). Production mode starts locked down;
   the rules in this repo open exactly what the app needs.
6. **Create the security rules deploy** — in the repo root:
   ```bash
   npx firebase-tools login
   npx firebase-tools use --add          # pick your project, alias "default"
   npx firebase-tools deploy --only firestore:rules
   ```
   `.firebaserc` holds that project id for the default alias; `firebase use --add` rewrites it, so
   check the id there matches the project you created before deploying rules.
7. **Write `.env`** — copy `.env.example` and fill the values from step 2:

   | Variable | Where it comes from |
   |---|---|
   | `VITE_FIREBASE_API_KEY` | `firebaseConfig.apiKey` |
   | `VITE_FIREBASE_AUTH_DOMAIN` | `firebaseConfig.authDomain` |
   | `VITE_FIREBASE_PROJECT_ID` | `firebaseConfig.projectId` |
   | `VITE_FIREBASE_STORAGE_BUCKET` | `firebaseConfig.storageBucket` |
   | `VITE_FIREBASE_MESSAGING_SENDER_ID` | `firebaseConfig.messagingSenderId` |
   | `VITE_FIREBASE_APP_ID` | `firebaseConfig.appId` |
   | `VITE_FIREBASE_APPCHECK_SITE_KEY` | *App Check* (step 8), optional locally |

   These identifiers are **public by design** — they ship inside every client bundle.
   Security comes from the rules, App Check and the domain allow-list, never from hiding
   them. Never commit a service-account JSON; `.gitignore` already blocks those.
8. **App Check (recommended before going public)** — two halves, and the order matters:
   1. In the **Google Cloud console → Security → Fraud Defense (reCAPTCHA)** with the same
      project selected, enable the reCAPTCHA Enterprise API and **Create key**: application
      type *Web*, domain verification **on**, and add **every** host you serve from
      (`giftscraft-c7c9e.web.app`, `quiradev.github.io`) — *never* `localhost` on a key used
      in production. Leave *"Use checkbox challenge"* unselected: score-based keys stay
      invisible to the user. Copy the **key ID**.
   2. In the Firebase console → *Security → App Check → Apps → your web app → reCAPTCHA
      Enterprise*, paste that key as the site key, keep the 1-hour token TTL and the 0.5 app
      risk threshold, and Save. Put the same key in `VITE_FIREBASE_APPCHECK_SITE_KEY`.
   The client provider and the console registration must agree: `src/firebase.ts` uses
   `ReCaptchaEnterpriseProvider`, so registering the app for reCAPTCHA **v3** would make every
   token fail verification. Local development does not need the key — set
   `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` instead. Only turn *enforcement* on after a few days of
   valid tokens in the App Check metrics; the app initialises App Check only when the key exists, so
   until then everything works unenforced. What the enforcement switch actually does, why it starts
   off and the safe order to turn it on (per service, with rollback): [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) §5.
9. **Emulators (optional)** — `npx firebase-tools emulators:start --only auth,firestore`.
   Use this to prove the rules before touching production.

## Hosting — one artifact, two targets

The build is host-agnostic on purpose: Vite emits relative URLs (`base: './'`), the router is
hash-based and the service worker scope is relative, so the **same `dist/`** is valid at the root of
a Firebase Hosting site and under a GitHub Pages project subpath. `.github/workflows/deploy.yml`
publishes both from one push to `main` — the Pages job, plus a Firebase job that stays dormant until
its credential exists.

| Target | URL | How it deploys |
|---|---|---|
| Firebase Hosting | <https://giftscraft-c7c9e.web.app> | `firebase deploy --only hosting` (builds via `predeploy`), or CI |
| GitHub Pages | <https://quiradev.github.io/gifts-craft/> | push to `main` (CI) |

**Once, in Firebase — both hosts must be allow-listed**, or sign-in fails with
`auth/unauthorized-domain`:

- *Authentication → Settings → Authorized domains*: `localhost`, `giftscraft-c7c9e.firebaseapp.com`,
  `giftscraft-c7c9e.web.app`, `quiradev.github.io`.
- *App Check → reCAPTCHA Enterprise*: the key is created in the **Google Cloud console**
  (*Security → Fraud Defense*), and its domain list must name **both** hosts
  (`giftscraft-c7c9e.web.app` and `quiradev.github.io`). Match on host only — never paste the
  `/gifts-craft/` path, and never add `localhost`.

**Once, in GitHub**: *Settings → Pages → Source: **GitHub Actions*** (not "Deploy from a branch" —
the workflow uploads an artifact, and `deploy-pages` cannot publish from a branch source).

Then add the **repository secrets** (*Settings → Secrets and variables → Actions*). Secrets are not
files: they live in the repository settings, encrypted and write-only, and the workflow injects them
at build time, so nothing is ever added to the repository or to git history.

| Secret | Required for | Public? |
|---|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | both hosts | yes — they ship in the bundle |
| `VITE_FIREBASE_APPCHECK_SITE_KEY` | both hosts (optional) | yes |
| `FIREBASE_SERVICE_ACCOUNT_GIFTSCRAFT_C7C9E` | only the `hosting` job | **no — a private key** |

Without the `VITE_*` secrets the Pages build still succeeds but ships an app that reports itself as
unconfigured. Without the service-account secret, the `hosting` job skips itself with a notice.
Where each value comes from, how to create the service account and how to rotate any of them:
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) §2.

**Two hosts, two origins**: Auth sessions (localStorage), service-worker caches and App Check tokens
are all per-origin. Someone who visits both signs in twice and downloads the shell twice — that is
the price of the second URL, not a bug.

### How to deploy

| What you want | What to run |
|---|---|
| **Cut a release** (normal case) | On `main`, with a clean tree: `npm run release -- 2026.12.18` — runs tests, creates the annotated `v2026.12.18` tag and pushes it. Publishing the tag runs the deploy workflow (Pages + Hosting) |
| **Publish a fix** | Merge/fix on `main`, then a new tag (e.g. `npm run release -- 2026.12.18.1`) |
| **Deploy from a tag without a local terminal** | `gh workflow run deploy.yml --ref v2026.12.18` (or GitHub → Actions → Deploy → Run workflow on that tag) |
| **Hosting only, emergency** | `npm run deploy:hosting` — `predeploy` rebuilds `dist/` first; bypasses the release workflow |
| **Firestore rules only** | `firebase deploy --only firestore:rules` |

Pushing `main` or a feature branch **does not deploy**: it only runs CI. Release tags are the
production boundary; agents cut them with `npm run release -- <version>` when asked, and do not need
the GitHub web UI for PRs, merges or releases.

What each host serves is decided only by which job runs; the artifact is the same `dist/` in every
path, so there is nothing to keep in sync by hand.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Button disabled, "Firebase config incomplete…" names variables | Those variables are still empty or still hold the console templates (`TU_API_KEY_AQUÍ`). Values are shape-checked, so a placeholder never enables a button that can only fail. | Paste the real values from *Project settings → Your apps → Web app → SDK setup and configuration*. |
| `auth/configuration-not-found` (also `CONFIGURATION_NOT_FOUND` on `accounts:createAuthUri`) | Google sign-in is not enabled for the project. | *Authentication → Sign-in method → Google → Enable*, then Save. |
| `auth/unauthorized-domain` | The origin (e.g. `quiradev.github.io`) is missing from the allow-list. | *Authentication → Settings → Authorized domains → Add domain*. |
| App stuck on the loading state | Auth never reported back (network, project misconfigured). The app gives up after 10s and explains instead of hanging. | Check the connection, then the Authentication tab of the project. |
| App Check logs "skipped: … still a placeholder" | `VITE_FIREBASE_APPCHECK_SITE_KEY` is not filled. App Check is optional and off by design. | Create a score-based key in *Google Cloud console → Security → Fraud Defense*, register the app for **reCAPTCHA Enterprise** in *App Check → Apps*, and paste the key. |

Cheap server-side probe of a project (no console needed, uses only the public web key):

```bash
curl -s "https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=$VITE_FIREBASE_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"providerId":"google.com","continueUri":"http://localhost:5173/"}'
# {"error":{"message":"CONFIGURATION_NOT_FOUND"…}} → Google provider disabled
# {"authUri":"https://accounts.google.com/o/oauth2/auth?…"}     → provider enabled
```

## Layout

```
index.html              shell + manifest hooks
src/
  app/                  router (hash), App shell
  auth/                 AuthProvider: popup → redirect fallback, session restore
  components/           Shell, sheets, icons (`Icon.tsx`), floating menus (`Menu.tsx`)
  data/                 Firestore access (users, groups, members, invites, wish photos)
  i18n/                 typed en/es catalogues + provider + switcher
  lib/                  pure domain: money, draw engine, settings rules
  styles/               app.css, generated theme.css (DESIGN.md tokens)
  views/                Login, Dashboard, CreateGroup, GroupView
public/icons/           PWA icons (192, 512, maskable)
firestore.rules         security rules (deployable)
docs/                   architecture, data model, rules engine, task register
```

## Conventions (non-negotiable)

1. **English** in code, identifiers, comments, commits, docs and CI. The **UI** is
   bilingual (`en`/`es`).
2. **Money is integer cents** (`priceCents`, `amountCents`). Formatting happens in the UI.
3. **Recipient blindness** is enforced by Firestore rules through separate documents —
   never by hiding things in the client.
4. **No new design tokens.** Colours, radii and typography come from `DESIGN.md`; a stray
   hex in CSS is a bug.
5. **Work is declared in [`docs/TASKS.md`](docs/TASKS.md)** and executed through the
   Hermes kanban board `giftscraft`.
