import { estimateBudget, normalizeSettings } from './settings';
import type { GroupSettings } from './settings';
import type { MyGiftEntry } from './expenses';
import type { DebtLine } from './debts';

/**
 * The progress bars of the Expenses tab, as pure data.
 *
 * The tab used to draw one bar (the viewer's total against their budget) and leave everyone
 * else's spending, the gift-count limit and the debts as bare numbers. Each helper here turns
 * one of those readings into rows `{ value, ceiling, percent }` so the component only renders
 * them and every case is unit-tested without a DOM.
 */

export type BarValue = { percent: number; over: boolean };

/** Percentage against a ceiling, clamped for the bar; `null` when there is no usable ceiling. */
export function progressOf(usedCents: number, ceilingCents: number | null): BarValue | null {
  if (ceilingCents === null || !Number.isFinite(ceilingCents) || ceilingCents <= 0) return null;
  return {
    percent: Math.min(100, Math.round((usedCents / ceilingCents) * 100)),
    over: usedCents > ceilingCents,
  };
}

export type RecipientProgress = {
  recipientUid: string;
  spentCents: number;
  committedCents: number;
  usedCents: number;
  ceilingCents: number | null;
  bar: BarValue | null;
};

/**
 * The viewer's spending split by recipient, against the per-person ceiling when the rules set
 * one: the recipient anchor (`perRecipientCents`) or a per-gift budget (`budgetScope: 'gift'`).
 * One row per recipient the viewer has a gift with; gifts without a known share still appear
 * with their zeroes rather than disappearing.
 */
export function recipientProgress(
  entries: MyGiftEntry[],
  settingsInput: Partial<GroupSettings>,
): RecipientProgress[] {
  const settings = normalizeSettings(settingsInput);
  const estimate = estimateBudget(settings);
  const ceilingCents = estimate.perRecipientCents
    ?? (settings.budgetScope === 'gift' ? settings.maxBudgetCents ?? settings.minBudgetCents : null);

  const rows = new Map<string, RecipientProgress>();
  for (const entry of entries) {
    const recipientUid = entry.gift.recipientUid;
    if (!recipientUid) continue;
    const row = rows.get(recipientUid) ?? {
      recipientUid,
      spentCents: 0,
      committedCents: 0,
      usedCents: 0,
      ceilingCents,
      bar: null,
    };
    if (entry.shareCents !== null) {
      if (entry.gift.status === 'bought') row.spentCents += entry.shareCents;
      else row.committedCents += entry.shareCents;
    }
    rows.set(recipientUid, row);
  }

  return [...rows.values()]
    .map((row) => {
      const usedCents = row.spentCents + row.committedCents;
      return { ...row, usedCents, bar: progressOf(usedCents, row.ceilingCents) };
    })
    .sort((a, b) => b.usedCents - a.usedCents);
}

export type GiftCountProgress = {
  count: number;
  minGifts: number | null;
  maxGifts: number | null;
  state: 'under' | 'ok' | 'over';
  bar: BarValue | null;
};

/**
 * The gift-count limit as a counter: how many gifts the viewer is in on against the minimum
 * and/or maximum the rules allow. `unlimited` (or no numbers at all) returns `null`, so the
 * bar only appears when the mode actually limits the number of gifts.
 */
export function giftCountProgress(
  settingsInput: Partial<GroupSettings>,
  count: number,
): GiftCountProgress | null {
  const settings = normalizeSettings(settingsInput);
  if (settings.giftCountMode === 'unlimited') return null;
  if (settings.maxGifts === null && settings.minGifts === null) return null;

  const { maxGifts, minGifts } = settings;
  const state = maxGifts !== null && count > maxGifts
    ? 'over'
    : minGifts !== null && count < minGifts
      ? 'under'
      : 'ok';
  let bar: BarValue | null = null;
  if (maxGifts !== null) {
    bar = progressOf(count, maxGifts);
  } else if (minGifts !== null && minGifts > 0) {
    bar = { percent: Math.min(100, Math.round((count / minGifts) * 100)), over: false };
  }
  return { count, minGifts, maxGifts, state, bar };
}

export type DebtProgress = {
  uid: string;
  totalCents: number;
  paidCents: number;
  pendingCents: number;
  bar: BarValue | null;
};

/**
 * Debts of the viewer grouped by person: what you owe each creditor and what each debtor owes
 * you, with a paid/total bar. Lines where the viewer is neither side are ignored.
 */
export function debtProgress(
  lines: DebtLine[],
  viewerUid: string,
): { owes: DebtProgress[]; owed: DebtProgress[] } {
  const accumulate = (rows: Map<string, DebtProgress>, uid: string, line: DebtLine) => {
    const row = rows.get(uid) ?? { uid, totalCents: 0, paidCents: 0, pendingCents: 0, bar: null };
    row.totalCents += line.amountCents;
    if (line.paid) row.paidCents += line.amountCents;
    else row.pendingCents += line.amountCents;
    rows.set(uid, row);
  };
  const owesMap = new Map<string, DebtProgress>();
  const owedMap = new Map<string, DebtProgress>();
  for (const line of lines) {
    if (line.debtorUid === viewerUid) accumulate(owesMap, line.creditorUid, line);
    else if (line.creditorUid === viewerUid) accumulate(owedMap, line.debtorUid, line);
  }
  const finish = (rows: Map<string, DebtProgress>) =>
    [...rows.values()]
      .map((row) => ({
        ...row,
        bar: row.totalCents > 0
          ? { percent: Math.min(100, Math.round((row.paidCents / row.totalCents) * 100)), over: false }
          : null,
      }))
      .sort((a, b) => b.pendingCents - a.pendingCents || b.totalCents - a.totalCents);
  return { owes: finish(owesMap), owed: finish(owedMap) };
}
