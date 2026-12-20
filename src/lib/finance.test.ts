import { describe, expect, it } from 'vitest';
import { calculateFinancialBalances, financialScopeKey, ledgerDeltas, rescaleShares, scaleRelationBudget, splitEvenly, splitEvenlyByUid } from './finance';
import { DEFAULT_PRESETS } from './settings';

describe('the real total spread over the planned rows', () => {
  it('turns 3 × 10 € into 3 × 8 € when the ticket says 24 €', () => {
    expect(rescaleShares(2400, [1000, 1000, 1000])).toEqual([800, 800, 800]);
  });

  it('keeps an uneven plan uneven', () => {
    expect(rescaleShares(1500, [2000, 1000])).toEqual([1000, 500]);
  });

  it('gives away every cent of an awkward total, once', () => {
    const shares = rescaleShares(1000, [1, 1, 1]);
    expect(shares.reduce((sum, cents) => sum + cents, 0)).toBe(1000);
    expect(shares.slice().sort()).toEqual([333, 333, 334]);
  });

  it('splits evenly when somebody never planned an amount', () => {
    expect(rescaleShares(900, [null, 300])).toEqual([450, 450]);
    expect(rescaleShares(900, [0, 0])).toEqual([450, 450]);
  });

  it('refuses to invent shares for values it cannot trust', () => {
    expect(rescaleShares(1000, [])).toEqual([]);
    expect(rescaleShares(-1, [500])).toEqual([]);
    expect(rescaleShares(1.5, [500])).toEqual([]);
  });

  it('accepts a total of zero, which is a real answer', () => {
    expect(rescaleShares(0, [1000, 1000])).toEqual([0, 0]);
  });
});

