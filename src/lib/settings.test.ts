import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRESETS,
  GIFT_SYSTEMS,
  MAX_GIFTS_PER_GIVER,
  applyPreset,
  changeGiftSystem,
  estimateBudget,
  isBudgetFlexible,
  normalizeSettings,
  presetSystem,
  validateSettings,
} from './settings';
import type { GroupSettings } from './settings';

describe('financial schema v2 compatibility', () => {
  it.each([
    ['gift', 'per_gift'],
    ['person', 'per_giver'],
    ['recipient', 'per_recipient'],
  ] as const)('maps legacy budget scope %s to %s', (legacyScope, canonicalScope) => {
    const legacy = { ...DEFAULT_PRESETS.custom, budgetScope: legacyScope } as Partial<GroupSettings>;
    delete (legacy as Partial<GroupSettings>).accountingScope;
    expect(normalizeSettings(legacy).accountingScope).toBe(canonicalScope);
  });

  it('hydrates absent v2 dimensions from legacy limits rather than overriding their meaning', () => {
    const legacy = {
      ...DEFAULT_PRESETS.all_to_all,
      maxGifts: 3,
      minGifts: 2,
      maxBudgetCents: 500,
    } as Partial<GroupSettings>;
    delete legacy.topology;
    delete legacy.accountingScope;
    delete legacy.amountMode;
    delete legacy.giftCountMode;
    expect(normalizeSettings(legacy)).toMatchObject({
      topology: 'all_to_all', accountingScope: 'per_gift', amountMode: 'range', giftCountMode: 'range',
    });
  });

  it('provides birthday-pot and blind-bag presets with explicit topology', () => {
    expect(DEFAULT_PRESETS.birthday_pot).toMatchObject({
      topology: 'many_to_one', accountingScope: 'per_recipient', amountMode: 'equal_pot', splitMode: 'even',
    });
    expect(DEFAULT_PRESETS.blind_bag).toMatchObject({ topology: 'unassigned', amountMode: 'open' });
  });

  it.each([
    [{ topology: 'unassigned', accountingScope: 'per_recipient' }, 'unassigned_scope_incompatible'],
    [{ topology: 'many_to_one', accountingScope: 'per_relation' }, 'many_to_one_scope_incompatible'],
    [{ participantUnit: 'individual', accountingScope: 'per_relation_fixed' }, 'fixed_relation_requires_subgroups'],
    [{ participantUnit: 'individual', subgroupMultiplier: 'per_emitter_member' }, 'subgroup_options_require_subgroups'],
    [{ amountMode: 'fixed', enableMoneyTracking: true, minBudgetCents: 500, maxBudgetCents: 600 }, 'fixed_amount_requires_equal_bounds'],
    [{ amountMode: 'equal_pot', accountingScope: 'per_giver' }, 'equal_pot_requires_recipient_scope'],
    [{ giftCountMode: 'exact', minGifts: 2, maxGifts: 3 }, 'exact_gift_count_requires_equal_bounds'],
  ] as const)('rejects incompatible financial configuration %#', (overrides, issue) => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.custom, ...overrides });
    expect(validateSettings(settings, 4).issues.map(({ code }) => code)).toContain(issue);
  });
  it.each([0, -1, 1.5, 101])('rejects invalid active participant count %s before normalization', (count) => {
    const settings = { ...DEFAULT_PRESETS.custom, activeParticipantCount: count };
    expect(validateSettings(settings, 4).issues.map(({ code }) => code)).toContain('active_participant_count_invalid');
  });
});

