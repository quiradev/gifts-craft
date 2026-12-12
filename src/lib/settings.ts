/** Rules engine primitives: presets, normalisation and validation. No UI copy here. */

export type GameMode = 'secret_santa' | 'all_to_all' | 'custom';
export type VisibilityMode = 'visual' | 'hidden';
export type WishlistMode = 'strict_list' | 'flexible' | 'free_ideas';
export type BudgetScope = 'gift' | 'person';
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
    budgetScope: 'gift',
    budgetMode: 'flexible',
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

/** Makes illegal combinations unrepresentable instead of merely discouraged. */
export function normalizeSettings(input: Partial<GroupSettings>): GroupSettings {
  const base = DEFAULT_PRESETS[input.mode ?? 'custom'];
  const settings: GroupSettings = { ...base, ...input };

  // A group written before this setting existed has no `budgetMode`; it must keep behaving
  // as it did (nothing blocked), which is what `flexible` means.
  if (settings.budgetMode !== 'strict' && settings.budgetMode !== 'flexible') {
    settings.budgetMode = base.budgetMode;
  }
  if (!settings.enableMoneyTracking) {
    settings.maxBudgetCents = null;
    settings.minBudgetCents = null;
  }
  if (!settings.allowCollaborations) {
    settings.maxCollaboratorsPerGift = 1;
  } else if (settings.maxCollaboratorsPerGift !== null) {
    settings.maxCollaboratorsPerGift = clamp(Math.round(settings.maxCollaboratorsPerGift), 1, 20);
  }
  if (settings.mode === 'secret_santa') {
    settings.maxGifts = 1;
  }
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

  return { ok: issues.length === 0, issues, settings: normalized };
}
