import type { AccountingScope, GroupSettings, SubgroupMultiplier } from './settings';
import { normalizeSettings, validateSettings } from './settings';

/** Deterministic equal allocation: the first `remainder` slots receive one extra cent. */
export function splitEvenly(totalCents: number, slots: number): number[] {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0 || !Number.isSafeInteger(slots) || slots < 1 || slots > 100_000) {
    return [];
  }
  const base = Math.floor(totalCents / slots);
  const remainder = totalCents % slots;
  return Array.from({ length: slots }, (_, index) => base + (index < remainder ? 1 : 0));
}

/** Stable uid ordering makes the recipient of residual cents reproducible across clients. */
export function splitEvenlyByUid(totalCents: number, participantUids: string[]): Record<string, number> {
  const sorted = [...participantUids].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  if (sorted.length === 0 || sorted.some((uid) => uid.length === 0) || new Set(sorted).size !== sorted.length) {
    return {};
  }
  const shares = splitEvenly(totalCents, sorted.length);
  return shares.length === 0 ? {} : Object.fromEntries(sorted.map((uid, index) => [uid, shares[index]!])) as Record<string, number>;
}

/**
 * What each row owes once the real total is known.
 *
 * A share is a *plan*: ten euros each for a present expected to cost thirty. When the ticket says
 * twenty-four, the plan is wrong and every row keeps a promise the purchase did not make — which is
 * why the quota stayed eaten after a cheaper purchase. This spreads `totalCents` over the rows that
 * already exist:
 *
 *   - all amounts known and summing above zero → **in proportion** to what each one planned, in
 *     integer cents (largest-remainder, ties by index), so one row's rounding never lands on another;
 *   - otherwise (a row with no amount, or everybody at zero) → **even**, which is the fair guess
 *     when there never was a plan.
 *
 * The sum is always exactly `totalCents`. No rows means no shares, and a malformed total gives
 * nothing rather than a guess.
 */
