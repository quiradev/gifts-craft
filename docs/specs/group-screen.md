# The group screen and the reserve sheet

**What this is.** The interface contract of `#/g/<groupId>/<tab>`: the DOM order of every
surface, what it shows in each state, the exact copy in both languages, and the design tokens
involved. It describes the code as it stands, not an intention — every claim cites a file, and
anything that exists only in a design or a task is listed at the end under *Not specced here*.

**Why it exists.** Two people building the same screen from `PRODUCT-SPEC.md` alone produce two
different screens: the product spec says what a group does, not what the tab bar looks like in
the empty state or how the invite code is spaced. This is the sheet you copy from when you touch
the screen.

Sources: `src/views/GroupView.tsx`, `src/views/group/*.tsx`, `src/components/{WishCard,Sheet,
WishDetailSheet,GroupRules,RevealOverlay,WishSheet,ShareInvite,Shell,ProfilePanel}.tsx`,
`src/i18n/{en,es}.ts`, `DESIGN.md`. Strings below were extracted from the catalogues, not retyped.

---

## 1. The route and the tabs

- Route: `#/g/<groupId>/<tab>`, hash routing, no server rewrites (`src/app/router.ts`).
- Tabs come from `visibleTabs(settings, exclusionCount)` (`src/app/groupTabs.ts`): `wishes`, `draw`,
  `members` — and `draw` is dropped whenever the rules cannot name a pairing: `all_to_all`, always,
  because everybody gives to everybody; and `custom` with no gifts-per-person count
  (`maxGifts`/`minGifts` both `null`) and no vetoed pair, which is a "todos a todos" by another name.
  A `custom` group that sets a count or excludes a couple keeps the tab. **`settings` is not a tab**:
  it lives behind the gear next to the group name (`#/g/<id>/settings`), because this screen is the
  lists plus the draw, not an admin console.
- A URL naming a tab the mode hides (an old link, a bookmark) is resolved by
  `resolveTab(tab, settings, exclusionCount)` to `wishes` instead of showing a blank screen.
