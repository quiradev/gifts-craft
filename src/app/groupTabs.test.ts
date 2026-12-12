import { describe, expect, it } from 'vitest';
import { resolveTab, visibleTabs } from './groupTabs';

describe('group tabs', () => {
  it('hides the draw when everybody gives to everybody', () => {
    expect(visibleTabs('all_to_all')).toEqual(['wishes', 'members']);
  });

  it('keeps the draw for a cycle and for a custom draw', () => {
    expect(visibleTabs('secret_santa')).toContain('draw');
    expect(visibleTabs('custom')).toContain('draw');
  });

  it('never puts settings in the bar: it lives behind the gear', () => {
    expect(visibleTabs('all_to_all')).not.toContain('settings');
    expect(visibleTabs('secret_santa')).not.toContain('settings');
  });

  it('sends a hidden tab back to the wishes', () => {
    expect(resolveTab('draw', 'all_to_all')).toBe('wishes');
    expect(resolveTab('draw', 'secret_santa')).toBe('draw');
    expect(resolveTab('settings', 'all_to_all')).toBe('settings');
  });
});
