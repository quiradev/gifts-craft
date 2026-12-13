import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRESETS,
  MAX_GIFTS_PER_GIVER,
  estimateBudget,
  isBudgetFlexible,
  normalizeSettings,
  validateSettings,
} from './settings';
import type { GroupSettings } from './settings';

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
