import type { BudgetScope, GroupSettings } from './settings';
import { isBudgetFlexible } from './settings';

/**
 * Wish domain: the state machine, the permission rules, and — most importantly — the
 * redaction that keeps a recipient blind to their own gifts.
 *
 * A wish is two documents: the public face (recipient-readable) and `private/state`
 * (buyers only, denied to the recipient by Firestore rules). The client therefore has to
 * cope with `state === null`, which is exactly what the recipient sees.
 */

export type WishStatus = 'available' | 'reserved' | 'bought';
export type WishAction = 'reserve' | 'join' | 'confirm' | 'release' | 'reopen';
/** What the group document says the viewer is, resolved once in the view. */
export type ViewerRole = 'owner' | 'admin' | 'member';

/**
 * Why a wish lives where it does, and the one field that says it out loud.
 *
 * A wish/surprise is "for somebody, seen by the group (minus the recipient)". An **idea** is a
 * proposal only some people may see: its author, plus whoever the author named. The difference
 * cannot be a field that the rules read to *decide* a read — Firestore authorises a document, and a
 * collection query dies whole if one candidate is denied — so the class picks the path and the
 * viewers are a list inside it (see `wishDocPath` and `docs/MEMBER-PAGE-AND-PREFERENCES.md §D`).
 */
export type WishType = 'wish' | 'idea';
/** What the form offers when the item is for somebody else. `group` is today's surprise. */
export type IdeaVisibility = 'group' | 'secret' | 'selected';

/**
 * The ceiling the rules enforce on `viewerUids`. Every viewer costs bytes in every snapshot of the
 * idea, and an idea is a proposal, not a mailing list.
 */
export const MAX_IDEA_VIEWERS = 100;

export type Buyer = {
  uid: string;
  /** Placeholder shown in `hidden` visibility. Never the display name. */
  alias: string;
  amountCents: number | null;
  paid: boolean;
};

export type WishPublic = {
  id: string;
  recipientUid: string;
  createdByUid: string;
  /** 'buyers' means a surprise: the recipient may not read even this document. */
  audience: 'group' | 'buyers';
  /**
   * `'idea'` when the item is a proposal only some members may read (`viewerUids`) and it lives on
   * its own path. Absent on surprises and on every document written before ideas existed: an absent
   * `type` is a wish or a surprise, which is what its path already says.
   */
  type?: WishType;
  /**
   * Who may read an idea: always its author, plus whoever the author named. Only `type: 'idea'`
   * documents carry it. The rules can answer a *query* filtered by this list
   * (`where('viewerUids','array-contains', uid())`), which is the only shape Firestore can prove —
   * that is why the viewers are a list here and the recipient is still a path.
   */
  viewerUids?: string[];
  title: string;
  description: string | null;
  category: string | null;
  url: string | null;
  imageUrl: string | null;
  storeName: string | null;
  /**
   * How much this person wants it, 1..5, or null when nobody ranked it. It is the recipient's own
   * declaration, so everybody who can read the wish reads it — the buyer's space is a different
   * document and this is not part of it.
   */
  priority: number | null;
  /**
   * Written by the server on create. Typed structurally so this module stays free of the Firebase
   * SDK: the member page only needs it to sort by "newest".
   */
  createdAt?: { toMillis: () => number } | null;
};

/** The top of the priority scale. Anything outside 1..5 is not a rank, so it becomes null. */
export const PRIORITY_MAX = 5;

/**
 * What `imageUrl` holds when the picture is a file the person picked on their phone instead of a
 * link's `og:image`.
 *
 * The photo itself does not live in the wish document — a few hundred kilobytes of base64 would
 * ride every snapshot of the list — but in `media/photo` under it (`src/data/wishImages.ts`), and
 * this marker is the pointer to it: one field, one meaning ("where the picture comes from"), and
 * the rules already allow it because it is just a string. The client turns it into the real image
 * once it has fetched the media document; `WishCard` and `WishSheet` never see the marker as a URL.
 */
export const WISH_IMAGE_REF = 'media';

