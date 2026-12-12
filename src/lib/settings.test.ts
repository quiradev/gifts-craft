import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESETS, isBudgetFlexible, normalizeSettings } from './settings';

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
