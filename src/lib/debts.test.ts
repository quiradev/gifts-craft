import { describe, expect, it } from 'vitest';
import { debtsFromWishes, viewerDebts } from './debts';
import type { Buyer, Wish } from './wishes';

function boughtWish(
  buyers: Buyer[],
  overrides: Partial<NonNullable<Wish['state']>> = {},
): Wish {
  return {
    id: 'w1',
    title: 'Cafetera',
    state: {
      status: 'bought',
      priceCents: 4000,
      reservedByUid: buyers[0]?.uid ?? null,
      buyers,
      buyerUids: buyers.map((buyer) => buyer.uid),
      boughtByUid: 'ana',
      paidByUid: 'ana',
      openForMoreCollaborators: false,
      maxCollaborators: null,
      ...overrides,
    },
  } as unknown as Wish;
}

describe('gift debts', () => {
  it('makes every buyer but the payer owe their share to the payer', () => {
    const wish = boughtWish([
      { uid: 'ana', alias: '#1', amountCents: 1500, paid: true },
      { uid: 'luis', alias: '#2', amountCents: 1250, paid: false },
      { uid: 'eva', alias: '#3', amountCents: 1250, paid: true },
    ]);
    const lines = debtsFromWishes([wish]);
    expect(lines).toEqual([
      { wishId: 'w1', title: 'Cafetera', creditorUid: 'ana', debtorUid: 'luis', amountCents: 1250, paid: false },
      { wishId: 'w1', title: 'Cafetera', creditorUid: 'ana', debtorUid: 'eva', amountCents: 1250, paid: true },
    ]);
    expect(viewerDebts(lines, 'luis').owes).toHaveLength(1);
    expect(viewerDebts(lines, 'ana').owed).toHaveLength(2);
  });

  it('keeps a payer who is not a buyer out of the creditor seat', () => {
    // An admin marked the purchase: marking is not buying, and the payer has to be in the gift.
    const wish = boughtWish(
      [
        { uid: 'ana', alias: '#1', amountCents: 2000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 2000, paid: false },
      ],
      { boughtByUid: 'admin', paidByUid: null },
    );
    expect(debtsFromWishes([wish])).toEqual([]);
  });

  it('falls back to boughtByUid for purchases written before paidByUid existed', () => {
    const wish = boughtWish(
      [
        { uid: 'ana', alias: '#1', amountCents: 2000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 2000, paid: false },
      ],
      { boughtByUid: 'ana', paidByUid: null },
    );
    expect(debtsFromWishes([wish])).toHaveLength(1);
  });

  it('ignores reserved gifts and rows without an amount', () => {
    const reserved = boughtWish(
      [
        { uid: 'ana', alias: '#1', amountCents: 2000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 2000, paid: false },
      ],
      { status: 'reserved' },
    );
    const noAmount = boughtWish([
      { uid: 'ana', alias: '#1', amountCents: null, paid: false },
      { uid: 'luis', alias: '#2', amountCents: null, paid: false },
    ]);
    expect(debtsFromWishes([reserved, noAmount])).toEqual([]);
  });
});