/**
 * The URL to paint for a wish: the stored photo when there is one, the link's image otherwise.
 * `custom` is the data URL the list fetched for that wish, or `null` while it has not arrived.
 */
export function wishImageSrc(
  wish: Pick<WishPublic, 'imageUrl'>,
  custom: string | null | undefined,
): string | null {
  if (wish.imageUrl === WISH_IMAGE_REF) return custom ?? null;
  return wish.imageUrl ?? custom ?? null;
}


export function normalizePriority(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= PRIORITY_MAX ? rounded : null;
}

export type WishPrivate = {
  recipientUid: string;
  status: WishStatus;
  isSurprise: boolean;
  priceCents: number | null;
  reservedByUid: string | null;
  buyers: Buyer[];
  /**
   * The buyers' uids as a plain list, kept in step with `buyers` on every write. Rules v2
   * cannot map over a list of maps, and the state machine needs to say "one of the buyers".
   * Optional only because a document written before it existed will not have one.
   */
  buyerUids?: string[];
  openForMoreCollaborators: boolean;
  maxCollaborators: number | null;
};

export type Wish = WishPublic & { state: WishPrivate | null };

export type Decision = { ok: true } | { ok: false; code: string };

const ALLOW: Decision = { ok: true };
function deny(code: string): Decision {
  return { ok: false, code };
}

export function isRecipientBlind(wish: Wish, viewerUid: string): boolean {
  return wish.recipientUid === viewerUid;
}

/** What the recipient is allowed to see of a wish: the list item, and nothing else. */
export function redactFor(wish: Wish, viewerUid: string): Wish {
  if (!isRecipientBlind(wish, viewerUid)) return wish;
  return { ...wish, audience: 'group', state: null };
}

export function effectiveStatus(wish: Wish): WishStatus | 'unknown' {
  return wish.state?.status ?? 'unknown';
}

export function activeGiftsFor(buyerUid: string, wishes: Wish[]): number {
  return wishes.filter(
    (wish) => wish.state && wish.state.status !== 'available' && wish.state.buyers.some((b) => b.uid === buyerUid),
  ).length;
}

export function committedCentsFor(buyerUid: string, wishes: Wish[]): number {
  return wishes.reduce((total, wish) => {
    if (!wish.state) return total;
    const mine = wish.state.buyers.filter((b) => b.uid === buyerUid);
    return total + mine.reduce((sum, b) => sum + (b.amountCents ?? 0), 0);
  }, 0);
}

/**
 * How a purchase lands on the viewer's budget. The share — not the gift total — is what eats
 * the quota, which is what lets several people pool a bigger present and still have money
 * for another one. `remainingCents` goes negative on purpose when prices are flexible.
 */
export type BudgetProjection = {
  limitCents: number | null;
  scope: BudgetScope;
  committedCents: number;
  projectedCents: number | null;
  remainingCents: number | null;
  exceeds: boolean;
  belowMinimum: boolean;
  strict: boolean;
  /**
   * The group's optional brake on the giver's total spend, and where this purchase would leave
   * that total. The brake is a hard ceiling even in `flexible` mode: it is a "tope" the group
   * switched on, and the anchor's guide amount is the thing `flexible` leaves unenforced.
   */
  capCents: number | null;
  totalCents: number;
  exceedsCap: boolean;
};

export function projectBudget(input: {
  settings: GroupSettings;
  viewerUid: string;
  wishes: Wish[];
  shareCents: number | null;
  priceCents: number | null;
}): BudgetProjection | null {
  const { settings, viewerUid, wishes, shareCents, priceCents } = input;
  if (!settings.enableMoneyTracking) return null;
  const limit = settings.maxBudgetCents;
  const cap = settings.maxSpendPerGiverCents;
  // Nothing to project: neither an anchor amount nor a brake.
  if (limit === null && cap === null) return null;

  const committed = committedCentsFor(viewerUid, wishes);
  const contribution =
    settings.budgetScope === 'person'
      ? (shareCents ?? priceCents ?? 0)
      : (priceCents ?? shareCents ?? 0);
  const projected = limit === null ? null : (settings.budgetScope === 'person' ? committed : 0) + contribution;
  const remaining = limit === null || projected === null ? null : limit - projected;
  const total = committed + contribution;

  return {
    limitCents: limit,
    scope: settings.budgetScope,
    committedCents: committed,
    projectedCents: projected,
    remainingCents: remaining,
    exceeds: remaining !== null && remaining < 0,
    belowMinimum:
      settings.budgetScope !== 'person' &&
      settings.minBudgetCents !== null &&
      priceCents !== null &&
      priceCents < settings.minBudgetCents,
    strict: !isBudgetFlexible(settings),
    capCents: cap,
    totalCents: total,
    exceedsCap: cap !== null && total > cap,
  };
}

