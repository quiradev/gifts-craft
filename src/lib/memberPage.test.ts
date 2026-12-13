import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER, categoriesOf, filterWishes, sortWishes, wishesFor } from './memberPage';
import type { Wish } from './wishes';

function wish(partial: Partial<Wish> & { id: string }): Wish {
  return {
    recipientUid: 'ana',
    createdByUid: 'ana',
    audience: 'group',
    title: partial.id,
    description: null,
    category: null,
    url: null,
    imageUrl: null,
    storeName: null,
    priority: null,
    state: {
      recipientUid: 'ana',
      status: 'available',
      isSurprise: false,
      priceCents: null,
      reservedByUid: null,
      buyers: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
    },
    ...partial,
  };
}

const ids = (list: Wish[]) => list.map((entry) => entry.id);

const cafe = wish({ id: 'cafe', title: 'Cafetera', category: 'Cocina', priority: 5 });
const taza = wish({ id: 'taza', title: 'Taza', category: 'Cocina', priority: 2 });
const libro = wish({
  id: 'libro',
  title: 'Libro',
  category: 'Ocio',
  createdByUid: 'luis',
  state: {
    recipientUid: 'ana',
    status: 'reserved',
    isSurprise: true,
    priceCents: 2000,
    reservedByUid: 'luis',
    buyers: [{ uid: 'luis', alias: '#1', amountCents: 2000, paid: false }],
    openForMoreCollaborators: false,
    maxCollaborators: null,
  },
});
const blind = wish({ id: 'blind', title: 'Sin estado', state: null });
const other = wish({ id: 'other', recipientUid: 'marta' });
const all = [cafe, taza, libro, blind, other];

describe('wishesFor', () => {
  it('keeps what is addressed to that person, whoever added it', () => {
    expect(ids(wishesFor(all, 'ana'))).toEqual(['cafe', 'taza', 'libro', 'blind']);
  });
});

describe('categoriesOf', () => {
  it('lists each category once, sorted, and ignores the empty ones', () => {
    expect(categoriesOf(all)).toEqual(['Cocina', 'Ocio']);
  });
});

describe('filterWishes', () => {
  const mine = wishesFor(all, 'ana');

  it('keeps everything with the empty filter', () => {
    expect(filterWishes(mine, EMPTY_FILTER, 'ana')).toHaveLength(4);
  });

  it('filters by category', () => {
    expect(ids(filterWishes(mine, { ...EMPTY_FILTER, categories: ['Cocina'] }, 'ana'))).toEqual([
      'cafe',
      'taza',
    ]);
  });

  const byAdded = (addedBy: 'owner' | 'others') =>
    ids(filterWishes(mine, { ...filterBase, addedBy }, 'ana'));
  const filterBy = (over: Partial<typeof filterBase>) => filterWishes(mine, { ...filterBase, ...over }, 'ana');
  const filterBase = EMPTY_FILTER;

  it('filters by priority and leaves the unranked out', () => {
    expect(ids(filterBy({ priorities: [5] }))).toEqual(['cafe']);
  });

  it('filters by state, dropping the wishes whose state is not readable', () => {
    expect(ids(filterBy({ states: ['reserved'] }))).toEqual(['libro']);
  });

  it('splits the list by who added it', () => {
    expect(byAdded('others')).toEqual(['libro']);
    expect(byAdded('owner')).toEqual(['cafe', 'taza', 'blind']);
  });
});

describe('sortWishes', () => {
  it('orders by priority, unranked last, without mutating the input', () => {
    const input = [taza, blind, cafe];
    expect(ids(sortWishes(input, 'priority'))).toEqual(['cafe', 'taza', 'blind']);
    expect(ids(input)).toEqual(['taza', 'blind', 'cafe']);
  });

  it('orders by price and puts a wish without a readable price last in both directions', () => {
    expect(ids(sortWishes([blind, libro, cafe], 'priceAsc'))).toEqual(['libro', 'cafe', 'blind']);
    expect(ids(sortWishes([blind, libro, cafe], 'priceDesc'))).toEqual(['libro', 'cafe', 'blind']);
  });

  it('orders by title', () => {
    expect(ids(sortWishes([taza, cafe], 'title'))).toEqual(['cafe', 'taza']);
  });

  it('orders by newest when the documents carry a timestamp', () => {
    const older = wish({ id: 'older', createdAt: { toMillis: () => 1000 } });
    const newer = wish({ id: 'newer', createdAt: { toMillis: () => 2000 } });
    expect(ids(sortWishes([older, newer], 'recent'))).toEqual(['newer', 'older']);
  });
});
