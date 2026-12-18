import { describe, expect, it } from 'vitest';
import { summarizeExpenses, summarizeMyExpenses } from './expenses';
import type { ExpenseGift } from './expenses';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import type { Wish } from './wishes';

const wish = (overrides: Partial<Wish>): Wish => ({
  id: 'gift-1',
  recipientUid: 'marta',
  createdByUid: 'ana',
  audience: 'group',
  title: 'Libro',
  description: null,
  category: null,
  url: null,
  imageUrl: null,
  storeName: null,
  priority: null,
  state: {
    recipientUid: 'marta',
    status: 'reserved',
    isSurprise: true,
    priceCents: 500,
    reservedByUid: 'ana',
    buyers: [{ uid: 'ana', alias: '#1', amountCents: 500, paid: false }],
    buyerUids: ['ana'],
    openForMoreCollaborators: false,
    maxCollaborators: 1,
  },
  ...overrides,
});

describe('expense summary', () => {
  it('derives reserved totals and scope balances from visible wish state', () => {
    const result = summarizeExpenses({
      groupId: 'group-1',
      settings: normalizeSettings({
        ...DEFAULT_PRESETS.secret_santa,
        enableMoneyTracking: true,
        accountingScope: 'per_giver',
        maxBudgetCents: 1000,
      }),
      participants: ['ana', 'marta'],
      wishes: [wish({})],
    });
    expect(result.gifts).toHaveLength(1);
    expect(result.gifts[0]?.status).toBe('reserved');
    expect(result.balances.find((balance) => balance.fromUid === 'ana')?.reservedCents).toBe(500);
    expect(result.balances.find((balance) => balance.fromUid === 'ana')?.projectedAvailableCents).toBe(500);
  });

  it('does not infer hidden recipient state from the redacted wish', () => {
    const result = summarizeExpenses({
      groupId: 'group-1',
      settings: normalizeSettings({ ...DEFAULT_PRESETS.secret_santa, enableMoneyTracking: true }),
      participants: ['ana', 'marta'],
      wishes: [wish({ state: null })],
    });
    expect(result.gifts).toEqual([]);
    expect(result.balances.every((balance) => balance.boughtCents === 0 && balance.reservedCents === 0)).toBe(true);
  });

  it('includes visible available gifts without counting them as spending', () => {
    const result = summarizeExpenses({
      groupId: 'group-1',
      settings: normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, enableMoneyTracking: true }),
      participants: ['ana', 'marta'],
      wishes: [wish({ state: {
        recipientUid: 'marta', status: 'available', isSurprise: true, priceCents: 500,
        reservedByUid: null, buyers: [], buyerUids: [], openForMoreCollaborators: false,
        maxCollaborators: null,
      } })],
    });
    expect(result.gifts[0]?.status).toBe('available');
    expect(result.balances.every((balance) => balance.boughtCents === 0 && balance.reservedCents === 0)).toBe(true);
  });
});

const expenseGift = (overrides: Partial<ExpenseGift>): ExpenseGift => ({
  id: 'gift-1',
  title: 'Libro',
  status: 'bought',
  priceCents: 500,
  recipientUid: 'marta',
  reservedByUid: 'ana',
  buyers: [{ uid: 'ana', amountCents: 500 }],
  ...overrides,
});

