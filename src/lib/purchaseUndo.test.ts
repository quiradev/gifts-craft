import { describe, expect, it } from 'vitest';
import { canUndoPurchase } from './purchaseUndo';
import type { Wish } from './wishes';

function wishWith(status: 'available' | 'reserved' | 'bought', boughtByUid: string | null): Wish {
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
      boughtByUid,
    },
  } as unknown as Wish;
}

describe('undoing a purchase', () => {
  it('lets the buyer who marked it bought undo it', () => {
    expect(canUndoPurchase(wishWith('bought', 'ana'), 'ana', 'member')).toEqual({ ok: true });
  });

  it('lets an admin undo somebody else purchase', () => {
    expect(canUndoPurchase(wishWith('bought', 'ana'), 'luis', 'admin')).toEqual({ ok: true });
    expect(canUndoPurchase(wishWith('bought', 'ana'), 'luis', 'owner')).toEqual({ ok: true });
  });

  it('keeps another member out', () => {
    expect(canUndoPurchase(wishWith('bought', 'ana'), 'luis', 'member')).toEqual({
      ok: false,
      code: 'not_your_purchase',
    });
  });

  it('only applies to a gift that is actually bought', () => {
    expect(canUndoPurchase(wishWith('reserved', null), 'ana', 'member')).toEqual({
      ok: false,
      code: 'not_bought',
    });
    expect(canUndoPurchase(wishWith('available', null), 'ana', 'admin')).toEqual({
      ok: false,
      code: 'not_bought',
    });
  });

  it('does not offer it to a member when a legacy purchase has no marker', () => {
    expect(canUndoPurchase(wishWith('bought', null), 'ana', 'member')).toEqual({
      ok: false,
      code: 'not_your_purchase',
    });
    expect(canUndoPurchase(wishWith('bought', null), 'ana', 'admin')).toEqual({ ok: true });
  });

  it('refuses when the viewer cannot see the state at all', () => {
    expect(canUndoPurchase({ id: 'w1', title: 'Libro', state: null } as unknown as Wish, 'ana', 'admin'))
      .toEqual({ ok: false, code: 'not_a_buyer_view' });
  });
});