describe('gift systems and presets', () => {
  it('maps every preset to the system it fixes', () => {
    expect(presetSystem('secret_santa')).toBe('one_to_one');
    expect(presetSystem('all_to_all')).toBe('all_to_all');
    expect(presetSystem('birthday_pot')).toBe('many_to_one');
    expect(presetSystem('blind_bag')).toBe('unassigned');
    expect(presetSystem('custom')).toBe('directed');
    expect(GIFT_SYSTEMS).toContain(presetSystem('secret_santa'));
  });

  it('a preset brings its structure and keeps the amounts already typed', () => {
    const current = { ...DEFAULT_PRESETS.all_to_all, minBudgetCents: 1500, maxBudgetCents: 2500 };
    const next = applyPreset(current, 'secret_santa');
    expect(next).toMatchObject({
      mode: 'secret_santa',
      topology: 'one_to_one',
      maxGifts: 1,
      allowCollaborations: false,
      enableCoordination: false,
      minBudgetCents: 1500,
      maxBudgetCents: 2500,
    });
  });

  it('choosing another gift system turns the preset into Custom', () => {
    const santa = applyPreset(DEFAULT_PRESETS.all_to_all, 'secret_santa');
    const next = changeGiftSystem(santa, 'all_to_all');
    expect(next.mode).toBe('custom');
    expect(next.topology).toBe('all_to_all');
    expect(next.allowCollaborations).toBe(true);
    expect(next.maxBudgetCents).toBe(santa.maxBudgetCents);
  });

  it('one-to-one without collective gifts offers no pooling and no coordination room', () => {
    const stored = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      enableCoordination: true,
      allowSecretAliases: true,
    });
    expect(stored.allowCollaborations).toBe(false);
    expect(stored.participantUnit).toBe('individual');
    expect(stored.enableCoordination).toBe(false);
    expect(stored.allowSecretAliases).toBe(false);
    expect(stored.maxGifts).toBe(1);
  });

  it('one-to-one with collective gifts is the team draw: subgroup unit, pooling and room', () => {
    const team = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      allowCollaborations: true,
      enableCoordination: true,
      maxCollaboratorsPerGift: 1,
    });
    expect(team.allowCollaborations).toBe(true);
    expect(team.participantUnit).toBe('subgroup');
    expect(team.enableCoordination).toBe(true);
    expect(team.maxCollaboratorsPerGift).toBeNull();
    expect(team.maxGifts).toBeNull();

    const sameInCustom = normalizeSettings({
      ...DEFAULT_PRESETS.custom,
      topology: 'one_to_one',
      allowCollaborations: true,
    });
    expect(sameInCustom.participantUnit).toBe('subgroup');
  });

  it('the other systems keep gift pooling', () => {
    const pooled = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, allowCollaborations: true });
    expect(pooled.allowCollaborations).toBe(true);
    expect(pooled.enableCoordination).toBe(true);
  });

  it('team gift mode only exists in the team draw', () => {
    const team = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      allowCollaborations: true,
      teamGiftMode: 'collective',
    });
    expect(team.teamGiftMode).toBe('collective');
    const plain = normalizeSettings({ ...DEFAULT_PRESETS.secret_santa, teamGiftMode: 'collective' });
    expect(plain.teamGiftMode).toBe('per_member');
    const bogus = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      allowCollaborations: true,
      teamGiftMode: 'whatever' as never,
    });
    expect(bogus.teamGiftMode).toBe('per_member');
  });
});

describe('budget mode', () => {
  it('defaults to flexible so groups created before the setting keep not being blocked', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, budgetMode: undefined });
    expect(settings.budgetMode).toBe('flexible');
    expect(isBudgetFlexible(settings)).toBe(true);
  });

  it('keeps a group that chose a hard limit strict', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, budgetMode: 'strict' });
    expect(settings.budgetMode).toBe('strict');
    expect(isBudgetFlexible(settings)).toBe(false);
  });

  it('drops the range when money tracking is off, whatever the flexibility', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: false,
      budgetMode: 'strict',
      minBudgetCents: 1000,
      maxBudgetCents: 5000,
    });
    expect(settings.minBudgetCents).toBeNull();
    expect(settings.maxBudgetCents).toBeNull();
    expect(settings.budgetMode).toBe('strict');
  });

  it('keeps every preset a complete set of rules', () => {
    for (const preset of Object.values(DEFAULT_PRESETS)) {
      const normalized = normalizeSettings(preset);
      expect(Object.values(normalized)).not.toContain(undefined);
    }
  });
});

