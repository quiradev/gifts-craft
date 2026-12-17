import { describe, expect, it } from 'vitest';
import {
  canSeeGiftPrice,
  candidateReaders,
  giversByRecipient,
  priceAudience,
  redactGiftPrice,
} from './audience';
import type { Wish, WishPrivate } from './wishes';

const ONE_TO_ONE = { topology: 'one_to_one' } as const;
const MANY_TO_ONE = { topology: 'many_to_one' } as const;
const ALL_TO_ALL = { topology: 'all_to_all' } as const;
const DIRECTED = { topology: 'directed' } as const;

function state(overrides: Partial<WishPrivate> = {}): WishPrivate {
  return {
    status: 'reserved',
    priceCents: 4000,
    buyers: [
      { uid: 'ana', alias: 'Torero', amountCents: 2000, paid: false },
      { uid: 'bruno', alias: 'Pirata', amountCents: 2000, paid: true },
    ],
    ...overrides,
  } as WishPrivate;
}

function wish(overrides: Partial<Wish> = {}): Wish {
  return {
    id: 'w1',
    recipientUid: 'dani',
    createdByUid: 'dani',
    audience: 'group',
    type: 'wish',
    title: 'Una bici',
    description: null,
    category: null,
    url: null,
    imageUrl: null,
    storeName: null,
    priority: null,
    state: state(),
    ...overrides,
  };
}

describe('who sees what a gift costs', () => {
  it('follows the topology: one-to-one belongs to the giver, a pot is shared', () => {
    expect(priceAudience(ONE_TO_ONE)).toBe('giver');
    expect(priceAudience(MANY_TO_ONE)).toBe('group');
    expect(priceAudience(ALL_TO_ALL)).toBe('group');
    expect(priceAudience(DIRECTED)).toBe('group');
    expect(priceAudience(null)).toBe('group');
  });

  it('shows the price to the buyer in a one-to-one exchange and to nobody else', () => {
    const base = { settings: ONE_TO_ONE, wish: wish(), isAdmin: false };
    expect(canSeeGiftPrice({ ...base, viewerUid: 'ana' })).toBe(true);
    expect(canSeeGiftPrice({ ...base, viewerUid: 'bruno' })).toBe(true);
    expect(canSeeGiftPrice({ ...base, viewerUid: 'carla' })).toBe(false);
  });

  it('shows it to the giver the draw assigned, before anyone reserves', () => {
    const open = wish({ state: state({ status: 'available', buyers: [] }) });
    expect(
      canSeeGiftPrice({
        settings: ONE_TO_ONE,
        wish: open,
        viewerUid: 'bruno',
        isAdmin: false,
        assignedGivers: ['bruno'],
      }),
    ).toBe(true);
    expect(
      canSeeGiftPrice({
        settings: ONE_TO_ONE,
        wish: open,
        viewerUid: 'carla',
        isAdmin: false,
        assignedGivers: ['bruno'],
      }),
    ).toBe(false);
  });

  it('shares the price in a many-to-one pot so the buyers can split it', () => {
    expect(canSeeGiftPrice({ settings: MANY_TO_ONE, wish: wish(), viewerUid: 'carla', isAdmin: false })).toBe(true);
    expect(canSeeGiftPrice({ settings: ALL_TO_ALL, wish: wish(), viewerUid: 'carla', isAdmin: false })).toBe(true);
    expect(canSeeGiftPrice({ settings: DIRECTED, wish: wish(), viewerUid: 'carla', isAdmin: false })).toBe(true);
  });

  it('does not give an admin the whole pot, but does give a buyer in it', () => {
    expect(canSeeGiftPrice({ settings: MANY_TO_ONE, wish: wish(), viewerUid: 'carla', isAdmin: true })).toBe(false);
    expect(canSeeGiftPrice({ settings: MANY_TO_ONE, wish: wish(), viewerUid: 'ana', isAdmin: true })).toBe(true);
  });

  it('never shows it to the person the gift is for, not even to an admin', () => {
    for (const settings of [ONE_TO_ONE, MANY_TO_ONE, ALL_TO_ALL]) {
      expect(canSeeGiftPrice({ settings, wish: wish(), viewerUid: 'dani', isAdmin: true })).toBe(false);
    }
  });

  it('does not give an admin the whole board in a one-to-one group', () => {
    // An admin can still correct a price in the rules; the interface must not hand them the
    // number of a purchase they are not part of. A buyer admin is still a buyer.
    expect(canSeeGiftPrice({ settings: ONE_TO_ONE, wish: wish(), viewerUid: 'carla', isAdmin: true })).toBe(false);
    expect(canSeeGiftPrice({ settings: ONE_TO_ONE, wish: wish(), viewerUid: 'ana', isAdmin: true })).toBe(true);
  });

  it('has nothing to show before the buyer space is read', () => {
    expect(canSeeGiftPrice({ settings: MANY_TO_ONE, wish: wish({ state: null }), viewerUid: 'ana', isAdmin: false })).toBe(false);
  });

  it('counts a purchase without a boughtByUid as the buyer’s own', () => {
    const legacy = wish({ state: state({ status: 'bought', boughtByUid: 'ana', buyers: [] }) });
    expect(canSeeGiftPrice({ settings: ONE_TO_ONE, wish: legacy, viewerUid: 'ana', isAdmin: false })).toBe(true);
    expect(canSeeGiftPrice({ settings: ONE_TO_ONE, wish: legacy, viewerUid: 'bruno', isAdmin: false })).toBe(false);
  });
});

