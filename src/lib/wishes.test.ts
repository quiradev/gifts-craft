import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import {
  activeGiftsFor,
  canJoin,
  canReserve,
  committedCentsFor,
  effectiveStatus,
  redactFor,
  visibleBuyers,
} from './wishes';
import type { Wish } from './wishes';

const settings = normalizeSettings(DEFAULT_PRESETS.all_to_all);

function wish(overrides: Partial<Wish> = {}, stateOverrides: Partial<NonNullable<Wish['state']>> = {}): Wish {
  return {
    id: 'w1',
    recipientUid: 'marta',
    createdByUid: 'marta',
    audience: 'group',
    title: 'Cafetera',
    description: null,
    category: null,
    url: null,
    imageUrl: null,
    storeName: null,
    state: {
      recipientUid: 'marta',
      status: 'available',
      isSurprise: false,
      priceCents: 4000,
      reservedByUid: null,
      buyers: [],
      openForMoreCollaborators: false,
      maxCollaborators: null,
      ...stateOverrides,
    },
    ...overrides,
  };
}

describe('recipient blindness', () => {
  it('strips the private state for the recipient', () => {
    const forMarta = redactFor(wish(), 'marta');
    expect(forMarta.state).toBeNull();
    expect(effectiveStatus(forMarta)).toBe('unknown');
  });

  it('keeps the state for every other member', () => {
    expect(redactFor(wish(), 'ana').state).not.toBeNull();
  });

  it('never exposes buyers to the recipient', () => {
    const reserved = wish({}, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 2000, paid: false }],
    });
    expect(visibleBuyers({ settings, wish: reserved, viewerUid: 'marta' })).toEqual([]);
  });

  it('masks co-buyers behind their alias in hidden mode, but not yourself', () => {
    const hidden = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, visibilityMode: 'hidden' });
    const reserved = wish({}, {
      status: 'reserved',
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 2000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 2000, paid: false },
      ],
    });
    const seen = visibleBuyers({ settings: hidden, wish: reserved, viewerUid: 'luis' });
    expect(seen.map((b) => b.label)).toEqual(['#1', 'luis']);
  });
});

describe('permissions', () => {
  it('refuses a recipient reserving their own gift', () => {
    const decision = canReserve({ settings, wish: wish(), viewerUid: 'marta', wishes: [] });
    expect(decision).toEqual({ ok: false, code: 'own_gift' });
  });

  it('refuses when the gift is no longer available', () => {
    const taken = wish({}, { status: 'reserved' });
    expect(canReserve({ settings, wish: taken, viewerUid: 'ana', wishes: [] }).ok).toBe(false);
  });

  it('enforces maxGifts per person', () => {
    const limited = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, maxGifts: 1 });
    const already = wish({ id: 'w0' }, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: null, paid: false }],
    });
    expect(canReserve({ settings: limited, wish: wish(), viewerUid: 'ana', wishes: [already] })).toEqual({
      ok: false,
      code: 'gift_limit_reached',
    });
  });

  it('enforces a per-person budget using cents', () => {
    const budgeted = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      maxBudgetCents: 5000,
      budgetScope: 'person',
    });
    const spent = wish({ id: 'w0' }, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 4000, paid: false }],
    });
    expect(committedCentsFor('ana', [spent])).toBe(4000);
    expect(canReserve({ settings: budgeted, wish: wish(), viewerUid: 'ana', wishes: [spent] }).ok).toBe(false);
  });

  it('blocks joining when collaborations are off or the gift is full', () => {
    const solo = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, allowCollaborations: false });
    const reserved = wish({}, {
      status: 'reserved',
      openForMoreCollaborators: true,
      buyers: [{ uid: 'ana', alias: '#1', amountCents: null, paid: false }],
    });
    expect(canJoin({ settings: solo, wish: reserved, viewerUid: 'luis', wishes: [] }).ok).toBe(false);

    const limited = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      allowCollaborations: true,
      maxCollaboratorsPerGift: 1,
    });
    expect(canJoin({ settings: limited, wish: reserved, viewerUid: 'luis', wishes: [] })).toEqual({
      ok: false,
      code: 'full',
    });
  });

  it('counts only gifts that are actually taken', () => {
    const available = wish({ id: 'a' });
    const reserved = wish({ id: 'b' }, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: null, paid: false }],
    });
    expect(activeGiftsFor('ana', [available, reserved])).toBe(1);
  });
});
