import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import {
  activeGiftsFor,
  canDeleteWish,
  isSurpriseWish,
  wishDocPath,
  canEditWish,
  canChangeSharing,
  canJoin,
  canLeaveGift,
  canMarkBought,
  canMarkPaid,
  canReserve,
  committedCentsFor,
  effectiveStatus,
  isForeignReservation,
  needsEveryWishState,
  normalizePriority,
  projectBudget,
  redactFor,
  reservationBadgeKey,
  suggestedShareCents,
  visibleBuyers,
  WISH_IMAGE_REF,
  wishImageSrc,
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
    priority: null,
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

describe('priority', () => {
  it('keeps a rank from 1 to 5 and turns anything else into “not ranked”', () => {
    expect(normalizePriority(1)).toBe(1);
    expect(normalizePriority(5)).toBe(5);
    expect(normalizePriority(3.4)).toBe(3);
    expect(normalizePriority(0)).toBeNull();
    expect(normalizePriority(6)).toBeNull();
    expect(normalizePriority(Number.NaN)).toBeNull();
    expect(normalizePriority(null)).toBeNull();
    expect(normalizePriority(undefined)).toBeNull();
  });
});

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

describe('reservation badge', () => {
  it('marks your sole reservation as Guardado', () => {
    expect(isForeignReservation('reserved', [{ isMe: true }])).toBe(false);
    expect(reservationBadgeKey('reserved', [{ isMe: true }])).toBe('wishes.saved');
  });

  it('marks another person’s sole reservation as Ocupado and foreign', () => {
    expect(isForeignReservation('reserved', [{ isMe: false }])).toBe(true);
    expect(reservationBadgeKey('reserved', [{ isMe: false }])).toBe('wishes.occupied');
  });

  it('marks a shared reservation that includes me as Compartido and not foreign', () => {
    expect(isForeignReservation('reserved', [{ isMe: true }, { isMe: false }])).toBe(false);
    expect(reservationBadgeKey('reserved', [{ isMe: true }, { isMe: false }]))
      .toBe('wishes.shared');
  });

  it('marks a reservation opened to more people as Compartido even with a single buyer', () => {
    expect(reservationBadgeKey('reserved', [{ isMe: false }], true)).toBe('wishes.shared');
    expect(reservationBadgeKey('reserved', [{ isMe: true }], true)).toBe('wishes.shared');
    expect(isForeignReservation('reserved', [{ isMe: false }])).toBe(true);
  });

  it('marks a reservation only others made as Compartido and foreign', () => {
    expect(isForeignReservation('reserved', [{ isMe: false }, { isMe: false }])).toBe(true);
    expect(reservationBadgeKey('reserved', [{ isMe: false }, { isMe: false }]))
      .toBe('wishes.shared');
  });

  it('does not rename a bought, available or unknown wish', () => {
    expect(reservationBadgeKey('bought', [{ isMe: true }])).toBeNull();
    expect(reservationBadgeKey('available', [])).toBeNull();
    expect(reservationBadgeKey('unknown', [{ isMe: true }])).toBeNull();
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
      accountingScope: 'per_giver',
      budgetMode: 'strict',
    });
    const spent = wish({ id: 'w0' }, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 4000, paid: false }],
    });
    expect(committedCentsFor('ana', [spent])).toBe(4000);
    expect(canReserve({ settings: budgeted, wish: wish(), viewerUid: 'ana', wishes: [spent] }).ok).toBe(false);
  });

  it('enforces the brake even when prices are flexible', () => {
    const capped = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'gift',
      maxBudgetCents: 5000,
      maxSpendPerGiverCents: 3000,
    });
    const spent = wish({ id: 'w0' }, {
      status: 'reserved',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 2500, paid: false }],
    });
    expect(canReserve({ settings: capped, wish: wish(), viewerUid: 'ana', wishes: [spent] })).toEqual({
      ok: false,
      code: 'budget_exceeded',
    });
  });

  it('lets flexible prices go over the budget and reports a negative balance', () => {
    const flexible = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      maxBudgetCents: 5000,
      budgetScope: 'person',
      accountingScope: 'per_giver',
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
      accountingScope: 'per_giver',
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

  it('accumulates bought gifts against one recipient pot', () => {
    const pot = normalizeSettings({
      ...DEFAULT_PRESETS.birthday_pot,
      enableMoneyTracking: true,
      maxBudgetCents: 1000,
      budgetMode: 'strict',
    });
    const first = wish({ id: 'bought-1' }, {
      priceCents: 500,
      status: 'bought',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 500, paid: true }],
    });
    const second = wish({ id: 'bought-2' }, {
      priceCents: 500,
      status: 'bought',
      buyers: [{ uid: 'luis', alias: '#1', amountCents: 500, paid: true }],
    });
    const projection = projectBudget({
      settings: pot,
      viewerUid: 'ana',
      wishes: [first, second],
      shareCents: 100,
      priceCents: 100,
      recipientUid: 'marta',
    });

    expect(projection).toMatchObject({
      committedCents: 1000,
      projectedCents: 1100,
      remainingCents: -100,
      exceeds: true,
      strict: true,
    });
    expect(canReserve({
      settings: pot,
      wish: wish({ id: 'third' }, { priceCents: 100 }),
      viewerUid: 'ana',
      wishes: [first, second],
    })).toEqual({ ok: false, code: 'budget_exceeded' });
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

  it('lets a buyer walk out with their own row, and only their own', () => {
    const reserved = wish({}, {
      status: 'reserved',
      reservedByUid: 'ana',
      openForMoreCollaborators: true,
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 500, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
    });
    // Everybody in the gift may leave — the reserver and the people who joined — and an admin who
    // is not in it has no row to take: the button empties nobody else's part (owner, 2026-12-17).
    expect(canLeaveGift(reserved, 'ana')).toEqual({ ok: true });
    expect(canLeaveGift(reserved, 'luis')).toEqual({ ok: true });
    expect(canLeaveGift(reserved, 'admin')).toEqual({ ok: false, code: 'not_a_buyer' });
    expect(canLeaveGift(wish({}, { status: 'bought' }), 'ana')).toEqual({ ok: false, code: 'not_reserved' });
    // A legacy document (rows, no uid mirror) is answered from `reservedByUid`.
    const legacy = wish({}, {
      status: 'reserved',
      reservedByUid: 'ana',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: null, paid: false }],
    });
    expect(canLeaveGift(legacy, 'ana')).toEqual({ ok: true });
  });

  it('flips "solo yo" and "con más gente" in both directions, and only for the reserver', () => {
    const reserved = wish({}, {
      status: 'reserved',
      reservedByUid: 'ana',
      openForMoreCollaborators: false,
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 500, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
    });
    expect(canChangeSharing(reserved, 'ana')).toEqual({ ok: true });
    expect(canChangeSharing(reserved, 'luis')).toEqual({ ok: false, code: 'not_reserver' });
    expect(canChangeSharing(wish({}, { status: 'bought' }), 'ana'))
      .toEqual({ ok: false, code: 'not_reserved' });
    // A legacy document has no uid mirror: its first row is read as the reserver.
    const legacy = wish({}, {
      status: 'reserved',
      reservedByUid: null,
      buyers: [{ uid: 'ana', alias: '#1', amountCents: null, paid: false }],
    });
    expect(canChangeSharing(legacy, 'ana')).toEqual({ ok: true });
  });

  it('lets a buyer or an admin mark it bought, and only while it is reserved', () => {
    const reserved = wish({}, {
      status: 'reserved',
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 1000, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
    });
    expect(canMarkBought(reserved, { viewerUid: 'ana' })).toEqual({ ok: true });
    expect(canMarkBought(reserved, { viewerUid: 'luis' })).toEqual({ ok: true });
    // A member who is not in the gift gets nothing. There is no admin bypass any more: closing
    // is the payer's act, and an admin would have to type a price they are not allowed to see.
    expect(canMarkBought(reserved, { viewerUid: 'eva' }))
      .toEqual({ ok: false, code: 'not_a_buyer' });
    // The recipient never receives the buyer space: `state` is null for them.
    expect(canMarkBought({ ...reserved, state: null }, { viewerUid: 'ana' }))
      .toEqual({ ok: false, code: 'not_a_buyer_view' });
    expect(canMarkBought(wish({}, { status: 'bought' }), { viewerUid: 'ana' }))
      .toEqual({ ok: false, code: 'not_reserved' });
    // A legacy reservation has no uid mirror: its reserver is read from reservedByUid.
    const legacy = wish({}, {
      status: 'reserved',
      reservedByUid: 'ana',
      buyerUids: [],
      buyers: [{ uid: 'ana', alias: '#1', amountCents: null, paid: false }],
    });
    expect(canMarkBought(legacy, { viewerUid: 'ana' })).toEqual({ ok: true });
  });

  it('suggests the remaining amount when a buyer confirms what they paid', () => {
    const bought = wish({}, {
      status: 'bought',
      priceCents: 4000,
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 1500, paid: true },
        { uid: 'luis', alias: '#2', amountCents: 1250, paid: false },
        { uid: 'eva', alias: '#3', amountCents: 1250, paid: false },
      ],
      buyerUids: ['ana', 'luis', 'eva'],
    });
    // Ana already put 15 and Eva 12,50: what is left for Luis is the other 12,50.
    expect(suggestedShareCents(bought.state!, 'luis')).toBe(1250);
    // With everybody on an equal plan, it is the even split.
    const even = wish({}, {
      status: 'bought',
      priceCents: 4000,
      buyers: [
        { uid: 'ana', alias: '#1', amountCents: 2000, paid: false },
        { uid: 'luis', alias: '#2', amountCents: 2000, paid: false },
      ],
      buyerUids: ['ana', 'luis'],
    });
    expect(suggestedShareCents(even.state!, 'luis')).toBe(2000);
  });

  it('lets only a buyer confirm their own payment, and only once bought', () => {
    const bought = wish({}, {
      status: 'bought',
      buyers: [{ uid: 'ana', alias: '#1', amountCents: 1000, paid: false }],
      buyerUids: ['ana'],
    });
    expect(canMarkPaid(bought, 'ana')).toEqual({ ok: true });
    expect(canMarkPaid(bought, 'luis')).toEqual({ ok: false, code: 'not_a_buyer' });
    expect(canMarkPaid(wish({}, { status: 'reserved' }), 'ana'))
      .toEqual({ ok: false, code: 'not_bought' });
    expect(canMarkPaid({ ...bought, state: null }, 'ana'))
      .toEqual({ ok: false, code: 'not_a_buyer_view' });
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

describe('editing a wish somebody already created', () => {
  // The promise PRODUCT-SPEC §3 makes in the role matrix ("crear/editar sus propios deseos") and
  // the deployed rule already allow: these helpers are the client's copy of that rule, so the
  // card only offers a pencil where the server would accept the write.

  it('lets the recipient rewrite their own list item, blind as it comes', () => {
    // The recipient of a wish never receives its public state (`state === null`), and that must
    // not be read as "no permission": the blindness hides the purchase, not the list item.
    const redacted = redactFor(wish(), 'marta');
    expect(effectiveStatus(redacted)).toBe('unknown');
    expect(canEditWish(redacted, 'marta')).toEqual({ ok: true });
  });

  it('lets whoever wrote it edit it, even inside somebody else list', () => {
    // A surprise: ana wrote it into Marta's list, so both of them can fix it.
    const surprise = wish({ recipientUid: 'marta', createdByUid: 'ana' });
    expect(canEditWish(surprise, 'ana').ok).toBe(true);
    expect(canEditWish(surprise, 'marta').ok).toBe(true);
  });

  it('keeps everybody else out, admins included (T49)', () => {
    // The owner's decision of 2026-12-13: an admin moderates by deleting the item, not by
    // rewriting a list that is not theirs. That is why the helper takes no role at all — there
    // is no branch to get wrong, and no way for a card to offer the pencil "because admin".
    const surprise = wish({ recipientUid: 'marta', createdByUid: 'ana' });
    expect(canEditWish(surprise, 'luis')).toEqual({ ok: false, code: 'not_authors' });
    expect(canEditWish(wish({ recipientUid: 'marta', createdByUid: 'marta' }), 'luis')).toEqual({
      ok: false,
      code: 'not_authors',
    });
  });

  it('does not read the status: a reserved item is still editable by its authors', () => {
    // What must not happen is repricing a gift people have money on; the price is not part of
    // this patch at all (it lives in `private/state` and B4 froze it), so the status is no
    // reason to refuse a title or a link.
    const reserved = wish(
      { recipientUid: 'marta', createdByUid: 'ana' },
      {
        status: 'reserved',
        reservedByUid: 'luis',
        buyers: [{ uid: 'luis', alias: '#1', amountCents: 4000, paid: false }],
      },
    );
    expect(canEditWish(reserved, 'marta').ok).toBe(true);
    expect(canEditWish(reserved, 'ana').ok).toBe(true);
  });

  it('lets the list owner, the author and an admin delete, and nobody else', () => {
    // Deleting keeps the admin branch, and it has to: the group cascade of T18 removes every
    // wish and its private state as the owner, who is not the recipient of most of them.
    const surprise = wish({ recipientUid: 'marta', createdByUid: 'ana' });
    expect(canDeleteWish(surprise, 'marta', 'member').ok).toBe(true);
    expect(canDeleteWish(surprise, 'luis', 'admin').ok).toBe(true);
    expect(canDeleteWish(surprise, 'luis', 'owner').ok).toBe(true);
    // The author takes their own surprise back — since T12 the list's owner cannot even see it,
    // so without this nobody but an admin could undo a surprise added by mistake.
    expect(canDeleteWish(surprise, 'ana', 'member').ok).toBe(true);
    expect(canDeleteWish(surprise, 'luis', 'member')).toEqual({ ok: false, code: 'not_authors' });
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

/**
 * The two storage shapes. This is the half of T12 the client owns, and the half a reviewer can
 * check without a database: the path the app writes to and the path the rules `match` have to be
 * the same one, spelled the same way.
 */
describe('where a wish lives', () => {
  it('keeps a line of your own list in `wishes`', () => {
    const mine = { id: 'w1', recipientUid: 'marta', createdByUid: 'marta' };
    expect(isSurpriseWish(mine)).toBe(false);
    expect(wishDocPath('g1', mine)).toBe('groups/g1/wishes/w1');
  });

  it('moves a surprise into the bucket of the person it is for', () => {
    // The path segment names the recipient, which is what lets the rules deny them the document
    // without trusting a field (B2) and without breaking the query of their own list (T12).
    const surprise = { id: 'w2', recipientUid: 'marta', createdByUid: 'ana' };
    expect(isSurpriseWish(surprise)).toBe(true);
    expect(wishDocPath('g1', surprise)).toBe('groups/g1/recipientWishes/marta/surprises/w2');
  });
});

/**
 * The marker in `imageUrl`. A photo picked on the phone is not in the wish document (it would ride
 * every snapshot of the list), so the field holds `media` and the client paints the picture it
 * fetched for that wish. Both halves have to agree on which one wins.
 */
describe('where a wish picture comes from', () => {
  it('paints the link image when there is no photo of its own', () => {
    expect(wishImageSrc({ imageUrl: 'https://shop.example/a.jpg' }, null)).toBe('https://shop.example/a.jpg');
    expect(wishImageSrc({ imageUrl: null }, null)).toBeNull();
    // A photo that was removed leaves `imageUrl` empty; a cached data URL must not resurrect it.
    expect(wishImageSrc({ imageUrl: null }, 'data:image/jpeg;base64,abc')).toBeNull();
  });

  it('never paints the marker as a URL', () => {
    expect(wishImageSrc({ imageUrl: WISH_IMAGE_REF }, null)).toBeNull();
  });

  it('never paints a symbol as a URL either — an emoji is a glyph, not a picture', () => {
    expect(wishImageSrc({ imageUrl: 'emoji:🎁' }, null)).toBeNull();
    expect(wishImageSrc({ imageUrl: 'icon:home' }, null)).toBeNull();
    // A symbol beats a photo that is no longer there: the square draws the glyph, not a broken img.
    expect(wishImageSrc({ imageUrl: 'icon:home' }, 'data:image/jpeg;base64,abc')).toBeNull();
  });

  it('paints the fetched photo when the marker is set', () => {
    expect(wishImageSrc({ imageUrl: WISH_IMAGE_REF }, 'data:image/jpeg;base64,abc')).toBe(
      'data:image/jpeg;base64,abc',
    );
    // Both can only be stored together by a half-finished edit (the marker is written first); the
    // field is the contract, so the link wins until the marker lands.
    expect(wishImageSrc({ imageUrl: 'https://shop.example/a.jpg' }, 'data:image/jpeg;base64,abc')).toBe(
      'https://shop.example/a.jpg',
    );
  });
});
