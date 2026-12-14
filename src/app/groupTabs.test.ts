import { describe, expect, it } from 'vitest';
import { resolveTab, visibleTabs } from './groupTabs';
import { DEFAULT_PRESETS, normalizeSettings } from '../lib/settings';

const allToAll = normalizeSettings(DEFAULT_PRESETS.all_to_all);
const secretSanta = normalizeSettings(DEFAULT_PRESETS.secret_santa);
const custom = normalizeSettings(DEFAULT_PRESETS.custom);

describe('group tabs', () => {
  it('hides the draw when everybody gives to everybody', () => {
    expect(visibleTabs(allToAll).includes('draw')).toBe(false);
    expect(visibleTabs(allToAll)).toContain('members');
  });

  it('keeps the draw for a cycle', () => {
    expect(visibleTabs(secretSanta)).toContain('draw');
  });

  it('hides the draw for a custom group with nothing to pair', () => {
    // The owner who tunes a budget instead of picking the preset lands here: `custom` on
    // paper, "todos a todos" in practice — no per-person count, no veto list, no draw.
    expect(visibleTabs(custom).includes('draw')).toBe(false);
    expect(visibleTabs(custom)).toContain('members');
  });

  it('keeps the draw for a custom group as soon as a pairing can exist', () => {
    expect(visibleTabs(normalizeSettings({ ...custom, maxGifts: 1 }))).toContain('draw');
    expect(visibleTabs(normalizeSettings({ ...custom, minGifts: 1 }))).toContain('draw');
    expect(visibleTabs(custom, 2)).toContain('draw');
  });

  it('never puts settings in the bar: it lives behind the gear', () => {
    expect(visibleTabs(allToAll).includes('settings')).toBe(false);
    expect(visibleTabs(secretSanta).includes('settings')).toBe(false);
  });

  it('offers expenses only while money tracking is enabled', () => {
    const tracked = normalizeSettings({ ...custom, enableMoneyTracking: true });
    const untracked = normalizeSettings({ ...custom, enableMoneyTracking: false });
    expect(visibleTabs(tracked)).toContain('expenses');
    expect(visibleTabs(untracked).includes('expenses')).toBe(false);
    expect(resolveTab('expenses', untracked)).toBe('wishes');
  });

  it('sends a hidden tab back to the wishes', () => {
    expect(resolveTab('draw', allToAll)).toBe('wishes');
    expect(resolveTab('draw', custom)).toBe('wishes');
    expect(resolveTab('draw', secretSanta)).toBe('draw');
    expect(resolveTab('settings', allToAll)).toBe('settings');
  });
});