describe('my expenses', () => {
  const budgeted = normalizeSettings({
    ...DEFAULT_PRESETS.secret_santa,
    enableMoneyTracking: true,
    accountingScope: 'per_giver',
    budgetScope: 'person',
    maxBudgetCents: 1500,
  });

  it('reads my bought and my committed money against my budget', () => {
    const result = summarizeMyExpenses({
      viewerUid: 'ana',
      settings: budgeted,
      gifts: [
        expenseGift({ id: 'a', status: 'bought' }),
        expenseGift({ id: 'b', status: 'reserved', priceCents: 300, buyers: [{ uid: 'ana', amountCents: 300 }] }),
      ],
    });
    expect(result.spentCents).toBe(500);
    expect(result.committedCents).toBe(300);
    expect(result.budgetCents).toBe(1500);
    expect(result.leftCents).toBe(700);
    expect(result.ownGifts).toHaveLength(2);
  });

  it('keeps another member’s money out of a one-to-one draw', () => {
    const result = summarizeMyExpenses({
      viewerUid: 'ana',
      settings: normalizeSettings({ ...DEFAULT_PRESETS.secret_santa, enableMoneyTracking: true }),
      gifts: [expenseGift({})],
    });
    expect(result.showOthers).toBe(false);
    expect(result.others).toEqual([]);
  });

  it('shows what the rest put in when the mode shares prices, never what is spent on me', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, enableMoneyTracking: true });
    const result = summarizeMyExpenses({
      viewerUid: 'ana',
      settings,
      gifts: [
        // Mine, for Marta.
        expenseGift({ id: 'a', recipientUid: 'marta', reservedByUid: 'ana', buyers: [{ uid: 'ana', amountCents: 500 }] }),
        // Bought for me: my own list is not my spending, and it is not somebody else's line either.
        expenseGift({ id: 'b', recipientUid: 'ana', reservedByUid: 'marta', buyers: [{ uid: 'marta', amountCents: 800 }] }),
        // Luis, on Marta's list.
        expenseGift({ id: 'c', recipientUid: 'marta', reservedByUid: 'luis', buyers: [{ uid: 'luis', amountCents: 300 }] }),
      ],
    });
    expect(result.spentCents).toBe(500);
    expect(result.showOthers).toBe(true);
    expect(result.others).toEqual([{ uid: 'luis', spentCents: 300, committedCents: 0 }]);
  });

  it('can hide the shared board for an admin/owner in a pot', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, enableMoneyTracking: true });
    const gifts = [
      // Mine, for Marta.
      expenseGift({ id: 'a', recipientUid: 'marta', reservedByUid: 'ana', buyers: [{ uid: 'ana', amountCents: 500 }] }),
      // Bought for me: my own list is not my spending, and it is not somebody else's line either.
      expenseGift({ id: 'b', recipientUid: 'ana', reservedByUid: 'marta', buyers: [{ uid: 'marta', amountCents: 800 }] }),
      // Luis, on Marta's list.
      expenseGift({ id: 'c', recipientUid: 'marta', reservedByUid: 'luis', buyers: [{ uid: 'luis', amountCents: 300 }] }),
    ];
    const result = summarizeMyExpenses({
      viewerUid: 'ana',
      settings,
      gifts,
      includeOthers: false,
    });
    expect(result.showOthers).toBe(false);
    expect(result.others).toEqual([]);
    expect(result.ownGifts).toHaveLength(1);
    expect(result.ownGifts[0]?.gift.id).toBe('a');
  });

  it('says the totals are partial when a share cannot be read', () => {
    const result = summarizeMyExpenses({
      viewerUid: 'ana',
      settings: normalizeSettings({ ...DEFAULT_PRESETS.secret_santa, enableMoneyTracking: true }),
      gifts: [expenseGift({ priceCents: null, buyers: [{ uid: 'ana', amountCents: null }] })],
    });
    expect(result.partial).toBe(true);
    expect(result.spentCents).toBe(0);
    expect(result.ownGifts[0]?.shareCents).toBeNull();
  });

  it('multiplies a per-recipient amount by the people the viewer gives to', () => {
    const perRecipient = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      accountingScope: 'per_recipient',
      budgetScope: 'recipient',
      maxBudgetCents: 1000,
      minBudgetCents: 1000,
      maxGifts: null,
    });
    const gifts = [
      expenseGift({ id: 'a', recipientUid: 'marta', buyers: [{ uid: 'ana', amountCents: 1000 }] }),
      expenseGift({ id: 'b', recipientUid: 'luis', buyers: [{ uid: 'ana', amountCents: 1000 }] }),
    ];
    const result = summarizeMyExpenses({
      viewerUid: 'ana',
      settings: perRecipient,
      gifts,
      recipientCount: 4,
    });
    // 10 € for each of the four others, not 10 € in total.
    expect(result.budgetCents).toBe(4000);
    expect(result.leftCents).toBe(2000);
  });

  it('never lets the per-giver brake be exceeded by the recipient multiplier', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      accountingScope: 'per_recipient',
      budgetScope: 'recipient',
      maxBudgetCents: 1000,
      minBudgetCents: 1000,
      maxGifts: null,
      maxSpendPerGiverCents: 2500,
    });
    const result = summarizeMyExpenses({
      viewerUid: 'ana',
      settings,
      gifts: [],
      recipientCount: 4,
    });
    expect(result.budgetCents).toBe(2500);
  });
});
