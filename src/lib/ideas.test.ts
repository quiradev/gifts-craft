import { describe, expect, it } from 'vitest';
import {
  MAX_IDEA_VIEWERS,
  canMoveVisibility,
  canReadIdea,
  ideaVisibilityOf,
  normalizeViewerUids,
  wishDocPath,
} from './wishes';
import type { Wish } from './wishes';

const MEMBERS = ['ana', 'bruno', 'carla', 'dani'];

function idea(overrides: Partial<Wish> = {}): Wish {
  return {
    id: 'i1',
    recipientUid: 'dani',
    createdByUid: 'ana',
    audience: 'buyers',
    type: 'idea',
    viewerUids: ['ana', 'bruno'],
    title: 'La cafetera esa',
    description: null,
    category: null,
    url: null,
    imageUrl: null,
    storeName: null,
    priority: null,
    state: null,
    ...overrides,
  };
}

describe('where an idea lives', () => {
  it('puts an idea under the recipient, in its own bucket', () => {
    expect(wishDocPath('g1', { id: 'i1', recipientUid: 'dani', createdByUid: 'ana', type: 'idea' })).toBe(
      'groups/g1/recipientWishes/dani/ideas/i1',
    );
  });

  it('keeps a surprise and a wish of your own exactly where they were', () => {
    expect(wishDocPath('g1', { id: 's1', recipientUid: 'dani', createdByUid: 'ana' })).toBe(
      'groups/g1/recipientWishes/dani/surprises/s1',
    );
    expect(wishDocPath('g1', { id: 'w1', recipientUid: 'ana', createdByUid: 'ana' })).toBe('groups/g1/wishes/w1');
  });

  it('reads an absent `type` as "not an idea", which is what every old document has', () => {
    expect(wishDocPath('g1', { id: 's1', recipientUid: 'dani', createdByUid: 'ana', type: undefined })).toBe(
      'groups/g1/recipientWishes/dani/surprises/s1',
    );
  });
});

describe('the viewer list', () => {
  it('always contains the author, so the document is never owned by nobody', () => {
    expect(normalizeViewerUids([], 'ana', 'dani', MEMBERS)).toEqual(['ana']);
    expect(normalizeViewerUids(null, 'ana', 'dani', MEMBERS)).toEqual(['ana']);
  });

  it('never contains the person the wish is for — even when the form asks for it', () => {
    // The whole promise: it is a wish about Dani, so Dani does not read it.
    expect(normalizeViewerUids(['dani', 'bruno'], 'ana', 'dani', MEMBERS)).toEqual(['ana', 'bruno']);
  });

  it('drops people who are not members, and duplicates', () => {
    expect(normalizeViewerUids(['bruno', 'bruno', 'quien-sea', 'ana'], 'ana', 'dani', MEMBERS)).toEqual([
      'ana',
      'bruno',
    ]);
  });

  it('caps the list, author first', () => {
    const many = Array.from({ length: 150 }, (_, index) => `u${index}`);
    const list = normalizeViewerUids(many, 'ana', 'dani', ['ana', ...many]);
    expect(list).toHaveLength(MAX_IDEA_VIEWERS);
    expect(list[0]).toBe('ana');
  });

  it('tells the two restricted choices apart from the open one', () => {
    expect(ideaVisibilityOf(idea({ viewerUids: ['ana'] }))).toBe('secret');
    expect(ideaVisibilityOf(idea({ viewerUids: ['ana', 'bruno'] }))).toBe('selected');
    expect(ideaVisibilityOf(idea({ type: undefined }))).toBeNull();
  });
});

describe('who may read an idea', () => {
  it('its author and the people they named', () => {
    expect(canReadIdea(idea(), 'ana').ok).toBe(true);
    expect(canReadIdea(idea(), 'bruno').ok).toBe(true);
  });

  it('not the person it is for, not the rest of the group, not an admin', () => {
    expect(canReadIdea(idea(), 'dani').ok).toBe(false);
    expect(canReadIdea(idea(), 'carla').ok).toBe(false);
    // `carla` is an admin of the group in this story: the helper takes no role on purpose, and
    // the rule has no `isAdmin` clause either (T49).
    expect(canReadIdea(idea(), 'carla').ok).toBe(false);
  });

  it('an idea without a list belongs to its author alone', () => {
    expect(canReadIdea(idea({ viewerUids: [] }), 'ana').ok).toBe(true);
    expect(canReadIdea(idea({ viewerUids: undefined }), 'bruno').ok).toBe(false);
  });
});

describe('changing the class of visibility', () => {
  it('is the author’s while nobody has bought anything', () => {
    expect(canMoveVisibility(idea(), 'ana')).toBe(true);
    expect(canMoveVisibility(idea(), 'bruno')).toBe(false);
  });

  it('stops the moment somebody is on the item', () => {
    const reserved = idea({
      state: {
        recipientUid: 'dani',
        status: 'reserved',
        isSurprise: true,
        priceCents: null,
        reservedByUid: 'bruno',
        buyers: [{ uid: 'bruno', alias: '#1', amountCents: null, paid: false }],
        buyerUids: ['bruno'],
        openForMoreCollaborators: false,
        maxCollaborators: null,
      },
    });
    expect(canMoveVisibility(reserved, 'ana')).toBe(false);
  });
});