/**
 * Whether the per-card laziness of `private/state` is safe.
 *
 * The gift cap (`activeGiftsFor`) and the budget (`committedCentsFor`) are counted over
 * *every* gift of the group, so a card that has not scrolled in yet would silently shrink
 * the total and let a reservation through. With a limit in force the feed keeps every
 * document subscribed, exactly as it did before the laziness; without one the board pays
 * only for what is on screen.
 */
export function needsEveryWishState(settings: GroupSettings | null): boolean {
  if (!settings) return false;
  return (
    settings.maxGifts !== null ||
    (settings.enableMoneyTracking &&
      (settings.maxBudgetCents !== null || settings.maxSpendPerGiverCents !== null))
  );
}

export function canReserve(input: {
  settings: GroupSettings;
  wish: Wish;
  viewerUid: string;
  wishes: Wish[];
}): Decision {
  const { settings, wish, viewerUid, wishes } = input;
  if (isRecipientBlind(wish, viewerUid)) return deny('own_gift');
  if (wish.audience === 'buyers' && wish.createdByUid === viewerUid) return deny('own_surprise');
  if (effectiveStatus(wish) !== 'available') return deny('not_available');
  if (settings.maxGifts !== null && activeGiftsFor(viewerUid, wishes) >= settings.maxGifts) {
    return deny('gift_limit_reached');
  }
  if (
    settings.enableMoneyTracking &&
    (settings.maxBudgetCents !== null || settings.maxSpendPerGiverCents !== null)
  ) {
    const price = wish.state?.priceCents ?? 0;
    const projection = projectBudget({
      settings,
      viewerUid,
      wishes,
      shareCents: price,
      priceCents: price,
    });
    // A flexible range only warns: the balance is allowed to go negative on purpose.
    if (projection?.exceeds && projection.strict) {
      return deny('budget_exceeded');
    }
    // The brake is a ceiling whatever the anchor's flexibility: it is the rule the group
    // switched on explicitly, not a guide.
    if (projection?.exceedsCap) {
      return deny('budget_exceeded');
    }
  }
  return ALLOW;
}

export function canJoin(input: {
  settings: GroupSettings;
  wish: Wish;
  viewerUid: string;
  wishes: Wish[];
}): Decision {
  const { settings, wish, viewerUid, wishes } = input;
  const state = wish.state;
  if (!state) return deny('not_a_buyer_view');
  if (isRecipientBlind(wish, viewerUid)) return deny('own_gift');
  if (!settings.allowCollaborations) return deny('collaborations_disabled');
  if (state.status !== 'reserved') return deny('not_reserved');
  if (!state.openForMoreCollaborators) return deny('closed');
  if (state.buyers.some((b) => b.uid === viewerUid)) return deny('already_in');
  const max = state.maxCollaborators ?? settings.maxCollaboratorsPerGift;
  if (max !== null && state.buyers.length >= max) return deny('full');
  if (settings.maxGifts !== null && activeGiftsFor(viewerUid, wishes) >= settings.maxGifts) {
    return deny('gift_limit_reached');
  }
  return ALLOW;
}

export function canConfirmBought(wish: Wish, viewerUid: string): Decision {
  const state = wish.state;
  if (!state) return deny('not_a_buyer_view');
  if (state.status !== 'reserved') return deny('not_reserved');
  if (!state.buyers.some((b) => b.uid === viewerUid)) return deny('not_a_buyer');
  return ALLOW;
}