export function rescaleShares(totalCents: number, amounts: readonly (number | null)[]): number[] {
  if (amounts.length === 0) return [];
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) return [];
  const known = amounts.map((amount) =>
    Number.isSafeInteger(amount) && (amount as number) >= 0 ? (amount as number) : null,
  );
  const planned = known.reduce<number>((sum, amount) => sum + (amount ?? 0), 0);
  if (known.some((amount) => amount === null) || planned === 0) {
    return splitEvenly(totalCents, amounts.length);
  }
  const raw = known.map((amount) => Math.floor(((amount as number) * totalCents) / planned));
  let leftOver = totalCents - raw.reduce((sum, cents) => sum + cents, 0);
  const order = known
    .map((amount, index) => ({ index, remainder: ((amount as number) * totalCents) % planned }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  const shares = [...raw];
  for (const { index } of order) {
    if (leftOver <= 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    leftOver -= 1;
  }
  // The leftover can only survive a rounding corner; the last row takes it so the total holds.
  if (leftOver > 0) shares[shares.length - 1] = (shares[shares.length - 1] ?? 0) + leftOver;
  return shares;
}

/** Apply an N→M multiplier to a relationship's base amount without using floating point. */
export function scaleRelationBudget(
  baseCents: number,
  multiplier: SubgroupMultiplier | null,
  emitterMemberCount: number,
  recipientMemberCount: number,
): number | null {
  if (!Number.isSafeInteger(baseCents) || baseCents < 0) return null;
  if (multiplier === null) return baseCents;
  const count = multiplier === 'per_emitter_member' ? emitterMemberCount : recipientMemberCount;
  if (!Number.isSafeInteger(count) || count < 1) return null;
  const scaled = baseCents * count;
  return Number.isSafeInteger(scaled) ? scaled : null;
}

export type FinancialScopeKeyInput = {
  scope: AccountingScope;
  groupId: string;
  giftId?: string;
  fromUid?: string;
  recipientUid?: string;
  fromUnitId?: string;
  toUnitId?: string;
};

/** A versioned, deterministic key; URI-escaping keeps separators in ids unambiguous. */
export function financialScopeKey(input: FinancialScopeKeyInput): string | null {
  if (!input.groupId) return null;
  const encode = (part: string | undefined) => part ? encodeURIComponent(part) : null;
  const group = encode(input.groupId);
  let parts: string[];
  switch (input.scope) {
    case 'per_gift': {
      const gift = encode(input.giftId);
      if (!gift) return null;
      parts = [input.scope, gift];
      break;
    }
    case 'per_giver': {
      const giver = encode(input.fromUid);
      if (!giver) return null;
      parts = [input.scope, giver];
      break;
    }
    case 'per_recipient': {
      const recipient = encode(input.recipientUid);
      if (!recipient) return null;
      parts = [input.scope, recipient];
      break;
    }
    case 'per_relation': {
      const giver = encode(input.fromUid);
      const recipient = encode(input.recipientUid);
      if (!giver || !recipient) return null;
      parts = [input.scope, giver, recipient];
      break;
    }
    case 'per_relation_fixed': {
      const from = encode(input.fromUnitId);
      const to = encode(input.toUnitId);
      if (!from || !to) return null;
      parts = [input.scope, from, to];
      break;
    }
  }
  return `v1:${group}:${parts.join(':')}`;
}

export type FinancialParticipant = { uid: string; active?: boolean };
export type FinancialSubgroup = {
  id: string;
  memberUids: string[];
  spendMode: 'even' | 'wallet';
};
export type FinancialRelation = {
  fromUid?: string;
  recipientUid?: string;
  fromUnitId?: string;
  toUnitId?: string;
};
export type FinancialGift = {
  id: string;
  status: 'available' | 'reserved' | 'bought';
  priceCents: number | null;
  recipientUid?: string | null;
  reservedByUid?: string | null;
  buyers?: Array<{ uid: string; amountCents: number | null }>;
  fromUnitId?: string | null;
  toUnitId?: string | null;
};
export type FinancialBalance = {
  scopeKey: string;
  scope: AccountingScope;
  kind: 'scope' | 'giver_cap';
  giftId?: string;
  fromUid?: string;
  recipientUid?: string;
  fromUnitId?: string;
  toUnitId?: string;
  assignedCents: number | null;
  boughtCents: number;
  reservedCents: number;
  realAvailableCents: number | null;
  projectedAvailableCents: number | null;
  exceeds: boolean;
  blocking: boolean;
};

export function calculateFinancialBalances(input: {
  groupId: string;
  settings: Partial<GroupSettings>;
  participants: Array<string | FinancialParticipant>;
  relations?: FinancialRelation[];
  subgroups?: FinancialSubgroup[];
  gifts: FinancialGift[];
  contributorUids?: string[];
}): { settings: GroupSettings; balances: FinancialBalance[]; equalPotSharesCents: Record<string, number>; issues: string[] } {
  const settings = normalizeSettings(input.settings);
  const issues: string[] = [];
  const rawCount = input.settings.activeParticipantCount;
  if (rawCount !== null && rawCount !== undefined &&
      (!Number.isSafeInteger(rawCount) || rawCount < 1 || rawCount > 100)) {
    issues.push('active_participant_count_invalid');
  }
  if (!input.groupId) issues.push('group_id_missing');

  const participantUids = new Set<string>();
  for (const entry of input.participants) {
    const participant = typeof entry === 'string' ? { uid: entry, active: true } : entry;
    if (participant.active === false) continue;
    if (!participant.uid || participantUids.has(participant.uid)) {
      issues.push('duplicate_or_empty_participant');
      continue;
    }
    participantUids.add(participant.uid);
  }
  issues.push(...validateSettings(settings, participantUids.size).issues.map((issue) => issue.code));

  const subgroupById = new Map<string, FinancialSubgroup>();
  const subgroupByMember = new Map<string, string>();
  for (const subgroup of input.subgroups ?? []) {
    if (!subgroup.id || subgroupById.has(subgroup.id)) {
      issues.push('duplicate_or_empty_subgroup');
      continue;
    }
    subgroupById.set(subgroup.id, subgroup);
    for (const uid of subgroup.memberUids) {
      if (!participantUids.has(uid) || subgroupByMember.has(uid)) {
        issues.push('invalid_subgroup_membership');
        continue;
      }
      subgroupByMember.set(uid, subgroup.id);
    }
  }

  const baseCents = settings.accountingScope === 'per_recipient' && settings.amountMode === 'equal_pot'
    ? settings.potTargetCents
    : settings.maxBudgetCents ?? (settings.accountingScope === 'per_recipient' ? settings.potTargetCents : null);
  const balances = new Map<string, FinancialBalance>();
  const ensure = (
    scope: AccountingScope,
    keyInput: FinancialScopeKeyInput,
    refs: Pick<FinancialBalance, 'giftId' | 'fromUid' | 'recipientUid' | 'fromUnitId' | 'toUnitId'>,
    assignedCents: number | null,
    kind: FinancialBalance['kind'] = 'scope',
  ) => {
    const scopeKey = kind === 'giver_cap'
      ? `v1:${encodeURIComponent(input.groupId)}:giver_cap:${encodeURIComponent(refs.fromUid ?? '')}`
      : financialScopeKey(keyInput);
    if (!scopeKey) {
      issues.push('invalid_scope_key');
      return null;
    }
    const mapKey = `${kind}:${scopeKey}`;
    let balance = balances.get(mapKey);
    if (!balance) {
      balance = {
        scopeKey, scope, kind, ...refs, assignedCents,
        boughtCents: 0, reservedCents: 0,
        realAvailableCents: null, projectedAvailableCents: null,
        exceeds: false, blocking: false,
      };
      balances.set(mapKey, balance);
    }
    return balance;
  };

  const relations = [...(input.relations ?? [])];
  if (settings.topology === 'all_to_all' && settings.accountingScope === 'per_relation') {
    const members = [...participantUids].sort();
    for (const fromUid of members) for (const recipientUid of members) {
      if (fromUid !== recipientUid) relations.push({ fromUid, recipientUid });
    }
  }

  const relationForGift = (gift: FinancialGift): FinancialRelation => ({
    fromUid: gift.reservedByUid ?? undefined,
    recipientUid: gift.recipientUid ?? undefined,
    fromUnitId: gift.fromUnitId ?? undefined,
    toUnitId: gift.toUnitId ?? undefined,
  });

  const addRelationBalance = (relation: FinancialRelation) => {
    const scope: AccountingScope = settings.accountingScope;
    if (scope === 'per_relation') {
      if (!relation.fromUid || !relation.recipientUid) return null;
      return ensure(scope, { scope, groupId: input.groupId, fromUid: relation.fromUid, recipientUid: relation.recipientUid }, relation, baseCents);
    }
    if (scope === 'per_relation_fixed') {
      const fromUnitId = relation.fromUnitId ?? relation.fromUid;
      const toUnitId = relation.toUnitId ?? relation.recipientUid;
      if (!fromUnitId || !toUnitId) return null;
      const fromGroup = subgroupById.get(fromUnitId);
      const toGroup = subgroupById.get(toUnitId);
      const multiplier = fromGroup?.spendMode === 'wallet' || toGroup?.spendMode === 'wallet'
        ? null
        : settings.subgroupMultiplier;
      const assigned = baseCents === null ? null : scaleRelationBudget(
        baseCents,
        multiplier,
        fromGroup?.memberUids.length ?? 1,
        toGroup?.memberUids.length ?? 1,
      );
      if (baseCents !== null && assigned === null) issues.push('invalid_subgroup_multiplier');
      return ensure(scope, { scope, groupId: input.groupId, fromUnitId, toUnitId }, { fromUnitId, toUnitId }, assigned);
    }
    return null;
  };

  if (settings.enableMoneyTracking) {
    if (settings.accountingScope === 'per_gift') {
      for (const gift of input.gifts) {
        ensure('per_gift', { scope: 'per_gift', groupId: input.groupId, giftId: gift.id }, { giftId: gift.id }, settings.maxBudgetCents);
      }
    } else if (settings.accountingScope === 'per_giver') {
      for (const uid of participantUids) {
        ensure('per_giver', { scope: 'per_giver', groupId: input.groupId, fromUid: uid }, { fromUid: uid }, settings.maxBudgetCents);
      }
    } else if (settings.accountingScope === 'per_recipient') {
      const recipients = new Set([...participantUids, ...input.gifts.flatMap((gift) => gift.recipientUid ? [gift.recipientUid] : [])]);
      for (const uid of recipients) {
        ensure('per_recipient', { scope: 'per_recipient', groupId: input.groupId, recipientUid: uid }, { recipientUid: uid }, baseCents);
      }
    } else {
      for (const relation of relations) addRelationBalance(relation);
      for (const gift of input.gifts) addRelationBalance(relationForGift(gift));
    }
  }

  const giftAmount = (gift: FinancialGift): number => {
    const value = gift.priceCents;
    if (value !== null) {
      if (!Number.isSafeInteger(value) || value < 0) {
        issues.push(`invalid_price:${gift.id}`);
        return 0;
      }
      return value;
    }
    return (gift.buyers ?? []).reduce((total, buyer) => {
      if (buyer.amountCents === null) return total;
      if (!Number.isSafeInteger(buyer.amountCents) || buyer.amountCents < 0) {
        issues.push(`invalid_contribution:${gift.id}:${buyer.uid}`);
        return total;
      }
      return total + buyer.amountCents;
    }, 0);
  };
  const buyerAmounts = (gift: FinancialGift): Map<string, number> => {
    const buyers = gift.buyers ?? [];
    const seen = new Set<string>();
    for (const buyer of buyers) {
      if (!buyer.uid || seen.has(buyer.uid)) issues.push(`duplicate_or_empty_buyer:${gift.id}`);
      if (buyer.uid && !participantUids.has(buyer.uid)) issues.push(`non_member_buyer:${gift.id}:${buyer.uid}`);
      seen.add(buyer.uid);
      if (buyer.amountCents !== null && (!Number.isSafeInteger(buyer.amountCents) || buyer.amountCents < 0)) {
        issues.push(`invalid_contribution:${gift.id}:${buyer.uid}`);
      }
    }
    const missing = buyers.filter((buyer) => buyer.amountCents === null);
    const explicit = buyers.reduce((sum, buyer) => sum + (buyer.amountCents !== null && Number.isSafeInteger(buyer.amountCents) && buyer.amountCents >= 0 ? buyer.amountCents : 0), 0);
    const fallback = splitEvenlyByUid(Math.max(0, giftAmount(gift) - explicit), missing.map((buyer) => buyer.uid));
    return new Map(buyers.map((buyer) => [buyer.uid, buyer.amountCents === null
      ? (fallback[buyer.uid] ?? 0)
      : Number.isSafeInteger(buyer.amountCents) && buyer.amountCents >= 0 ? buyer.amountCents : 0]));
  };

  for (const gift of input.gifts) {
    if (!gift.id) {
      issues.push('empty_gift_id');
      continue;
    }
    if (gift.status !== 'available' && gift.status !== 'reserved' && gift.status !== 'bought') {
      issues.push(`invalid_status:${gift.id}`);
      continue;
    }
    if (gift.status === 'available') continue;
    const amount = giftAmount(gift);
    const shares = buyerAmounts(gift);
    const add = (balance: FinancialBalance | null, cents: number) => {
      if (!balance) return;
      if (gift.status === 'bought') balance.boughtCents += cents;
      else balance.reservedCents += cents;
    };

    switch (settings.accountingScope) {
      case 'per_gift':
        add(ensure('per_gift', { scope: 'per_gift', groupId: input.groupId, giftId: gift.id }, { giftId: gift.id }, settings.maxBudgetCents), amount);
        break;
      case 'per_giver':
        for (const [uid, cents] of shares) {
          add(ensure('per_giver', { scope: 'per_giver', groupId: input.groupId, fromUid: uid }, { fromUid: uid }, settings.maxBudgetCents), cents);
        }
        break;
      case 'per_recipient':
        if (!gift.recipientUid) issues.push(`missing_recipient:${gift.id}`);
        else add(ensure('per_recipient', { scope: 'per_recipient', groupId: input.groupId, recipientUid: gift.recipientUid }, { recipientUid: gift.recipientUid }, baseCents), amount);
        break;
      case 'per_relation':
      case 'per_relation_fixed':
        add(addRelationBalance(relationForGift(gift)), amount);
        break;
    }

    if (settings.maxSpendPerGiverCents !== null) {
      for (const [uid, cents] of shares) {
        const cap = ensure('per_giver', { scope: 'per_giver', groupId: input.groupId, fromUid: uid }, { fromUid: uid }, settings.maxSpendPerGiverCents, 'giver_cap');
        add(cap, cents);
      }
    }
  }

  if (settings.maxSpendPerGiverCents !== null) {
    for (const uid of participantUids) {
      ensure('per_giver', { scope: 'per_giver', groupId: input.groupId, fromUid: uid }, { fromUid: uid }, settings.maxSpendPerGiverCents, 'giver_cap');
    }
  }

  const strict = settings.budgetMode === 'strict';
  for (const balance of balances.values()) {
    balance.realAvailableCents = balance.assignedCents === null ? null : balance.assignedCents - balance.boughtCents;
    balance.projectedAvailableCents = balance.assignedCents === null
      ? null
      : balance.assignedCents - balance.boughtCents - balance.reservedCents;
    balance.exceeds = balance.projectedAvailableCents !== null && balance.projectedAvailableCents < 0;
    balance.blocking = balance.exceeds && (balance.kind === 'giver_cap' || strict);
  }

  const contributors = input.contributorUids ?? [...participantUids];
  const equalPotSharesCents = settings.amountMode === 'equal_pot' && settings.potTargetCents !== null
    ? splitEvenlyByUid(settings.potTargetCents, contributors)
    : {};
  if (settings.amountMode === 'equal_pot' && settings.potTargetCents !== null && Object.keys(equalPotSharesCents).length === 0) {
    issues.push('equal_pot_requires_active_participants');
  }

  return { settings, balances: [...balances.values()], equalPotSharesCents, issues: [...new Set(issues)] };
}

export type LedgerBuyer = { uid: string; amountCents: number | null };
export type LedgerDelta = {
  buyerUid: string;
  amountCents: number;
  deltaBoughtCents: number;
  deltaReservedCents: number;
};

function exactBuyerShares(priceCents: number | null, buyers: LedgerBuyer[]): Map<string, number> {
  const explicit = buyers.reduce((sum, buyer) => sum + (
    buyer.amountCents !== null && Number.isSafeInteger(buyer.amountCents) && buyer.amountCents >= 0
      ? buyer.amountCents
      : 0
  ), 0);
  const validPrice = priceCents !== null && Number.isSafeInteger(priceCents) && priceCents >= 0
    ? priceCents
    : explicit;
  const missing = buyers.filter((buyer) => buyer.amountCents === null);
  const fallback = splitEvenlyByUid(Math.max(0, validPrice - explicit), missing.map((buyer) => buyer.uid));
  return new Map(buyers.map((buyer) => [buyer.uid, buyer.amountCents === null
    ? (fallback[buyer.uid] ?? 0)
    : Number.isSafeInteger(buyer.amountCents) && buyer.amountCents >= 0 ? buyer.amountCents : 0]));
}

/** Signed, per-buyer cache deltas for one atomic financial state transition. */
export function ledgerDeltas(input: {
  fromStatus: FinancialGift['status'];
  toStatus: FinancialGift['status'];
  fromPriceCents: number | null;
  toPriceCents: number | null;
  fromBuyers: LedgerBuyer[];
  toBuyers: LedgerBuyer[];
}): LedgerDelta[] {
  const before = exactBuyerShares(input.fromPriceCents, input.fromBuyers);
  const after = exactBuyerShares(input.toPriceCents, input.toBuyers);
  const uids = [...new Set([...before.keys(), ...after.keys()])];
  const boughtBefore = input.fromStatus === 'bought';
  const reservedBefore = input.fromStatus === 'reserved';
  const boughtAfter = input.toStatus === 'bought';
  const reservedAfter = input.toStatus === 'reserved';
  return uids.map((buyerUid) => {
    const oldAmount = before.get(buyerUid) ?? 0;
    const newAmount = after.get(buyerUid) ?? 0;
    return {
      buyerUid,
      amountCents: Math.max(oldAmount, newAmount),
      deltaBoughtCents: (boughtAfter ? newAmount : 0) - (boughtBefore ? oldAmount : 0),
      deltaReservedCents: (reservedAfter ? newAmount : 0) - (reservedBefore ? oldAmount : 0),
    };
  });
}
