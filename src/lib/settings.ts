/** Rules engine primitives: presets, normalisation and validation. No UI copy here. */

export type GameMode = 'secret_santa' | 'all_to_all' | 'custom';
export type VisibilityMode = 'visual' | 'hidden';
export type WishlistMode = 'strict_list' | 'flexible' | 'free_ideas';
/**
 * What the amount in `maxBudgetCents` is measured against — the anchor of the money rule:
 *
 *  - `gift`      the price of one present (5 € per gift);
 *  - `person`    what one giver spends in total (15 € per giver);
 *  - `recipient` the pot for one person (50 € per recipient).
 *
 * They stop being interchangeable as soon as a group allows more than one gift per giver: a 5 €
 * per-gift limit with 3 gifts is a 15 € giver limit. That multiplier is why the gift count is
 * edited next to the anchor, and why `estimateBudget()` exists (docs/RULES-ENGINE.md §1.1).
 * `gift` and `person` are the two values groups stored before the third anchor existed.
 */
export type BudgetScope = 'gift' | 'person' | 'recipient';
/**
 * `flexible` is the default on purpose: before this field existed nothing blocked a
 * reservation, so making it strict by default would silently start refusing gifts that
 * groups used to allow. `strict` is an explicit tightening, chosen by the admin.
 */
export type BudgetMode = 'strict' | 'flexible';

export type GroupSettings = {
  mode: GameMode;
  maxGifts: number | null;
  minGifts: number | null;
  maxBudgetCents: number | null;
  minBudgetCents: number | null;
  budgetScope: BudgetScope;
  budgetMode: BudgetMode;
  /**
   * Optional brake on top of the anchor: a ceiling on what one giver spends in total, whatever
   * the per-gift or per-recipient rule allows. Null when the anchor is `person`, where it would
   * only repeat the anchor.
   */
  maxSpendPerGiverCents: number | null;
  enableMoneyTracking: boolean;
  allowCollaborations: boolean;
  maxCollaboratorsPerGift: number | null;
  visibilityMode: VisibilityMode;
  wishlistMode: WishlistMode;
};