describe('exact money helpers', () => {
  it('distributes every cent without creating money', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(0, 3)).toEqual([0, 0, 0]);
    expect(splitEvenly(10, 0)).toEqual([]);
    expect(splitEvenly(-1, 2)).toEqual([]);
    expect(splitEvenly(1.5, 2)).toEqual([]);
  });

  it('assigns the residual cents by stable member uid', () => {
    expect(splitEvenlyByUid(10, ['z', 'a', 'm'])).toEqual({ a: 4, m: 3, z: 3 });
    expect(splitEvenlyByUid(10, ['a', 'a'])).toEqual({});
  });

  it('scales a subgroup relation by the selected side only', () => {
    expect(scaleRelationBudget(1000, 'per_emitter_member', 3, 5)).toBe(3000);
    expect(scaleRelationBudget(1000, 'per_recipient_member', 3, 5)).toBe(5000);
    expect(scaleRelationBudget(1000, null, 3, 5)).toBe(1000);
    expect(scaleRelationBudget(1000, 'per_emitter_member', 0, 5)).toBeNull();
  });

  it('builds unambiguous deterministic accounting keys', () => {
    expect(financialScopeKey({ scope: 'per_relation', groupId: 'g:1', fromUid: 'ana', recipientUid: 'marta' }))
      .toBe('v1:g%3A1:per_relation:ana:marta');
    expect(financialScopeKey({ scope: 'per_gift', groupId: 'g1', giftId: 'wish/1' }))
      .toBe('v1:g1:per_gift:wish%2F1');
    expect(financialScopeKey({ scope: 'per_relation', groupId: 'g1', fromUid: 'ana' })).toBeNull();
  });

  it('validates group constraints against active unique participants only', () => {
    const participants = [{ uid: 'ana', active: true }, { uid: 'gone', active: false }, { uid: 'ana', active: true }];
    // A draw needs two people; gift pooling only exists outside one-to-one.
    const santa = calculateFinancialBalances({
      groupId: 'g1',
      settings: { ...DEFAULT_PRESETS.secret_santa, enableMoneyTracking: true },
      participants,
      gifts: [],
    });
    expect(santa.issues).toContain('too_few_members');
    const pooled = calculateFinancialBalances({
      groupId: 'g1',
      settings: { ...DEFAULT_PRESETS.custom, enableMoneyTracking: true, allowCollaborations: true, maxCollaboratorsPerGift: 2 },
      participants,
      gifts: [],
    });
    expect(pooled.issues).toContain('collaborators_exceed_members');
  });

  it('accumulates two bought gifts once and separates the reserved commitment', () => {
    const result = calculateFinancialBalances({
      groupId: 'g1',
      settings: {
        mode: 'custom', topology: 'directed', participantUnit: 'individual',
        accountingScope: 'per_relation', amountMode: 'fixed', giftCountMode: 'unlimited',
        giftCountUnit: null, subgroupMultiplier: null, splitMode: 'even', potTargetCents: null,
        activeParticipantCount: 2, maxGifts: null, minGifts: null, maxBudgetCents: 1000,
        minBudgetCents: 1000, budgetScope: 'gift', budgetMode: 'strict',
        maxSpendPerGiverCents: null, enableMoneyTracking: true, allowCollaborations: true,
        maxCollaboratorsPerGift: null, visibilityMode: 'visual', wishlistMode: 'flexible',
      },
      participants: ['ana', 'marta', 'luis'],
      relations: [{ fromUid: 'ana', recipientUid: 'marta' }],
      gifts: [
        { id: 'a', status: 'bought', priceCents: 500, recipientUid: 'marta', reservedByUid: 'ana', buyers: [{ uid: 'ana', amountCents: 250 }, { uid: 'luis', amountCents: 250 }] },
        { id: 'b', status: 'bought', priceCents: 500, recipientUid: 'marta', reservedByUid: 'ana', buyers: [{ uid: 'ana', amountCents: 500 }] },
        { id: 'c', status: 'reserved', priceCents: 100, recipientUid: 'marta', reservedByUid: 'ana', buyers: [{ uid: 'ana', amountCents: 100 }] },
      ],
    });

    expect(result.balances).toContainEqual(expect.objectContaining({
      scopeKey: 'v1:g1:per_relation:ana:marta',
      assignedCents: 1000,
      boughtCents: 1000,
      reservedCents: 100,
      realAvailableCents: 0,
      projectedAvailableCents: -100,
      exceeds: true,
    }));
    expect(result.issues).toEqual([]);
  });

  it('keeps per-gift limits independent while aggregating the secondary giver cap', () => {
    const result = calculateFinancialBalances({
      groupId: 'g1',
      settings: {
        ...DEFAULT_PRESETS.custom,
        enableMoneyTracking: true,
        accountingScope: 'per_gift',
        budgetScope: 'gift',
        maxBudgetCents: 500,
        maxSpendPerGiverCents: 700,
      },
      participants: ['ana', 'marta'],
      gifts: [
        { id: 'bought', status: 'bought', priceCents: 450, reservedByUid: 'ana', buyers: [{ uid: 'ana', amountCents: 450 }] },
        { id: 'reserved', status: 'reserved', priceCents: 300, reservedByUid: 'ana', buyers: [{ uid: 'ana', amountCents: 300 }] },
      ],
    });
    expect(result.balances).toContainEqual(expect.objectContaining({
      scopeKey: 'v1:g1:per_gift:bought', boughtCents: 450, realAvailableCents: 50,
    }));
    expect(result.balances).toContainEqual(expect.objectContaining({
      scopeKey: 'v1:g1:per_gift:reserved', reservedCents: 300, realAvailableCents: 500,
    }));
    expect(result.balances).toContainEqual(expect.objectContaining({
      scopeKey: 'v1:g1:giver_cap:ana', kind: 'giver_cap',
      boughtCents: 450, reservedCents: 300, projectedAvailableCents: -50, blocking: true,
    }));
  });

  it('moves each buyer share from reservation to bought exactly once and reverses with signed deltas', () => {
    const buyers = [
      { uid: 'ana', amountCents: 333 },
      { uid: 'luis', amountCents: null },
    ];
    const confirmed = ledgerDeltas({
      fromStatus: 'reserved', toStatus: 'bought',
      fromPriceCents: 1000, toPriceCents: 1000,
      fromBuyers: buyers, toBuyers: buyers,
    });
    expect(confirmed).toEqual([
      { buyerUid: 'ana', amountCents: 333, deltaBoughtCents: 333, deltaReservedCents: -333 },
      { buyerUid: 'luis', amountCents: 667, deltaBoughtCents: 667, deltaReservedCents: -667 },
    ]);
    expect(ledgerDeltas({
      fromStatus: 'bought', toStatus: 'reserved',
      fromPriceCents: 1000, toPriceCents: 1000,
      fromBuyers: buyers, toBuyers: buyers,
    })).toEqual(confirmed.map((entry) => ({
      ...entry,
      deltaBoughtCents: -entry.amountCents,
      deltaReservedCents: entry.amountCents,
    })));
  });
});