describe('budget anchors', () => {
  it('keeps an anchor the group chose', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, budgetScope: 'recipient' });
    expect(settings.budgetScope).toBe('recipient');
  });

  it('falls back to the preset when a stored anchor is not one of the three', () => {
    const stored = { ...DEFAULT_PRESETS.all_to_all, budgetScope: 'santa' } as unknown as Partial<GroupSettings>;
    expect(normalizeSettings(stored).budgetScope).toBe('gift');
  });

  it('drops the brake when the anchor is already the giver total', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'person',
      maxSpendPerGiverCents: 1200,
    });
    expect(settings.maxSpendPerGiverCents).toBeNull();
  });

  it('drops the brake with money off', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: false,
      budgetScope: 'gift',
      maxSpendPerGiverCents: 1200,
    });
    expect(settings.maxSpendPerGiverCents).toBeNull();
  });

  it('clamps a gift count to what the rules accept', () => {
    const settings = normalizeSettings({ ...DEFAULT_PRESETS.custom, maxGifts: 99 });
    expect(settings.maxGifts).toBe(MAX_GIFTS_PER_GIVER);
  });

  it('keeps a strict range with the per-gift minimum under a workable brake', () => {
    const { issues } = validateSettings(
      {
        ...DEFAULT_PRESETS.custom,
        enableMoneyTracking: true,
        budgetScope: 'gift',
        maxBudgetCents: 500,
        minBudgetCents: 300,
        maxGifts: 3,
        maxSpendPerGiverCents: 1500,
      },
      4,
    );
    expect(issues.map((issue) => issue.code)).not.toContain('cap_below_minimum');
    expect(issues.map((issue) => issue.code)).not.toContain('cap_below_gift');
  });

  it('flags a brake that cannot hold the minimum for the gifts it demands', () => {
    const { issues } = validateSettings(
      {
        ...DEFAULT_PRESETS.custom,
        enableMoneyTracking: true,
        budgetScope: 'gift',
        minBudgetCents: 500,
        maxBudgetCents: 1000,
        maxGifts: 3,
        maxSpendPerGiverCents: 1200,
      },
      4,
    );
    const issue = issues.find((entry) => entry.code === 'cap_below_minimum');
    expect(issue?.detail).toMatchObject({ cap: 1200, needed: 1500, gifts: 3 });
  });

  it('flags a brake below the price of a single gift', () => {
    const { issues } = validateSettings(
      {
        ...DEFAULT_PRESETS.custom,
        enableMoneyTracking: true,
        budgetScope: 'gift',
        maxBudgetCents: 2000,
        maxSpendPerGiverCents: 1500,
      },
      4,
    );
    expect(issues.map((entry) => entry.code)).toContain('cap_below_gift');
  });
});

describe('estimateBudget', () => {
  it('turns a per-gift limit into a per-giver spend with the gift multiplier', () => {
    const estimate = estimateBudget({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'gift',
      maxBudgetCents: 500,
      maxGifts: 3,
    });
    expect(estimate.perGiftCents).toBe(500);
    expect(estimate.perGiverCents).toBe(1500);
    expect(estimate.effectivePerGiverCents).toBe(1500);
    expect(estimate.capped).toBe(false);
  });

  it('holds each giver at the brake and says so', () => {
    const estimate = estimateBudget({
      ...DEFAULT_PRESETS.custom,
      enableMoneyTracking: true,
      budgetScope: 'gift',
      maxBudgetCents: 500,
      maxGifts: 3,
      maxSpendPerGiverCents: 1200,
    });
    expect(estimate.perGiverCents).toBe(1500);
    expect(estimate.effectivePerGiverCents).toBe(1200);
    expect(estimate.capped).toBe(true);
  });

  it('splits a per-giver amount across the gifts it pays for', () => {
    const estimate = estimateBudget({
      ...DEFAULT_PRESETS.custom,
      enableMoneyTracking: true,
      budgetScope: 'person',
      maxBudgetCents: 1500,
      maxGifts: 3,
    });
    expect(estimate.perGiverCents).toBe(1500);
    expect(estimate.perGiftCents).toBe(500);
  });

  it('reads a recipient pot as the price of their gift and multiplies it', () => {
    const estimate = estimateBudget({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'recipient',
      maxBudgetCents: 6000,
      maxGifts: 2,
    });
    expect(estimate.perRecipientCents).toBe(6000);
    expect(estimate.perGiverCents).toBe(12000);
  });

  it('says nothing when the group set no amount', () => {
    const estimate = estimateBudget({
      ...DEFAULT_PRESETS.all_to_all,
      enableMoneyTracking: true,
      budgetScope: 'gift',
      maxBudgetCents: null,
      minBudgetCents: null,
    });
    expect(estimate.perGiverCents).toBeNull();
    expect(estimate.perGiftCents).toBeNull();
  });
});