export function canRelease(wish: Wish, viewerUid: string, role: ViewerRole): Decision {
  const state = wish.state;
  if (!state) return deny('not_a_buyer_view');
  if (state.status !== 'reserved') return deny('not_reserved');
  // The rule says the same thing (`reservedByUid == uid() || isAdmin`): a co-buyer who joined
  // somebody else's reservation may change their own share, not empty the whole thing.
  if (state.reservedByUid === viewerUid || role !== 'member') return ALLOW;
  return deny('not_a_buyer');
}

/**
 * Who may rewrite the public face of a wish — title, notes, category, link, image, store.
 *
 * Mirrors `firestore.rules` (`groups/{gid}/wishes/{wishId}` → `allow update`): the recipient of
 * the list and whoever created the item. **Not an admin** — the owner's decision of 2026-12-13
 * (T49): the list is the person's and a surprise is its author's, so an admin moderates by
 * deleting the item, never by rewriting somebody else's list.
 *
 * Note what this does *not* look at: `wish.state`, and not the viewer's role either — that is
 * why the function does not take one. The recipient is blind to their own buyer space, so their
 * cards arrive with `state === null` and must still be editable: the blindness hides the
 * purchase, not the list item they wrote.
 */
export function canEditWish(wish: Wish, viewerUid: string): Decision {
  if (wish.recipientUid === viewerUid) return ALLOW;
  if (wish.createdByUid === viewerUid) return ALLOW;
  return deny('not_authors');
}

/**
 * Who may remove it: the same pair the rules let delete the public face — the recipient of the
 * list, or an admin.
 *
 * The creator of a surprise is deliberately absent. The item lives in somebody else's list, the
 * group may already have seen it, and taking it away is the list owner's call; editing is still
 * theirs, and an admin can always delete. The price is absent from both helpers on purpose:
 * `priceCents` is what every buyer's split is calculated from, and B4 left it fixed at creation
 * (`docs/DATA-MODEL.md §4.2`), so the edit sheet never writes it.
 */
export function canDeleteWish(wish: Wish, viewerUid: string, role: ViewerRole): Decision {
  if (wish.recipientUid === viewerUid) return ALLOW;
  // The author takes their own surprise back. Without this nobody but an admin could undo a
  // surprise added by mistake: the list's owner cannot even see it (T12).
  if (wish.createdByUid === viewerUid) return ALLOW;
  if (role !== 'member') return ALLOW;
  return deny('not_authors');
}

/**
 * A wish written by somebody else — a surprise — and the reason it cannot live in `wishes` with the
 * rest.
 *
 * Firestore authorises per document but answers *queries* as a whole: one candidate document the
 * caller may not read turns the entire list into `permission-denied`. So "everybody but the
 * recipient reads this" cannot be a field in a collection the recipient lists — it has to be a
 * different path, and the move is what keeps the promise `PRODUCT-SPEC §5.1` makes.
 */
export function isSurpriseWish(wish: Pick<Wish, 'recipientUid' | 'createdByUid'>): boolean {
  return wish.recipientUid !== wish.createdByUid;
}

/**
 * Where a wish document lives: `groups/{gid}/wishes/{id}` for a line in your own list,
 * `groups/{gid}/recipientWishes/{rid}/surprises/{id}` for a surprise, and
 * `groups/{gid}/recipientWishes/{rid}/ideas/{id}` for an idea only some people may read.
 * The buyer space is `space/private/state` in all three.
 *
 * Pure on purpose: the rules carry the same three paths by hand, so this function and those
 * `match` blocks have to agree, and a unit test is the cheapest way to keep them honest.
 */
export function wishDocPath(
  groupId: string,
  wish: { id: string; recipientUid: string; createdByUid: string; type?: WishType },
): string {
  if (wish.type === 'idea') {
    return `groups/${groupId}/recipientWishes/${wish.recipientUid}/ideas/${wish.id}`;
  }
  return isSurpriseWish(wish)
    ? `groups/${groupId}/recipientWishes/${wish.recipientUid}/surprises/${wish.id}`
    : `groups/${groupId}/wishes/${wish.id}`;
}