- Labels come from one map, `TAB_LABELS` (`src/views/GroupView.tsx`): `tab.wishes`, `tab.draw`,
  `tab.members`, `tab.settings` (the last one only for the gear's `aria-label` and `title`).
- The tab bar is a horizontal scroller (`overflow-x-auto`) that never wraps: at 320px three tabs
  scroll rather than shrink below their `touch-target` height.
- **Widths on a desktop.** `Shell` gives every screen `max-w-[1120px]`. The three tabs that are a
  column of controls — draw, members, rules — are `mx-auto w-full max-w-2xl` (`max-w-3xl` for the
  member list), so they sit centred instead of hugging the left edge of a wide window, and the wish
  board uses `sm:grid-cols-2 lg:grid-cols-3` inside `max-w-5xl` (T63).

## 2. Anatomy, top to bottom

### 2.1 The chrome that wraps every screen (`Shell.tsx`)

1. **Header** — `sticky top-0 z-20`, 64px tall, `bg-surface/95` with `backdrop-blur`, 1px
   `border-border` underneath. Left: the brand (a 32px square with `G`, rounded `lg`, `bg-primary`,
   `text-surface`) and `app.name` in Bricolage at `text-lg`. Right: the person's face
   (`ProfileButton`) when signed in, the language picker when not.
2. **Offline bar** — only when `navigator.onLine` is false: full-width strip,
   `bg-primary-soft`, `text-warning`, `state.offline`, `role="status"`.
3. **Main** — `max-w-[1120px]`, `px-4 py-6` on phones, `sm:px-6 sm:py-10` from 640px.

### 2.2 The group header (`GroupHeader.tsx`, mounted by `GroupView.tsx`)

Two rows, and the phone layout is the reason there are two (T63). The old one put the gear, the ⓘ and
a "Share link" **word** in the same row as the name, so at 390px a long group name was cut to an
ellipsis — the one piece of text on the screen that has to be readable in full.

1. **The way back and the controls.** `← home.title` (an `arrow_back` icon plus the words, in
   `text-sm text-muted`) on the left; on the right a row of three 36px circles, each one icon with
   its `aria-label`/`title`:
   - the gear — a link to `#/g/<gid>/settings`, `tab.settings`, `aria-current` while that route is
     the one you are on;
   - the ⓘ (`RulesButton` → `rules.open`), which opens the same dialog the first visit shows;
   - share (`ShareInvite compact` → `invite.share`, and `invite.copied` with a tick while the
     confirmation lasts).
2. **The name and the code.** `h1` in `font-display`, `text-2xl font-bold`, **no `truncate` and no
   `line-clamp`**: it wraps into as many lines as it needs (`wrap-break-word`). Beside it (below it
   on a phone, at the right end of the same line from `sm`) the `settings.invite` label and the code
   in `numeric` with `tracking-[0.2em]`, on a `bg-surface` chip.

Every icon comes from `src/components/Icon.tsx` (Google's Material Icons, self-hosted from
`@fontsource/material-icons`; `font-display: block`, so a glyph never flashes as the word it is
named after). Adding one means adding its name to `ICONS` first — the list is closed, so a typo is a
compile error instead of an invisible button. Nothing in the header is a primary button: the
screen's one primary lives in the tab.

### 2.3 The notices band

Between the header and the tab, in this order — each is optional and they do not stack two
talking about the same thing:

| Band | When | Look |
|---|---|---|
| `RemovedNotice` (`GroupView.tsx:280`) | the viewer is no longer a member (`permission-denied` from the group or its members) | `border-danger/40`, title `group.removed.title`, body `group.removed.body`, one action `group.removed.action` |
| Tab bar (`GroupView.tsx:283`) | hidden while `removed`; two tabs, not three, when `visibleTabs` drops `draw` (`all_to_all`, or `custom` with nothing to pair) | pills: active is `bg-secondary text-neutral`, the rest `text-muted hover:text-secondary` |
| Load error (`GroupView.tsx:300`) | the snapshot failed for a reason other than permission | `bg-primary-soft text-danger`, `role="alert"`, `state.loadFailed` |
| Toast (`GroupView.tsx:306`) | after any action reports back | `role="status"`, `bg-primary-soft text-danger` for errors, `bg-neutral` for info, dismisses itself after 6 s |

### 2.4 Wishes tab (`WishesTab.tsx`)

1. Heading `wishes.title` (`font-display text-xl`) with **`wishes.add`** — the screen's primary
   button — on the right.
2. **`wishes.mine`** section: the viewer's own wishes. Empty state is a dashed card with
   `wishes.emptyMine`.
3. One section per other member, in membership order: a 24px avatar (when they have one) and
   `wishes.forName`; inside, the member's cards on a grid (`sm:grid-cols-2`), or the dashed
   `wishes.emptyOthers` when they have none.

#### The wish card (`WishCard.tsx`)

`article`, `rounded-2xl border border-border bg-surface`, and **the whole card is one button**:
`w-full`, `flex gap-3`, `p-3`, `text-left`, `aria-label` from `wishes.openLabel`. A tap opens the
wish in `WishDetailSheet`, which is also where the lifecycle actions live — the card is a summary,
so the only honest thing a tap can do is show the whole item. It holds no links for the same reason
(an `<a>` inside a `<button>` is invalid): the store link is one tap away in the sheet.

1. **Thumbnail** 80×80, `rounded-xl`, `bg-primary-soft`; the image `loading="lazy"`, or the first
   two letters of the store or title when there is no image. The URL comes from `imageSrc`, resolved
   by the list (`wishImageSrc`): a photo picked on a phone is a data URL fetched per wish from
   `media/photo`, and `imageUrl == 'media'` is a pointer, never a URL to paint (§2.4a).
2. **Title** — `line-clamp-2 text-sm font-semibold`, `wishes.noTitle` when empty.
3. **Status badge** — top right, `rounded-full px-2 py-0.5 text-[11px] uppercase tracking-wide`,
   one of `wishes.status.available` (`bg-neutral text-muted`), `.reserved` (`bg-tertiary
   text-secondary`), `.bought` (`bg-success text-surface`). Never two at once.
4. **Description** — `line-clamp-2 text-sm text-muted`.
5. **Price and store** — one line, `text-xs text-muted`; the price in `numeric` (or `wishes.noPrice`
   once the buyer space has loaded), the store as plain text (see above: no link inside the button).
6. **Buyers** — `wishes.you` / the member's name / the alias, joined with `·`.
7. **Edit pencil** — the `edit` icon, in a small row under the card, `size-9`, `aria-label` from
   `wishes.editLabel`. It shows exactly when `canEditWish(wish, viewerUid)` agrees with the
   deployed rule: the recipient of the list, or whoever wrote the item — **not an admin**, which
   is why the helper takes no role (T49). It is **not** gated on `state`, so it is also on the
   viewer's own cards, which arrive blind.

**Editing an existing item** (`WishSheet.tsx` with `wish` set, opened from the pencil or from the
detail sheet's `common.edit`) is the same form that creates one, with two differences the server
dictates: the recipient is shown, not chosen (`recipientUid` is outside the rule's field whitelist),
and the price is **editable at any time** (owner's decision, 2026-12-13; it used to be fixed at
creation, and the form said so — that was wrong). An empty field means "no price" when the value
arrived prefilled, and "leave it alone" on the viewer's own list, whose buyer space is never read
(`priceEdit` in `src/lib/money.ts`). `wishForm.delete` turns the footer into
`wishForm.deleteYes` / `wishForm.deleteNo`, and it is only offered where `canDeleteWish` agrees:
the list owner, or an admin — not the author of a surprise.

**Three absences that must not look alike:**

| Absence | Meaning | What the card does |
|---|---|---|
| `isRecipientBlind(wish, viewerUid)` | this is the viewer's own gift | no badge, no price, no buyers — the absence *is* the design, not a hidden element; the card still opens, because the notes and the link are theirs to read |
| `wish.state === null` | the buyer space has not been watched yet (the listener opens when the card approaches within 200px) | no badge, no price placeholder until it arrives; the card still opens |
| `status === 'unknown'` | loaded, and the state says nothing | no badge; the card is still openable |

#### 2.4a The photo of a wish (`src/lib/images.ts`, `src/data/wishImages.ts`)

A wish's picture is either the link's `og:image` or a file the person picked — never both, and the
picked one wins (owner's decision, 2026-12-13; T64). There is no Cloud Storage in this project (the
bucket does not exist and enabling it needs a paid plan), so the file is stored as a data URL in
**its own document**, `…/media/photo` under the wish, and `imageUrl` holds the marker `media`:

| Where | What |
|---|---|
| `imageUrl` | `null`, an absolute URL from the link, or the marker `media` |
| `…/media/photo` | `{ dataUrl, updatedAt }` — the JPEG the client re-encoded, at most 600 000 characters |
| `WishSheet` | gallery input (`accept="image/*"`) + camera input (`capture="environment"`) + remove, and a hint while `imagePreparing` |
| `WishCard` / `WishDetailSheet` | paint `imageSrc`; the marker is never painted as a URL |

Why a document of its own: every writable field of the wish is in the rules' whitelist and every
list snapshot carries the whole document, so a few hundred kilobytes there would be re-downloaded by
the whole group at every change to the item. The list reads the photo once, only for the wishes that
have one (`GroupView` effect over `visibleWishes`), and `deleteWish` takes the photo with the wish in
one batch. Re-encoding also strips EXIF, so the GPS of somebody's house does not travel with the
picture.

### 2.5 Draw tab (`DrawTab.tsx`)

1. `draw.title` + `draw.hint`.
2. **Your card** section: `draw.yours` with the recipient's name in `text-lg`, or `draw.notDrawn`;
   below it `draw.drawnAt` with the local date, `draw.rerunWarning` once a draw exists and the
   viewer is an admin, and `draw.ownerOnly` for everyone who is not the owner.
3. **Exclusions**: `settings.exclusionsTitle` + `settings.exclusionsHint`, one row per member
   (`exclusions.count` when they have vetoes) that expands into chips of the others
   (`exclusions.forMember`): checked chips are current pairs, tapping toggles one. Chips that
   `canExcludePair` refuses are disabled with `exclusions.whyBlocked` (adding them would leave
   somebody with a single possible partner) and the open row explains it with
   `exclusions.blockedNote`. A config that already strands somebody shows `exclusions.forced`.
   Below, the current pairs are listed `A ✕ B` with a `common.delete`, or `draw.blockedPairs`
   when there are none.
4. **The draw button** — owner only, full width, `draw.run` or `draw.rerun` once drawn; re-running
   asks with `draw.rerunConfirm`. An impossible draw shows `draw.impossible` with the names caught
   in the deadlock; a draw where somebody has only one possible partner shows `draw.forced`.
5. **The full table** (`draw.fullTable`) — owner only, once assignments exist: giver → recipient(s).

### 2.6 Members tab (`MembersTab.tsx`)

1. `members.title` + `members.rolesHint`.
2. A list of rows, each `rounded-2xl border border-border bg-surface p-3`: 36px avatar (or the
   initial on `bg-primary-soft`), name (plus ` (members.you)`), a role badge
   (`group.role.owner|admin|member`), and then the two controls — `members.makeAdmin` /
   `members.removeAdmin`, and `members.remove` for anyone who is not the owner and not the viewer —
   in **two shapes**: from `sm` up they are the text buttons of always; on a narrower screen they
   collapse into one `⋮` (`size-9`) whose `aria-label` is `members.actions`, and the two actions open
   as a floating menu (`Menu.tsx`, portalled to `document.body` so the card's rounded box and the
   tab bar's scroller cannot clip it). The menu is `role="menu"` with `role="menuitem"` rows of 44px,
   it flips above the button when there is no room below, and Escape, Tab, a click outside or a
   scroll closes it and hands the focus back to the `⋮`. Same handlers either way: the phone names
   them one tap later.
3. Removing expands in place: `members.removeConfirm`, then `members.removeYes` (danger, disabled
   while working, `members.removing` while it runs) and `members.removeNo`.
4. **Leaving** panel: `members.leave`, with `members.leaveHint` — or `members.leaveAlone` when
   leaving would leave the group with nobody in charge (the creator, alone in it), which is the only
   case where no button is offered. Confirming shows `members.leaveConfirm`, `members.leaveSuccessor`
   when the viewer is the last admin (naming who inherits) and `members.leaveDrawReset` when a draw
   already exists. Frozen, and that one case, are the only two without the button.

### 2.7 Settings tab (`SettingsTab.tsx`)

1. `settings.title` and the **save** button (`common.save`, `common.saving` while it runs) on the
   right, admin only.
2. `settings.adminOnly` notice for everyone else, and the whole form in a `fieldset disabled` — a
   member sees the rules, cannot edit them.
3. Fields, in order: `settings.name` (80 chars) · **preset chips** `preset.secret_santa`,
   `preset.all_to_all`, `preset.custom` with `settings.mode` / `settings.modeHint` · toggles
   `settings.money` + hint and `settings.collaborations` + hint (two columns from 640px) ·
   `settings.rulesPreview` with the plain-language summary · the budget block (only with money
   tracking: `settings.budget` + `settings.budgetHint`, min/max in `numeric`, scope select,
   `settings.budgetMode` chips `flexible|strict` + hint) · `settings.giftLimits` (min/max gifts,
   `settings.maxCollaborators` + hint) · `settings.visibility` select + hint and
   `settings.wishlistMode` select + hint.
4. **Validation**: `validateSettings(...)` runs on every keystroke and lists its issues —
   `issue.too_few_members`, `issue.collaborators_exceed_members`,
   `issue.strict_list_needs_own_wishes`, `issue.name_required`, `issue.name_too_long`,
   `issue.photo_invalid` — in a warning list above the invite block; saving is not blocked by it,
   `normalizeSettings` is what is stored.
5. **Invite** block: `settings.invite`, `group.inviteHint`, the code at `text-2xl` with
   `tracking-[0.25em]`, and `ShareInvite`.
6. **Danger zone** (owner only, `border-danger/40`): `settings.dangerZone`,
   `settings.deleteGroupHint`, `settings.deleteGroup` → `settings.deleteGroupConfirm` →
   `settings.deleteGroup` (`settings.deleting` while it runs) / `settings.deleteNo`.

**Notas de producto/arquitectura:** esta pantalla es donde el usuario debe entender que el preset
solo es un punto de partida y que la dinámica la deciden los ejes (reparto, compra, unidades,
exclusiones). Debería mostrar los parámetros efectivos y un resumen vivo, incluido el caso "no
hay sorteo". La acción de sorteo tiene una sola superficie (configuración/draw); la tarjeta
"Tu sorteo" de Miembros es una vista/atajo, no una segunda lógica.

### 2.8 The wish in full (`WishDetailSheet.tsx` over `Sheet.tsx`)

The card's only destination, and the whole gift lifecycle in one place — reading and acting are the
same tap. `Sheet` is a bottom sheet on phones (`items-end`, `rounded-t-3xl`, max `92dvh`, scrolls)
and a centred dialog from 640px (`sm:max-w-lg`, `rounded-3xl`, level-2 shadow). It is
`role="dialog"` `aria-modal="true"`, the focus is trapped (`useFocusTrap`), Escape closes, and focus
returns to whatever opened it. Header: `wishDetail.title` in Bricolage and a ✕ with `common.close`.

Body order:

1. **Gift row** — 80px thumbnail (or the initials), the full title (`text-base`, not clamped),
   `wishes.forName`, the category as a pill, and `reserve.total` in `numeric` when money tracking is
   on **and the viewer is not the recipient**.
2. **Notes** — the whole `description`, `whitespace-pre-line` (`line-clamp-2` on the card is where
   they get cut).
3. **Store link** — `storeName` or the URL, dotted underline, `target="_blank"` +
   `rel="noopener noreferrer"`; the card cannot hold it, the sheet can.
4. **Edit** (`common.edit` in the footer, only when `canEditWish` agrees) — hands the item to
   `WishSheet`, closing the detail first.
5. **Mode** (`reserve.mode`, only when available and collaborations allowed): radio
   `reserve.solo` / `reserve.withOthers`, plus `reserve.keepOpen` when sharing.
6. **Amount** (`reserve.amountMine`, `numeric`, decimal keyboard): when the price is split,
   `reserve.splitEven` lists the proposed shares; `reserve.incomplete` warns how much is left
   uncovered, `reserve.splitOver` notes an over-split.
7. **Budget block** — only when the viewer is about to take a share, and **never for the recipient**
   (their buyer space is never read, so the box would be empty): `reserve.budgetTitle` with the
   scope, `reserve.budgetCommitted`, then `reserve.budgetLeft` or, when it does not fit,
   `reserve.budgetOver` (flexible, `text-warning`) / `reserve.budgetBlocked` (strict, `text-danger`,
   and the submit button is disabled), plus `reserve.belowMin` under the group's minimum.
8. **Who is in** (`reserve.buyersTitle`): each buyer's name, alias or `wishes.you`, their amount in
   `numeric`, and a `reserve.paid` / `reserve.pending` pill — tappable for the viewer and for
   admins, a plain label for everyone else.
9. **Hidden mode note** (`reserve.hiddenNotice`) when `visibilityMode === 'hidden'`.

Footer — one primary action for the state, never two, plus `common.edit` on the left when the
viewer may rewrite the item (the recipient of the list, or its author):

| State | Primary | Secondary |
|---|---|---|
| available | `reserve.confirm` | — |
| reserved, someone else, collaborations on | `wishes.join` | — |
| reserved, mine | `wishes.markBought` (cualquier miembro) | `wishes.leaveGift` (`wishes.leaveGiftSolo` si es el último) si `canLeaveGift(...)` |
| bought / unknown | — | — |

A `collision` from a concurrent reservation surfaces as `reserve.alreadyTaken`, everything else as
`error.generic`.

### 2.9 The two dialogs that open themselves

- **Rules dialog** (`GroupRules`): once per member and per rules version, unless the reveal card is
  on screen — two dialogs at once is how the important one gets dismissed unread.
- **Reveal overlay** (`RevealOverlay`): once per member per draw, remembered per
  `draw timestamp`.

## 3. State matrix

| Surface | Loading | Empty | Error | Offline | No permission | Frozen (removed) |
|---|---|---|---|---|---|---|
| Shell | — | — | — | `state.offline` bar | — | — |
| Group screen | `state.loading` as plain text (`GroupView.tsx:232`) — no skeleton | — | `state.loadFailed` alert, or `error.generic` when there is no group at all (`GroupView.tsx:239`) | listeners go quiet; the offline bar is the only signal | `RemovedNotice` | group keeps what the session had, tabs hidden, `RemovedNotice` |
| Wishes tab | the card about to be watched shows no badge/price/button | `wishes.emptyMine`, `wishes.emptyOthers` | toast, `error.generic` | reads keep working from the last snapshot | recipients' lists still render if already loaded | members tab frozen; no writes offered |
| Draw tab | `draw.notDrawn` until a draw exists | `draw.blockedPairs` with 0 | toast `error.generic`, `draw.impossible` for a deadlock | — | `draw.ownerOnly` for non-owners; chips disabled | no actions |
| Members tab | the list appears with the group snapshot | — | toast | — | `RemovedNotice` | rows render, every control gone (`frozen`) |
| Settings tab | — | — | toast | — | `settings.adminOnly` + disabled fieldset | — |
| Reserve sheet | `common.saving` on the button while a write runs | no buyers → block omitted | `reserve.alreadyTaken` / `error.generic` | the write fails with `error.generic` | not reachable | — |

Every state uses a string from the catalogue; there is no state whose only feedback is a colour
change.

## 4. Tokens this screen uses (no new colours)

All from `DESIGN.md` → `src/styles/theme.css`; nothing below introduces a value.

| Role | Token | Where |
|---|---|---|
| Page background | `--color-neutral` `#FBF7F1` | `body`, cards' inset blocks |
| Card / sheet background | `--color-surface` `#FFFFFF` | every card, the sheet |
| Primary action | `--color-primary` `#C93F22`, hover `#A83218` | one per screen: `wishes.add`, the sheet's primary, save |
| Soft tint | `--color-primary-soft` `#FBE9E4` | thumbnails, notices, warnings |
| Text | `--color-secondary` `#1B2A2F`; muted `#6B6560` | headings, bodies, hints |
| Structure | `--color-border` `#E4DCD1` | 1px borders, dashed empty states |
| Status | `--color-success`, `--color-warning`, `--color-danger`, `--color-tertiary` | badges, budget warnings, destructive actions, the reserved badge |
| Radii | `sm` 8 / `md` 12 / `lg` 20 / `pill` 999 | inputs `rounded-xl` (12), cards `rounded-2xl`, sheet `rounded-3xl` |
| Type | `display` 1.75 / `h1` 1.5 / `h2` 1.125 / `body-md` 1 / `body-sm` 0.875 / `label` 0.75 | group name `h1`, section titles `h2`, hints `body-sm` |
| Numbers | `numeric` (JetBrains Mono, tabular) | every amount, quota, invite code, buyer alias |
| Elevation | level 0 border, level 2 for the sheet (`0 12px 32px rgba(27,42,47,.12)`) | cards vs. sheet |
| Touch | `touch-target` = 44px minimum | every button, tab and chip |

Rules the screen obeys, from `DESIGN.md §Components`: a single `primary` fill per visible view; the
status badges are mutually exclusive; no colour is used to mean state without a label.

## 5. The copy, exactly (181 keys)

Extracted from `src/i18n/en.ts` and `src/i18n/es.ts`. Both are typed against `en`
(`TranslationKey = keyof typeof en`), so a key that exists in one and not the other does not
compile; placeholders are `{name}`-style and are interpolated by the provider.

| Key | English | Español |
|---|---|---|
| `group.removed.title` | You are no longer in this group | Ya no perteneces a este grupo |
| `group.removed.body` | What is on screen is what your session already had; nothing new will arrive. You can drop it from this device. | Lo que ves es lo que ya tenía tu sesión; no llegará nada nuevo. Puedes quitarlo de este dispositivo. |
| `group.removed.action` | Remove it from my list | Quitar de mi lista |
| `state.loadFailed` | We could not read your data from Firebase. Reload the page; if it persists, sign out and back in. | No hemos podido leer tus datos de Firebase. Recarga la página; si sigue igual, sal y vuelve a entrar. |
| `state.loading` | Loading… | Cargando… |
| `home.title` | Your groups | Tus grupos |
| `error.generic` | We could not complete that. Try again. | No hemos podido completarlo. Inténtalo otra vez. |
| `tab.settings` | Rules | Reglas |
| `settings.invite` | Invite code | Código de invitación |
| `members.removedToast` | {name} is no longer in the group. | {name} ya no está en el grupo. |
| `common.saved` | Saved | Guardado |
| `wishes.title` | Wishes | Deseos |
| `wishes.add` | Add a wish | Añadir un deseo |
| `wishes.mine` | My list | Mi lista |
| `wishes.emptyMine` | Your list is empty. Paste a product link and we fill the rest in. | Tu lista está vacía. Pega el enlace de un producto y rellenamos el resto. |
| `wishes.forName` | For {name} | Para {name} |
| `wishes.emptyOthers` | Nobody has added anything for {name} yet. | Todavía nadie ha añadido nada para {name}. |
| `draw.ownerOnly` | Only the group owner can run the draw. | Solo el creador del grupo puede hacer el sorteo. |
| `draw.rerunConfirm` | Run the draw again? | ¿Volver a sortear? |
| `draw.impossible` | With these exclusions there is no valid draw. Blocking: {names} | Con estas exclusiones no hay sorteo válido. Bloquean: {names} |
| `draw.done` | Draw saved. {count} people, {attempts} attempt(s). | Sorteo guardado. {count} personas, {attempts} intento(s). |
| `draw.title` | Secret Santa draw | Sorteo de amigo invisible |
| `draw.hint` | Everyone gives to one person and receives from one person, forming a single chain. | Cada persona regala a una y recibe de una, formando una única cadena. |
| `draw.mine` | Your assignment | Tu asignación |
| `draw.yours` | You give to {name} | Le regalas a {name} |
| `draw.notDrawn` | The draw has not been run yet. | Todavía no se ha hecho el sorteo. |
| `draw.drawnAt` | Drawn {when} | Sorteado {when} |
| `draw.rerunWarning` | Running it again reshuffles everybody, including anyone who has already seen their card. | Si lo repites, cambia para todos, incluida la gente que ya ha visto su tarjeta. |
| `settings.exclusionsTitle` | Exclusions | Exclusiones |
| `settings.exclusionsHint` | Tap a person and tick who they cannot be paired with (couples, siblings). Everyone needs at least two possible partners so the draw stays random. | Toca a una persona y marca con quién no puede regalarse (parejas, hermanos). Cada persona necesita al menos dos parejas posibles para que el sorteo siga siendo aleatorio. |
| `exclusions.count` | {count} blocked | {count} veto(s) |
| `exclusions.forMember` | Who {name} cannot be paired with | Con quién no se regala {name} |
| `exclusions.oneOption` | {name} has only one possible partner | {name} solo tiene una pareja posible |
| `exclusions.whyBlocked` | Not possible: {names} would be left without alternatives | No se puede: {names} se quedaría sin alternativas |
| `exclusions.blockedNote` | Greyed out: that exclusion would leave someone with only one possible partner. | En gris: esa exclusión dejaría a alguien con una sola pareja posible. |
| `exclusions.forced` | {list}. Remove an exclusion or the draw will stop being random. | {list}. Quita alguna exclusión o el sorteo dejará de ser aleatorio. |
| `draw.forced` | Cannot draw: {list}. Remove an exclusion. | No se puede sortear: {list}. Quita alguna exclusión. |
| `common.delete` | Delete | Borrar |
| `draw.blockedPairs` | Blocked pairs: {count} | Parejas vetadas: {count} |
| `common.saving` | Saving… | Guardando… |
| `draw.rerun` | Draw again | Sortear otra vez |
| `draw.run` | Run the draw | Hacer el sorteo |
| `draw.fullTable` | Full table (admins only) | Tabla completa (solo admins) |
| `members.title` | Members | Miembros |
| `members.actions` | Actions for {name} | Acciones para {name} |
| `members.rolesHint` | The owner can promote people to admin. Admins edit rules, members and the draw. | El creador puede nombrar admins. Los admins editan reglas, miembros y sorteo. |
| `members.you` | you | tú |
| `group.role.owner` | Owner | Creador |
| `group.role.admin` | Admin | Admin |
| `group.role.member` | Member | Miembro |
| `members.removeAdmin` | Remove admin | Quitar admin |
| `members.makeAdmin` | Make admin | Hacer admin |
| `members.remove` | Remove from the group | Quitar del grupo |
| `members.removeConfirm` | Remove {name} from {group}? They will stop seeing the group and its wish lists. | ¿Quitar a {name} de {group}? Dejará de ver el grupo y sus listas de deseos. |
| `members.removing` | Removing… | Quitando… |
| `members.removeYes` | Remove | Quitar |
| `members.removeNo` | Cancel | Cancelar |
| `members.leave` | Leave the group | Salir del grupo |
| `members.leaveAlone` | Nobody else is left: leaving would leave the group with nobody in charge. To end it, delete the group from the rules tab. | No queda nadie más: al salir, el grupo se quedaría sin nadie al mando. Para terminarlo, borra el grupo desde la pestaña de reglas. |
| `members.leaveDrawReset` | The draw is invalidated when somebody leaves: it will have to be redone. | El sorteo queda invalidado al salir alguien: habrá que repetirlo. |
| `members.leaveHint` | You stop seeing its wish lists. You can come back whenever with the invite code. | Dejarás de ver sus listas de deseos. Podrás volver cuando quieras con el código de invitación. |
| `members.leaveConfirm` | Leave {name}? You will stop seeing this group and its wish lists. | ¿Salir de {name}? Dejarás de ver este grupo y sus listas de deseos. |
| `members.leaveSuccessor` | {name} takes over as admin when you leave. | {name} pasa a ser admin al salirte. |
| `members.leaving` | Leaving… | Saliendo… |
| `members.leaveYes` | Leave the group | Salir del grupo |
| `members.leaveNo` | Stay | Quedarme |
| `settings.title` | Group rules | Reglas del grupo |
| `common.save` | Save | Guardar |
| `settings.adminOnly` | Only the owner and admins can change the rules. | Solo el creador y los admins pueden cambiar las reglas. |
| `settings.name` | Group name | Nombre del grupo |
| `settings.mode` | Preset | Preset |
| `settings.modeHint` | A preset is only a starting point: every rule below stays editable at any time, whatever the group was created with. | El preset es solo un punto de partida: todas las reglas de abajo se pueden cambiar en cualquier momento, con el grupo que sea. |
| `settings.money` | Money tracking | Control de dinero |
| `settings.moneyHint` | Enables prices, split shares and the paid check. | Activa precios, reparto de cuotas y el check de pagado. |
| `settings.collaborations` | Gift pooling | Regalos conjuntos |
| `settings.collaborationsHint` | Several people can share one gift: each one books their share, so their quota only goes down by that share. | Varios pueden compartir un regalo: cada uno apunta su parte y su cuota solo baja por esa parte. |
| `settings.rulesPreview` | What the group will see | Así lo verá el grupo |
| `settings.budget` | Budget per {scope} | Presupuesto por {scope} |
| `settings.budgetHint` | The range is per {scope}. In a shared gift each person spends their share, not the whole total. | El rango es por {scope}. En un regalo compartido cada persona gasta su parte, no el total. |
| `settings.min` | Min | Mín |
| `settings.max` | Max | Máx |
| `settings.scope.gift` | gift | regalo |
| `settings.scope.person` | person | persona |
| `settings.budgetMode` | Price flexibility | Flexibilidad de precios |
| `settings.budgetModeHint` | Flexible: the range is a guide. Going over warns, leaves a negative balance and never blocks. Strict: a reservation above the maximum is refused. | Flexible: el rango es una guía. Pasarse avisa, deja el saldo en negativo y nunca bloquea. Estricto: no se puede reservar por encima del máximo. |
| `settings.giftLimits` | Gifts per person | Regalos por persona |
| `settings.giftLimitsHint` | How many gifts one person may take on. Empty means no limit. | Cuántos regalos puede coger una persona. Vacío significa sin límite. |
| `settings.maxCollaborators` | Buyers per gift | Compradores por regalo |
| `settings.maxCollaboratorsHint` | Empty means no limit. It only applies while gift pooling is on. | Vacío significa sin límite. Solo se aplica si los regalos conjuntos están activos. |
| `settings.visibility` | Buyer visibility | Visibilidad de compradores |
| `settings.visibilityHint` | Whether a name or only “Buyer #1” is shown. The recipient never sees either. | Decide si se ve el nombre o solo «Comprador #1». El destinatario no ve ninguna de las dos cosas. |
| `settings.visibility.visual` | Everyone sees who bought what | Todos ven quién compra qué |
| `settings.visibility.hidden` | Buyers stay anonymous (Buyer #1, #2…) | Compradores anónimos (Comprador #1, #2…) |
| `settings.wishlistMode` | Wish lists | Listas de deseos |
| `settings.wishlistHint` | Closed list: only the owner adds wishes. List plus surprises: others can propose one. Free ideas: no list needed. | Lista cerrada: solo el dueño añade deseos. Lista + sorpresas: los demás pueden proponer. Ideas libres: no hace falta lista. |
| `settings.wishlist.strict_list` | Closed list only | Solo lista cerrada |
| `settings.wishlist.flexible` | List plus surprises | Lista + sorpresas |
| `settings.wishlist.free_ideas` | Free ideas, no list needed | Ideas libres, sin lista |
| `group.inviteHint` | Share this code. Anyone with it can join this group. | Comparte este código. Quien lo tenga puede entrar en el grupo. |
| `settings.dangerZone` | Danger zone | Zona peligrosa |
| `settings.deleteGroupHint` | Removes the group, its members, its lists and its draw. There is no undo. | Borra el grupo, sus miembros, sus listas y su sorteo. No se puede deshacer. |
| `settings.deleteGroupConfirm` | Delete this group and everything in it? | ¿Eliminar este grupo y todo lo que hay dentro? |
| `settings.deleting` | Deleting… | Eliminando… |
| `settings.deleteGroup` | Delete group | Eliminar grupo |
| `settings.deleteNo` | Keep it | Dejarlo |
| `reserve.alreadyTaken` | Someone got there first. Refresh to see who has it. | Alguien se ha adelantado. Actualiza para ver quién lo tiene. |
| `reserve.confirm` | Reserve | Reservar |
| `wishes.join` | Join this gift | Apuntarme a este regalo |
| `wishes.markBought` | Mark as bought | Marcar comprado |
| `wishes.leaveGift` | Leave this gift | Quitar mi participación |
| `wishes.leaveGiftSolo` | Free the gift again | Dejar libre el regalo |
| `reserve.total` | Total | Total |
| `reserve.mode` | How do you want to do it | Cómo quieres hacerlo |
| `reserve.solo` | On my own | Yo solo |
| `reserve.withOthers` | With others | Con más gente |
| `reserve.keepOpen` | Leave a slot open for someone else | Dejar una plaza libre para otra persona |
| `reserve.amountMine` | My share | Mi parte |
| `reserve.splitEven` | Split evenly | Repartir a partes iguales |
| `reserve.incomplete` | Pending: {amount} | Falta por repartir: {amount} |
| `reserve.splitOver` | Over by {amount} | Sobran {amount} |
| `reserve.budgetTitle` | Budget per {scope} | Presupuesto por {scope} |
| `reserve.budgetCommitted` | Already committed: {amount} | Ya comprometido: {amount} |
| `reserve.budgetLeft` | {amount} left | Te quedan {amount} |
| `reserve.belowMin` | Below the group minimum of {amount}. It is only a note. | Por debajo del mínimo del grupo ({amount}). Solo es un aviso. |
| `reserve.buyersTitle` | Who is in | Quién está dentro |
| `reserve.paid` | Paid | Pagado |
| `reserve.pending` | Pending | Pendiente |
| `reserve.hiddenNotice` | Hidden mode: co-buyers appear as Buyer #1, Buyer #2… | Modo oculto: los compradores aparecen como Comprador #1, #2… |
| `wishes.noTitle` | Untitled | Sin título |
| `wishes.noPrice` | No price | Sin precio |
| `wishes.you` | you | tú |
| `wishes.buyers` | {count} buyer(s) | {count} comprador(es) |
| `wishes.reserve` | I will get this | Lo compro yo |
| `common.edit` | Edit | Editar |
| `common.close` | Close | Cerrar |
| `rules.open` | See the rules | Ver las reglas |
| `rules.title` | Group rules | Reglas del grupo |
| `rules.gotIt` | Got it | Entendido |
| `rules.subtitle` | How gifts work in {name}, in plain language. | Cómo funcionan los regalos en {name}, en lenguaje claro. |
| `wishForm.metadataFailed` | That store would not answer. Fill it in by hand, it takes ten seconds. | Esa tienda no ha respondido. Rellénalo a mano, son diez segundos. |
| `wishForm.titleRequired` | Give it a name. | Ponle un nombre. |
| `wishForm.title` | New wish | Nuevo deseo |
| `wishForm.save` | Add to the list | Añadir a la lista |
| `common.cancel` | Cancel | Cancelar |
| `wishForm.recipient` | Whose list | Para quién |
| `wishForm.forMyself` | My own list | Mi propia lista |
| `wishForm.url` | Product link | Enlace del producto |
| `common.optional` | Optional | Opcional |
| `wishForm.fetching` | Reading… | Leyendo… |
| `wishForm.fetch` | Read link | Leer enlace |
| `wishForm.urlHint` | Paste a store link and we try to read the name, image and price. | Pega el enlace de la tienda e intentamos leer nombre, imagen y precio. |
| `wishForm.itemTitle` | What is it | Qué es |
| `wishForm.image` | Photo | Foto |
| `wishForm.imageHint` | Pick one from the gallery or take it with the camera. It replaces the store's image; without one, the link's image is used. | Elige una de la galería o hazla con la cámara. Sustituye a la imagen de la tienda; si no pones ninguna, se usa la del enlace. |
| `wishForm.imageGallery` | Gallery | Galería |
| `wishForm.imageCamera` | Camera | Cámara |
| `wishForm.imageRemove` | Remove | Quitar |
| `wishForm.imagePreparing` | Preparing… | Preparando… |
| `wishForm.imageFailed` | That image could not be prepared. Try another one, or take a new photo. | No hemos podido preparar esa imagen. Prueba con otra, o haz una foto nueva. |
| `wishForm.imageTooLarge` | That photo is too big to store. Try a smaller one. | Esa foto es demasiado grande para guardarla. Prueba con una más pequeña. |
| `wishForm.category` | Category | Categoría |
| `wishForm.price` | Price (€) | Precio (€) |
| `wishForm.description` | Notes | Notas |
| `wishForm.searchTitle` | Search this in a store | Buscar esto en una tienda |
| `wishForm.searchHint` | Type a name to get one-click searches. | Escribe un nombre para tener búsquedas de un clic. |
| `wishes.editLabel` | Edit “{title}” | Editar «{title}» |
| `wishes.openLabel` | View “{title}” | Ver «{title}» |
| `wishDetail.title` | This wish | Este deseo |
| `wishForm.editTitle` | Edit wish | Editar deseo |
| `wishForm.saveEdit` | Save changes | Guardar cambios |
| `wishForm.delete` | Delete this wish | Borrar este deseo |
| `wishForm.deleteConfirm` | This removes “{title}” from the list. It cannot be undone. | Se quita «{title}» de la lista. No se puede deshacer. |
| `wishForm.deleteConfirmActive` | Somebody is already on “{title}”: their reservation goes with it. It cannot be undone. | Alguien ya está en «{title}»: su reserva se va con el deseo. No se puede deshacer. |
| `wishForm.deleteUndo` | The list item and its buyer space go together. | Se borran el deseo y su parte privada a la vez. |
| `wishForm.deleteYes` | Yes, delete it | Sí, borrarlo |
| `wishForm.deleteNo` | Keep it | Dejarlo |
| `wishForm.priceEditable` | You can change it whenever; empty means “no price”. | Se puede cambiar cuando quieras; vacío significa «sin precio». |
| `wishForm.priceUnknown` | Your list does not show the price. Type one only if you want to change it. | Tu lista no muestra el precio. Escribe uno solo si quieres cambiarlo. |
| `wishForm.edited` | Wish updated. | Deseo actualizado. |
| `wishForm.deleted` | Wish deleted. | Deseo borrado. |
| `reveal.title` | Dealing the cards… | Repartiendo las tarjetas… |
| `reveal.onlyYou` | This card is yours alone. | Esta tarjeta es solo tuya. |
| `reveal.yours` | You give to {name} | Le regalas a {name} |
| `reveal.theirList` | What they asked for | Lo que ha pedido |
| `reveal.noList` | They have not added anything yet. | Todavía no ha añadido nada. |
| `reveal.seeList` | Open their list | Abrir su lista |
| `reveal.done` | Got it | Entendido |
| `app.name` | GiftsCraft | GiftsCraft |
| `state.offline` | You are offline. Changes will not sync until the connection is back. | Estás sin conexión. Los cambios no se sincronizarán hasta que vuelvas. |

**Keys built at runtime** escape that type check and are covered by tests instead:
`rules.budget.${mode}.{title,hint}`, `rules.visibility.${mode}` (and `rules.wishlist.${mode}`) in
`src/lib/rulesSummary.ts` — `src/lib/rulesSummary.test.ts` renders them through the real catalogue;
`issue.${code}` in `SettingsTab.tsx:291`; the PWA banner keys in `src/lib/pwa.test.ts`.

## 6. Not specced here

Deliberately out of this file, so nobody reads silence as a decision:

| Thing | Where it lives |
|---|---|
| What a group *is*, the rules model, presets and their validation | `PRODUCT-SPEC.md`, `RULES-ENGINE.md`, `MODES-AND-VISIBILITY.md` |
| Chat bubbles and the chat tab | designed in `DESIGN.md §Components`, **not implemented**: `visibleTabs` has no chat destination |
| Bottom navigation with three destinations | `DESIGN.md §Layout`; the built screen uses the tab bar inside the group instead — a real divergence worth a decision |
| The deal animation timings | `src/styles/app.css` (`gifts-reel`, `gifts-pop`) |
| The wish form, creating and editing | `WishSheet.tsx` — create, edit and delete; its own spec, next |
| The account panel | `ProfilePanel.tsx` (T30) |

Open questions this spec cannot settle from the code, each needing an owner's answer:

1. **Bottom bar vs. tab bar.** `DESIGN.md` describes a fixed bottom bar with Grupo / Listas / Chat;
   the build has a horizontal tab bar inside the group and no chat. Which one is the product?
2. **Loading has no shape.** The group screen renders the word "Loading" where a skeleton would go;
   with a slow Firestore the header, tabs and avatar never appear until the snapshot lands.
   Recommendation: keep the chrome, skeleton only the tab body.
3. **The toast lasts 6 seconds regardless of length.** A long `members.removeConfirm`-style message
   is still fine, but the error toast for a failed save can be the only feedback and vanishes.
