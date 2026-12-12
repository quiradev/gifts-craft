import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import {
  activeGiftsFor,
  canJoin,
  canRelease,
  canReserve,
  committedCentsFor,
  effectiveStatus,
  needsEveryWishState,
  projectBudget,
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

  it('enforces a per-person budget only when prices are strict', () => {
    const budgeted = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      maxBudgetCents: 5000,
      budgetScope: 'person',
      budgetMode: 'strict',
    });
    const spent = wish({ id: 'w0' }, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 4000, paid: false }],
    });
    expect(committedCentsFor('ana', [spent])).toBe(4000);
    expect(canReserve({ settings: budgeted, wish: wish(), viewerUid: 'ana', wishes: [spent] }).ok).toBe(false);
  });

  it('lets flexible prices go over the budget and reports a negative balance', () => {
    const flexible = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      maxBudgetCents: 5000,
      budgetScope: 'person',
    });
    const spent = wish({ id: 'w0' }, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 4000, paid: false }],
    });
    const decision = canReserve({ settings: flexible, wish: wish(), viewerUid: 'ana', wishes: [spent] });
    expect(decision.ok).toBe(true);

    const projection = projectBudget({
      settings: flexible,
      viewerUid: 'ana',
      wishes: [spent],
      shareCents: 4000,
      priceCents: 4000,
    });
    expect(projection).toMatchObject({
      projectedCents: 8000,
      remainingCents: -3000,
      exceeds: true,
      strict: false,
    });
  });

  it('charges the share, not the gift total, to the quota', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      maxBudgetCents: 5000,
      budgetScope: 'person',
    });
    const previous = wish({ id: 'w0' }, {
      status: 'reserved',
      buyers: [{ uid: 'luis', alias: '#1', amountCents: 1000, paid: false }],
    });
    const big = wish({ id: 'w1' }, {
      priceCents: 9000,
      status: 'reserved',
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 4500, paid: false },
        { uid: 'marta', alias: '#2', amountCents: 4500, paid: false },
      ],
    });
    const projection = projectBudget({
      settings,
      viewerUid: 'luis',
      wishes: [previous, big],
      shareCents: 1000,
      priceCents: 9000,
    });
    expect(projection).toMatchObject({ projectedCents: 2000, remainingCents: 3000 });
  });

  it('caps a single gift only in strict mode', () => {
    const base = {
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      maxBudgetCents: 3000,
      budgetScope: 'gift' as const,
    };
    const strict = normalizeSettings({ ...base, budgetMode: 'strict' });
    const flexible = normalizeSettings({ ...base, budgetMode: 'flexible' });

    expect(canReserve({ settings: strict, wish: wish(), viewerUid: 'ana', wishes: [] })).toEqual({
      ok: false,
      code: 'budget_exceeded',
    });
    expect(canReserve({ settings: flexible, wish: wish(), viewerUid: 'ana', wishes: [] }).ok).toBe(true);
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

  it('lets only the reserver or an admin release a reservation', () => {
    const reserved = wish({}, {
      status: 'reserved',
      reservedByUid: 'ana',
      openForMoreCollaborators: true,
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 500, paid: false },
      ],
    });
    // The rule says the same (`reservedByUid == uid() || isAdmin`): a co-buyer may change
    // their own share, not empty the whole reservation.
    expect(canRelease(reserved, 'ana', 'member').ok).toBe(true);
    expect(canRelease(reserved, 'luis', 'member')).toEqual({ ok: false, code: 'not_a_buyer' });
    expect(canRelease(reserved, 'luis', 'admin').ok).toBe(true);
    expect(canRelease(wish({}, { status: 'bought' }), 'ana', 'owner').ok).toBe(false);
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

describe('lazy buyer space', () => {
  it('needs every state exactly when a per-member limit is in force', () => {
    // The totals that decide a reservation are counted over every gift, so a stalled or
    // broken lazy load must not change the answer.
    expect(needsEveryWishState(null)).toBe(false);
    expect(needsEveryWishState(normalizeSettings(DEFAULT_PRESETS.all_to_all))).toBe(false);
    expect(needsEveryWishState(normalizeSettings(DEFAULT_PRESETS.secret_santa))).toBe(true);
    expect(
      needsEveryWishState(normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, maxBudgetCents: 5000 })),
    ).toBe(true);
    expect(
      needsEveryWishState(normalizeSettings({ ...DEFAULT_PRESETS.custom, maxGifts: 2 })),
    ).toBe(true);
  });

  it('ignores a budget when money tracking is off (it is nulled out anyway)', () => {
    const settingsOff = normalizeSettings({
      ...DEFAULT_PRESETS.custom,
      enableMoneyTracking: false,
      maxBudgetCents: 5000,
    });
    expect(needsEveryWishState(settingsOff)).toBe(false);
  });
});
