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
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: null, paid: false },
        { uid: 'luis', alias: '#2', amountCents: null, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      boughtByUid: 'ana',
    },
  } as unknown as Wish;
}

describe('undoing a purchase', () => {
  it('is offered to the buyers in the gift and to admins, and nobody else', () => {
    const bought = wishWith('bought');
    expect(canUndoPurchase(bought, { viewerUid: 'ana', isAdmin: false })).toEqual({ ok: true });
    expect(canUndoPurchase(bought, { viewerUid: 'luis', isAdmin: false })).toEqual({ ok: true });
    expect(canUndoPurchase(bought, { viewerUid: 'eva', isAdmin: false }))
      .toEqual({ ok: false, code: 'not_a_buyer' });
    expect(canUndoPurchase(bought, { viewerUid: 'eva', isAdmin: true })).toEqual({ ok: true });
  });

  it('only applies to a gift that is actually bought', () => {
    expect(canUndoPurchase(wishWith('reserved'), { viewerUid: 'ana', isAdmin: false }))
      .toEqual({ ok: false, code: 'not_bought' });
    expect(canUndoPurchase(wishWith('available'), { viewerUid: 'ana', isAdmin: false }))
      .toEqual({ ok: false, code: 'not_bought' });
  });

  it('refuses when the viewer cannot see the state at all', () => {
    expect(canUndoPurchase(
      { id: 'w1', title: 'Libro', state: null } as unknown as Wish,
      { viewerUid: 'ana', isAdmin: true },
    )).toEqual({ ok: false, code: 'not_a_buyer_view' });
  });
});
