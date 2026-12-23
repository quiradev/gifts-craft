import { describe, expect, it } from 'vitest';
import { debtProgress, giftCountProgress, progressOf, recipientProgress } from './expenseProgress';
import type { MyGiftEntry } from './expenses';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import type { DebtLine } from './debts';

const entry = (overrides: {
  id?: string;
  recipientUid: string;
  status?: 'reserved' | 'bought';
  shareCents?: number | null;
}): MyGiftEntry => ({
  gift: {
    id: overrides.id ?? `gift-${overrides.recipientUid}`,
    title: 'Regalo',
    status: overrides.status ?? 'reserved',
    priceCents: overrides.shareCents ?? null,
    recipientUid: overrides.recipientUid,
    reservedByUid: 'ana',
    buyers: [{ uid: 'ana', amountCents: overrides.shareCents ?? null }],
  },
  shareCents: overrides.shareCents === undefined ? 1000 : overrides.shareCents,
});

const line = (overrides: Partial<DebtLine>): DebtLine => ({
  wishId: 'w1',
  title: 'Regalo',
  creditorUid: 'bruno',
  debtorUid: 'ana',
  amountCents: 1000,
  paid: false,
  ...overrides,
});

describe('progressOf', () => {
  it('clamps the bar at 100 and flags overspending', () => {
    expect(progressOf(2500, 1000)).toEqual({ percent: 100, over: true });
    expect(progressOf(500, 1000)).toEqual({ percent: 50, over: false });
  });

  it('returns null without a usable ceiling', () => {
    expect(progressOf(500, null)).toBeNull();
    expect(progressOf(500, 0)).toBeNull();
  });
});

describe('recipientProgress', () => {
  it('groups spending by recipient and uses the per-recipient ceiling', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'recipient',
      accountingScope: 'per_recipient',
      maxBudgetCents: 2000,
      minBudgetCents: 2000,
      maxGifts: null,
      maxSpendPerGiverCents: 2500,
    });
    const rows = recipientProgress(
      [
        entry({ recipientUid: 'bruno', status: 'bought', shareCents: 2000 }),
        entry({ recipientUid: 'bruno', status: 'reserved', shareCents: 1000 }),
        entry({ recipientUid: 'pepe', status: 'reserved', shareCents: 500 }),
      ],
      settings,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      recipientUid: 'bruno',
      spentCents: 2000,
      committedCents: 1000,
      usedCents: 3000,
      ceilingCents: 2000,
      bar: { percent: 100, over: true },
    });
    expect(rows[1]).toMatchObject({
      recipientUid: 'pepe',
      usedCents: 500,
      bar: { percent: 25, over: false },
    });
  });

  it('uses the per-gift ceiling and tolerates an unknown share', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'gift',
      maxBudgetCents: 1000,
      minBudgetCents: 0,
    });
    const rows = recipientProgress(
      [entry({ recipientUid: 'bruno', shareCents: null })],
      settings,
    );
    expect(rows[0]).toMatchObject({ usedCents: 0, ceilingCents: 1000, bar: { percent: 0, over: false } });
  });

  it('has no bar when the rules do not pin a per-person amount', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'person',
      maxBudgetCents: 5000,
    });
    const rows = recipientProgress([entry({ recipientUid: 'bruno', shareCents: 1200 })], settings);
    expect(rows[0]?.ceilingCents).toBeNull();
    expect(rows[0]?.bar).toBeNull();
  });
});

describe('giftCountProgress', () => {
  it('reports the count against the maximum and marks overspending', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, giftCountMode: 'exact', maxGifts: 2, minGifts: 2 });
    expect(giftCountProgress(settings, 1)).toMatchObject({ state: 'under', bar: { percent: 50, over: false } });
    expect(giftCountProgress(settings, 3)).toMatchObject({ state: 'over', bar: { percent: 100, over: true } });
    expect(giftCountProgress(settings, 2)).toMatchObject({ state: 'ok', bar: { percent: 100, over: false } });
  });

  it('stays hidden when the mode does not limit gifts', () => {
    const unlimited = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, giftCountMode: 'unlimited' });
    expect(giftCountProgress(unlimited, 4)).toBeNull();
    const noNumber = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, giftCountMode: 'range', maxGifts: null, minGifts: null });
    expect(giftCountProgress(noNumber, 4)).toBeNull();
  });

  it('draws a minimum-only bar without flagging over', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, giftCountMode: 'range', maxGifts: null, minGifts: 2 });
    expect(giftCountProgress(settings, 3)).toMatchObject({
      state: 'ok',
      bar: { percent: 100, over: false },
    });
  });
});

describe('debtProgress', () => {
  it('groups by person on each side and computes the paid share', () => {
    const result = debtProgress(
      [
        line({ creditorUid: 'bruno', amountCents: 1000, paid: true }),
        line({ creditorUid: 'bruno', amountCents: 500, paid: false }),
        line({ creditorUid: 'pepe', amountCents: 400, paid: false }),
        line({ debtorUid: 'dani', creditorUid: 'ana', amountCents: 800, paid: true }),
        line({ debtorUid: 'eva', creditorUid: 'ana', amountCents: 200, paid: false }),
        line({ debtorUid: 'pepe', creditorUid: 'eva', amountCents: 999, paid: false }),
      ],
      'ana',
    );
    expect(result.owes).toHaveLength(2);
    expect(result.owes[0]).toMatchObject({
      uid: 'bruno',
      totalCents: 1500,
      paidCents: 1000,
      pendingCents: 500,
      bar: { percent: 67, over: false },
    });
    expect(result.owes[1]).toMatchObject({ uid: 'pepe', totalCents: 400, pendingCents: 400 });
    expect(result.owed).toHaveLength(2);
    expect(result.owed.find((row) => row.uid === 'dani')).toMatchObject({
      totalCents: 800,
      paidCents: 800,
      pendingCents: 0,
      bar: { percent: 100, over: false },
    });
    expect(result.owed.find((row) => row.uid === 'eva')).toMatchObject({
      totalCents: 200,
      pendingCents: 200,
      bar: { percent: 0, over: false },
    });
  });
});
