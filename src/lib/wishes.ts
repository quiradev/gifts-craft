import type { GroupSettings } from './settings';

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
  title: string;
  description: string | null;
  category: string | null;
  url: string | null;
  imageUrl: string | null;
  storeName: string | null;
};

export type WishPrivate = {
  recipientUid: string;
  status: WishStatus;
  isSurprise: boolean;
  priceCents: number | null;
  reservedByUid: string | null;
  buyers: Buyer[];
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
  if (settings.enableMoneyTracking && settings.maxBudgetCents !== null && settings.budgetScope === 'person') {
    const price = wish.state?.priceCents ?? 0;
    if (committedCentsFor(viewerUid, wishes) + price > settings.maxBudgetCents) {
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

export function canRelease(wish: Wish, viewerUid: string, role: 'owner' | 'admin' | 'member'): Decision {
  const state = wish.state;
  if (!state) return deny('not_a_buyer_view');
  if (state.status !== 'reserved') return deny('not_reserved');
  const isBuyer = state.buyers.some((b) => b.uid === viewerUid);
  if (isBuyer || role === 'owner' || role === 'admin') return ALLOW;
  return deny('not_a_buyer');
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