export const DEFAULT_PRESETS: Record<GameMode, GroupSettings> = {
  secret_santa: {
    mode: 'secret_santa',
    maxGifts: 1,
    minGifts: 1,
    maxBudgetCents: null,
    minBudgetCents: null,
    // One present each: a per-giver amount and a per-gift amount are the same money here, and the
    // per-giver one is what people say out loud ("pon 15-20 €").
    budgetScope: 'person',
    budgetMode: 'flexible',
    maxSpendPerGiverCents: null,
    enableMoneyTracking: true,
    allowCollaborations: false,
    maxCollaboratorsPerGift: 1,
    visibilityMode: 'hidden',
    wishlistMode: 'flexible',
  },
  all_to_all: {
    mode: 'all_to_all',
    maxGifts: null,
    minGifts: null,
    maxBudgetCents: null,
    minBudgetCents: null,
    budgetScope: 'gift',
    budgetMode: 'flexible',
    maxSpendPerGiverCents: null,
    enableMoneyTracking: true,
    allowCollaborations: true,
    maxCollaboratorsPerGift: null,
    visibilityMode: 'visual',
    wishlistMode: 'flexible',
  },
  custom: {
    mode: 'custom',
    maxGifts: null,
    minGifts: null,
    maxBudgetCents: null,
    minBudgetCents: null,
    budgetScope: 'gift',
    budgetMode: 'flexible',
    maxSpendPerGiverCents: null,
    enableMoneyTracking: false,
    allowCollaborations: true,
    maxCollaboratorsPerGift: 2,
    visibilityMode: 'visual',
    wishlistMode: 'flexible',
  },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

const BUDGET_SCOPES: readonly BudgetScope[] = ['gift', 'person', 'recipient'];
/** Same ceiling `firestore.rules` enforces: a gift count outside it is refused on save. */
export const MAX_GIFTS_PER_GIVER = 50;
const MAX_CENTS = 100_000_000;

function normaliseCents(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return clamp(Math.round(value), 0, MAX_CENTS);
}

function normaliseGifts(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return clamp(Math.round(value), 0, MAX_GIFTS_PER_GIVER);
}

/** Makes illegal combinations unrepresentable instead of merely discouraged. */
export function normalizeSettings(input: Partial<GroupSettings>): GroupSettings {
  const base = DEFAULT_PRESETS[input.mode ?? 'custom'];
  const settings: GroupSettings = { ...base, ...input };

  // A group written before this setting existed has no `budgetMode`; it must keep behaving
  // as it did (nothing blocked), which is what `flexible` means.
  if (settings.budgetMode !== 'strict' && settings.budgetMode !== 'flexible') {
    settings.budgetMode = base.budgetMode;
  }
  // Same for the anchor: an unknown value (or none at all) falls back instead of flowing into
  // every screen as if it were one of the three.
  if (!BUDGET_SCOPES.includes(settings.budgetScope)) {
    settings.budgetScope = base.budgetScope;
  }
  if (!settings.enableMoneyTracking) {
    settings.maxBudgetCents = null;
    settings.minBudgetCents = null;
    settings.maxSpendPerGiverCents = null;
  }
  settings.maxBudgetCents = normaliseCents(settings.maxBudgetCents);
  settings.minBudgetCents = normaliseCents(settings.minBudgetCents);
  settings.maxSpendPerGiverCents = normaliseCents(settings.maxSpendPerGiverCents);
  // The brake would only repeat the anchor when the anchor is already the giver's total, and a
  // zero ceiling means "nobody may spend anything", which is not a rule a group can mean.
  if (settings.budgetScope === 'person' || settings.maxSpendPerGiverCents === 0) {
    settings.maxSpendPerGiverCents = null;
  }
  if (!settings.allowCollaborations) {
    settings.maxCollaboratorsPerGift = 1;
  } else if (settings.maxCollaboratorsPerGift !== null) {
    settings.maxCollaboratorsPerGift = clamp(Math.round(settings.maxCollaboratorsPerGift), 1, 20);
  }
  if (settings.mode === 'secret_santa') {
    settings.maxGifts = 1;
  }
  settings.maxGifts = normaliseGifts(settings.maxGifts);
  settings.minGifts = normaliseGifts(settings.minGifts);
  if (
    settings.maxBudgetCents !== null &&
    settings.minBudgetCents !== null &&
    settings.minBudgetCents > settings.maxBudgetCents
  ) {
    const swap = settings.minBudgetCents;
    settings.minBudgetCents = settings.maxBudgetCents;
    settings.maxBudgetCents = swap;
  }
  if (
    settings.maxGifts !== null &&
    settings.minGifts !== null &&
    settings.minGifts > settings.maxGifts
  ) {
    settings.minGifts = settings.maxGifts;
  }
  return settings;
}

/**
 * A soft ceiling is the rule unless the group chose `strict`. Reading it this way also keeps
 * groups stored before the field existed on their old behaviour (nothing blocked).
 */
export function isBudgetFlexible(settings: GroupSettings): boolean {
  return settings.budgetMode !== 'strict';
}

export type ValidationIssue = { code: string; detail?: Record<string, number> };
export function validateSettings(
  settings: GroupSettings,
  memberCount: number,
): { ok: boolean; issues: ValidationIssue[]; settings: GroupSettings } {
  const normalized = normalizeSettings(settings);
  const issues: ValidationIssue[] = [];

  if (normalized.mode === 'secret_santa' && memberCount < 2) {
    issues.push({ code: 'too_few_members', detail: { min: 2, current: memberCount } });
  }
  if (
    normalized.maxCollaboratorsPerGift !== null &&
    normalized.maxCollaboratorsPerGift > Math.max(memberCount - 1, 1)
  ) {
    issues.push({
      code: 'collaborators_exceed_members',
      detail: { max: Math.max(memberCount - 1, 1) },
    });
  }
  if (
    normalized.wishlistMode === 'strict_list' &&
    normalized.minGifts !== null &&
    normalized.minGifts > 0
  ) {
    issues.push({ code: 'strict_list_needs_own_wishes' });
  }

  // The brake against the anchor: two numbers that cannot both hold are worth saying out loud
  // before the group saves them, in the same red the simulator paints.
  const cap = normalized.maxSpendPerGiverCents;
  if (cap !== null && normalized.enableMoneyTracking) {
    const gifts = giftsPerGiver(normalized);
    if (normalized.minBudgetCents !== null && normalized.minBudgetCents * gifts > cap) {
      issues.push({
        code: 'cap_below_minimum',
        detail: { cap, needed: normalized.minBudgetCents * gifts, gifts },
      });
    }
    if (
      normalized.budgetScope === 'gift' &&
      normalized.maxBudgetCents !== null &&
      normalized.maxBudgetCents > cap
    ) {
      issues.push({ code: 'cap_below_gift', detail: { cap, max: normalized.maxBudgetCents } });
    }
  }

  return { ok: issues.length === 0, issues, settings: normalized };
}

/** How many presents one giver buys under these rules: the multiplier of every estimate. */
export function giftsPerGiver(settings: GroupSettings): number {
  if (settings.maxGifts === null) return 1;
  return Math.max(1, Math.round(settings.maxGifts));
}

export type BudgetEstimate = {
  scope: BudgetScope;
  giftsPerGiver: number;
  /** What one present may cost. Null when the group set no amount. */
  perGiftCents: number | null;
  /** What one recipient's pot may hold. Null unless the anchor is the recipient. */
  perRecipientCents: number | null;
  /** What one giver would spend with no brake. */
  perGiverCents: number | null;
  capCents: number | null;
  /** `perGiverCents` after the brake: what the group actually commits to. */
  effectivePerGiverCents: number | null;
  capped: boolean;
};

/**
 * The simulator behind the settings screen: the anchor in money, multiplied by the gift count.
 *
 * Pure, and it needs no participants: a 5 € gift limit with three gifts is 15 € for the giver
 * however many people are in the group. The amount used is the ceiling of the range
 * (`maxBudgetCents`, falling back to the minimum when only that one was set), because "how much
 * can this cost me" is the question the screen answers.
 */
export function estimateBudget(settings: GroupSettings): BudgetEstimate {
  const normalized = normalizeSettings(settings);
  const gifts = giftsPerGiver(normalized);
  const ceiling = normalized.maxBudgetCents ?? normalized.minBudgetCents;
  const cap = normalized.maxSpendPerGiverCents;

  let perGift: number | null = null;
  let perRecipient: number | null = null;
  let perGiver: number | null = null;

  if (ceiling !== null) {
    if (normalized.budgetScope === 'gift') {
      perGift = ceiling;
      perGiver = ceiling * gifts;
    } else if (normalized.budgetScope === 'recipient') {
      perRecipient = ceiling;
      perGift = ceiling;
      perGiver = ceiling * gifts;
    } else {
      perGiver = ceiling;
      perGift = Math.floor(ceiling / gifts);
    }
  }

  const effective = cap !== null && perGiver !== null ? Math.min(cap, perGiver) : perGiver;

  return {
    scope: normalized.budgetScope,
    giftsPerGiver: gifts,
    perGiftCents: perGift,
    perRecipientCents: perRecipient,
    perGiverCents: perGiver,
    capCents: cap,
    effectivePerGiverCents: effective,
    capped: cap !== null && perGiver !== null && cap < perGiver,
  };
}