describe('redacting a price', () => {
  it('hides the money and keeps the facts around it', () => {
    const hidden = redactGiftPrice(wish(), false);
    expect(hidden.state?.priceCents).toBeNull();
    expect(hidden.state?.buyers.map((buyer) => buyer.amountCents)).toEqual([null, null]);
    // The status and who is in the purchase are not a price: the card must still say "reserved".
    expect(hidden.state?.status).toBe('reserved');
    expect(hidden.state?.buyers.map((buyer) => buyer.uid)).toEqual(['ana', 'bruno']);
    expect(hidden.state?.buyers[1]?.paid).toBe(true);
  });

  it('returns the same wish when the price is visible', () => {
    const original = wish();
    expect(redactGiftPrice(original, true)).toBe(original);
  });

  it('does not invent a state when there is none', () => {
    const empty = wish({ state: null });
    expect(redactGiftPrice(empty, false)).toEqual(empty);
  });
});

describe('who is offered as a reader of a secret wish', () => {
  const people = [
    { uid: 'ana', displayName: 'Ana' },
    { uid: 'bruno', displayName: 'Bruno' },
    { uid: 'carla', displayName: 'Carla' },
    { uid: 'dani', displayName: 'Dani' },
  ];

  it('maps each recipient to the givers the draw assigned', () => {
    const map = giversByRecipient({ ana: ['dani'], bruno: ['dani', 'carla'], carla: ['dani'] });
    expect(map).toEqual({ dani: ['ana', 'bruno', 'carla'], carla: ['bruno'] });
    expect(giversByRecipient(undefined)).toEqual({});
  });

  it('offers the co-givers of that person, never the author or the recipient', () => {
    const offered = candidateReaders(people, {
      authorUid: 'ana',
      recipientUid: 'dani',
      assignedGivers: ['ana', 'bruno', 'carla', 'dani'],
    });
    expect(offered.map((person) => person.uid)).toEqual(['bruno', 'carla']);
  });

  it('keeps an already chosen reader in the list even when they are not a co-giver', () => {
    const offered = candidateReaders(people, {
      authorUid: 'ana',
      recipientUid: 'dani',
      assignedGivers: ['ana', 'bruno'],
      chosen: ['carla'],
    });
    expect(offered.map((person) => person.uid)).toEqual(['bruno', 'carla']);
  });

  it('offers the whole group before there is a draw', () => {
    const offered = candidateReaders(people, { authorUid: 'ana', recipientUid: 'dani' });
    expect(offered.map((person) => person.uid)).toEqual(['bruno', 'carla']);
  });
});
