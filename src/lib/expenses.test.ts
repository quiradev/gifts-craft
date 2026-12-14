import { describe, expect, it } from 'vitest';
import { summarizeExpenses } from './expenses';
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
