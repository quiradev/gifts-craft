import { calculateFinancialBalances } from './finance';
import type { FinancialGift, FinancialRelation, FinancialSubgroup } from './finance';
import { estimateBudget, normalizeSettings } from './settings';
import type { GroupSettings } from './settings';
import { priceAudience } from './audience';
import type { Wish } from './wishes';

export type ExpenseGift = FinancialGift & { title: string };

export type ExpenseSummary = ReturnType<typeof calculateFinancialBalances> & {
  gifts: ExpenseGift[];
};

/**
 * Build the Expenses view from only the wish states this viewer is allowed to read.
 * A recipient's redacted state stays absent; it is never reconstructed from a ledger row.
 */
export function summarizeExpenses(input: {
  groupId: string;
  settings: Partial<GroupSettings>;
  participants: Array<string | { uid: string; active?: boolean }>;
  wishes: Wish[];
  relations?: FinancialRelation[];
  subgroups?: FinancialSubgroup[];
  contributorUids?: string[];
}): ExpenseSummary {
  const gifts: ExpenseGift[] = input.wishes.flatMap((wish) => {
    const state = wish.state;
    if (!state) return [];
    return [{
      id: wish.id,
      title: wish.title,
      status: state.status,
      priceCents: state.priceCents,
      recipientUid: wish.recipientUid,
      reservedByUid: state.reservedByUid,
      buyers: state.buyers.map((buyer) => ({ uid: buyer.uid, amountCents: buyer.amountCents })),
    }];
  });
  const financial = calculateFinancialBalances({
    groupId: input.groupId,
    settings: input.settings,
    participants: input.participants,
    relations: input.relations,
    subgroups: input.subgroups,
    gifts,
    contributorUids: input.contributorUids,
  });
  return { ...financial, gifts };
}

/**
 * What one person has put into the group, in the terms the tab is asked for: what I have spent,
 * what I have committed, what is left of my budget, and — only when the mode shares prices — what
 * everybody else has put in.
 *
 * Two deliberate exclusions:
 *
 * - **What is being spent on me.** The recipient of a wish must not read its state (`private/state`
 *   in the rules, and `summarizeExpenses` drops it), so their own list never appears here. When an
 *   admin can read it, it is skipped anyway: "cuánto llevan gastado en mí" is not a number this tab
 *   is answering, and showing it next to "lo que he gastado" reads as one balance.
 * - **Other people's money in a one-to-one draw.** There `priceAudience` is `giver`: the price is
 *   the buyer's business, so the list of what the rest spent would be a list of dashes.
 *
 * Unknown is not zero: a share that cannot be read is counted as `partial`, never summed as 0.
 */
export type MyGiftEntry = { gift: ExpenseGift; shareCents: number | null };

/**
 * How many different people a giver is expected to give to, for the per-recipient anchor.
 * A draw tells us the viewer's own assignments; otherwise an all-to-all/directed group gives to
 * everybody else and a pot or a one-to-one draw gives to one person.
 */
export function recipientCountFor(
  settingsInput: Partial<GroupSettings>,
  memberCount: number,
  assignedRecipients = 0,
): number {
  if (assignedRecipients > 0) return assignedRecipients;
  const settings = normalizeSettings(settingsInput);
  if (settings.topology === 'all_to_all' || settings.topology === 'directed') {
    return Math.max(0, memberCount - 1);
  }
  return 1;
}

/**
 * What one giver is allowed to spend in total under these rules. Shared by the viewer's own
 * summary and by the per-person bars for the rest of the group, so both read the same ceiling.
 */
export function giverBudgetCents(
  settingsInput: Partial<GroupSettings>,
  recipientCount?: number,
): number | null {
  const settings = normalizeSettings(settingsInput);
  const estimate = estimateBudget(settings);
  let budgetCents = settings.enableMoneyTracking ? estimate.effectivePerGiverCents : null;
  // Per-recipient anchor: the amount is the pot for ONE person, so the giver's ceiling is that
  // amount times the people they actually give to. `estimateBudget` can only multiply by the
  // gift count, which is usually absent (unlimited) in this anchor and left the budget at 10 €.
  if (settings.enableMoneyTracking && estimate.perRecipientCents !== null) {
    const perRecipient = estimate.perRecipientCents;
    const plannedGifts = settings.maxGifts !== null ? Math.max(1, Math.round(settings.maxGifts)) : null;
    const recipients = recipientCount !== undefined && recipientCount > 0
      ? Math.floor(recipientCount)
      : null;
    const count = plannedGifts !== null && recipients !== null
      ? Math.min(plannedGifts, recipients)
      : plannedGifts ?? recipients;
    if (count !== null) {
      const total = perRecipient * count;
      const cap = settings.maxSpendPerGiverCents;
      budgetCents = cap !== null ? Math.min(cap, total) : total;
    }
  }
  return budgetCents;
}
export type OtherSpending = { uid: string; spentCents: number; committedCents: number };

