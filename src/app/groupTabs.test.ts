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
    const noAssociations = { ...custom, enableAssociations: false };
    expect(visibleTabs(normalizeSettings({ ...noAssociations, maxGifts: 1 }))).toContain('draw');
    expect(visibleTabs(normalizeSettings({ ...noAssociations, minGifts: 1 }))).toContain('draw');
    expect(visibleTabs(normalizeSettings(noAssociations), 2)).toContain('draw');
  });

  it('does not offer the individual draw beside the directed associations draw', () => {
    // Directed + associations owns its own draw (people and collectives as units); showing the
    // Secret Santa draw at the same time would be two competing draws.
    const directed = normalizeSettings({ ...custom, topology: 'directed', enableAssociations: true, maxGifts: 1 });
    expect(visibleTabs(directed)).toContain('associations');
    expect(visibleTabs(directed).includes('draw')).toBe(false);
    const off = normalizeSettings({ ...custom, topology: 'directed', enableAssociations: false, maxGifts: 1 });
    expect(visibleTabs(off)).toContain('draw');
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

  it('offers the associations tab only when the group switches them on', () => {
    expect(visibleTabs(custom)).toContain('associations');
    const off = normalizeSettings({ ...custom, enableAssociations: false });
    expect(visibleTabs(off).includes('associations')).toBe(false);
    expect(resolveTab('associations', off)).toBe('wishes');
  });

  it('never stores associations on a topology that has no edges for them', () => {
    const forced = normalizeSettings({ ...allToAll, enableAssociations: true });
    expect(forced.enableAssociations).toBe(false);
    expect(visibleTabs(forced).includes('associations')).toBe(false);
  });

  it('keeps the roster for the people who run the group', () => {
    // A one-to-one draw gives a plain member nothing to do with a list of names; the admins keep it.
    expect(visibleTabs(secretSanta).includes('members')).toBe(false);
    expect(visibleTabs(secretSanta, 0, { isAdmin: true })).toContain('members');
    // Where picking a person is the act (all-to-all, teams), everybody needs the roster.
    expect(visibleTabs(allToAll)).toContain('members');
    expect(visibleTabs(custom)).toContain('members');
  });

  it('can leave a single section, which the caller then renders without a bar', () => {
    // A tuned group that ended up with no draw to run, no money and a roster only for admins.
    const bare = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      topology: 'one_to_one',
      enableMoneyTracking: false,
    });
    expect(visibleTabs(bare)).toEqual(['wishes']);
    expect(visibleTabs(bare, 0, { isAdmin: true })).toEqual(['wishes', 'members']);
  });
});
