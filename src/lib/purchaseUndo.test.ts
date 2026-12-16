import { describe, expect, it } from 'vitest';
import { canUndoPurchase } from './purchaseUndo';
import type { Wish } from './wishes';

function wishWith(status: 'available' | 'reserved' | 'bought'): Wish {
  return {
    id: 'w1',
    title: 'Libro',
    state: {
      status,
      reservedByUid: 'ana',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: null, paid: false }],
      buyerUids: ['ana'],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      boughtByUid: 'ana',
    },
  } as unknown as Wish;
}

describe('undoing a purchase', () => {
  it('is offered to anybody who can see the gift, buyer or not (owner, 2026-12-17)', () => {
    // The role is not consulted any more: closing and reopening is organisational.
    expect(canUndoPurchase(wishWith('bought'))).toEqual({ ok: true });
  });

  it('only applies to a gift that is actually bought', () => {
    expect(canUndoPurchase(wishWith('reserved'))).toEqual({ ok: false, code: 'not_bought' });
    expect(canUndoPurchase(wishWith('available'))).toEqual({ ok: false, code: 'not_bought' });
  });

  it('refuses when the viewer cannot see the state at all', () => {
    expect(canUndoPurchase({ id: 'w1', title: 'Libro', state: null } as unknown as Wish))
      .toEqual({ ok: false, code: 'not_a_buyer_view' });
  });
});