export type PersonalExpenses = {
  /** What I have already bought. */
  spentCents: number;
  /** Reserved and still to be bought. */
  committedCents: number;
  /** What the rules allow me to spend in total, when they say a number. */
  budgetCents: number | null;
  /** `budget − spent − committed`; negative on purpose, as everywhere else with this money. */
  leftCents: number | null;
  ownGifts: MyGiftEntry[];
  others: OtherSpending[];
  showOthers: boolean;
  /** Some of my gifts carry no readable price, so the totals are a floor and not a total. */
  partial: boolean;
};

function shareOf(gift: ExpenseGift, uid: string): number | null {
  const buyer = gift.buyers?.find((entry) => entry.uid === uid);
  if (buyer) return buyer.amountCents;
  // A reservation written before buyers had rows: the reserver paid the whole price.
  if (gift.reservedByUid === uid && gift.priceCents !== null) return gift.priceCents;
  return null;
}

export function summarizeMyExpenses(input: {
  viewerUid: string;
  settings: Partial<GroupSettings>;
  gifts: ExpenseGift[];
  /**
   * Override the mode's default. The Expenses tab passes `false` for an admin/owner: they are not
   * a shared audience, so they see only their own joint purchases even in a pot. Regular members
   * keep the mode's behaviour.
   */
  includeOthers?: boolean;
  /**
   * How many different people the viewer is buying for. With the amount anchored per recipient
   * (`budgetScope: 'recipient'`), the ceiling is per honoured person — ten euros for each of the
   * four others in a five-person group is forty, not ten. Without this count (or with no gift
   * multiplier) the estimate falls back to a single recipient.
   */
  recipientCount?: number;
}): PersonalExpenses {
  const settings = normalizeSettings(input.settings);
  const viewer = input.viewerUid;
  const showOthers = input.includeOthers ?? (priceAudience(settings) === 'group');

  let spentCents = 0;
  let committedCents = 0;
  let partial = false;
  const ownGifts: MyGiftEntry[] = [];
  const others = new Map<string, OtherSpending>();

  for (const gift of input.gifts) {
    if (gift.status === 'available') continue;
    // Not my spending: my own list, whoever buys from it.
    if (gift.recipientUid === viewer) continue;

    const mine = (gift.buyers ?? []).some((buyer) => buyer.uid === viewer) || gift.reservedByUid === viewer;
    if (mine) {
      const share = shareOf(gift, viewer);
      ownGifts.push({ gift, shareCents: share });
      if (share === null) partial = true;
      else if (gift.status === 'bought') spentCents += share;
      else committedCents += share;
    }

    if (!showOthers) continue;
    for (const buyer of gift.buyers ?? []) {
      if (buyer.uid === viewer) continue;
      const entry = others.get(buyer.uid) ?? { uid: buyer.uid, spentCents: 0, committedCents: 0 };
      if (buyer.amountCents !== null) {
        if (gift.status === 'bought') entry.spentCents += buyer.amountCents;
        else entry.committedCents += buyer.amountCents;
      }
      others.set(buyer.uid, entry);
    }
  }

  const budgetCents = giverBudgetCents(settings, input.recipientCount);

  ownGifts.sort((a, b) => (b.shareCents ?? 0) - (a.shareCents ?? 0));
  const rest = [...others.values()].sort(
    (a, b) => b.spentCents - a.spentCents || b.committedCents - a.committedCents,
  );

  return {
    spentCents,
    committedCents,
    budgetCents,
    leftCents: budgetCents === null ? null : budgetCents - spentCents - committedCents,
    ownGifts,
    others: rest,
    showOthers,
    partial,
  };
}