/** Whether this item is an idea — a proposal with a named audience — rather than a wish or surprise. */
export function isIdeaWish(wish: Pick<WishPublic, 'type'>): boolean {
  return wish.type === 'idea';
}

/**
 * The viewer list of an idea, normalised.
 *
 * Rules for a list a person hands to the server: the author is always in it (an idea nobody can
 * read is a document nobody can delete), the recipient never is (the path already says so, and the
 * rule checks it again), every uid is a member of this group, no duplicates, and the ceiling is
 * `MAX_IDEA_VIEWERS`. Anything the caller sends beyond that is dropped rather than rejected: the
 * form can only offer members, so a bad uid is a stale screen, not an attack.
 */
export function normalizeViewerUids(
  input: readonly string[] | null | undefined,
  authorUid: string,
  recipientUid: string,
  memberUids: readonly string[],
): string[] {
  const members = new Set(memberUids);
  const out = [authorUid];
  const seen = new Set(out);
  for (const uid of input ?? []) {
    if (uid === recipientUid || seen.has(uid) || !members.has(uid)) continue;
    seen.add(uid);
    out.push(uid);
    if (out.length >= MAX_IDEA_VIEWERS) break;
  }
  return out;
}

/** Which of the three form choices an idea represents: nobody else, or a named few. */
export function ideaVisibilityOf(wish: Pick<WishPublic, 'type' | 'viewerUids'>): IdeaVisibility | null {
  if (wish.type !== 'idea') return null;
  return (wish.viewerUids ?? []).length > 1 ? 'selected' : 'secret';
}

/** Whether this viewer may read the idea at all. Mirrors the `ideas` rule, recipient included. */
export function canReadIdea(wish: Wish, viewerUid: string): Decision {
  if (wish.recipientUid === viewerUid) return deny('recipient');
  // The author reads their own document even if a list from an older build forgot them: the rule
  // requires the author in `viewerUids`, so this is belt and braces, not a permission of its own.
  if (wish.createdByUid === viewerUid) return ALLOW;
  return (wish.viewerUids ?? []).includes(viewerUid) ? ALLOW : deny('not_a_viewer');
}

/**
 * Changing the class of visibility is the author's call, and only while nobody is on the item yet.
 *
 * The target path's create rule is what really enforces it — a surprise or an idea is born with an
 * empty buyer space — but the form asks first: offering a move that the server will reject is how
 * people learn to distrust a button.
 */
export function canMoveVisibility(wish: Wish, viewerUid: string): boolean {
  if (wish.createdByUid !== viewerUid) return false;
  return wish.state === null || wish.state.status === 'available';
}

/**
 * Who may rewrite an idea: its author, nobody else — and that includes `viewerUids`.
 *
 * An admin is absent on purpose, like everywhere else over wishes (T49): the viewer list is the
 * author's promise to the people they told, and rewriting it is rewriting who knows.
 */
export function canEditIdea(wish: Wish, viewerUid: string): Decision {
  return wish.createdByUid === viewerUid ? ALLOW : deny('not_author');
}

/** Buyers are never shown to the recipient, and masked entirely in `hidden` mode. */
export function visibleBuyers(input: {
  settings: GroupSettings;
  wish: Wish;
  viewerUid: string;
}): { uid: string; label: string; isMe: boolean; amountCents: number | null; paid: boolean }[] {
  const { settings, wish, viewerUid } = input;
  const state = wish.state;
  if (!state || isRecipientBlind(wish, viewerUid)) return [];
  return state.buyers.map((buyer) => ({
    uid: buyer.uid,
    // In `hidden` mode even a co-buyer sees only the alias, except themself.
    label: settings.visibilityMode === 'visual' || buyer.uid === viewerUid ? buyer.uid : buyer.alias,
    isMe: buyer.uid === viewerUid,
    amountCents: buyer.amountCents,
    paid: buyer.paid,
  }));
}

export function nextAlias(buyers: Buyer[]): string {
  return `#${buyers.length + 1}`;
}
