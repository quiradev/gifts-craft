import type { GroupSettings } from '../lib/settings';
import type { GroupTab } from './router';

/**
 * Which tabs the group screen offers.
 *
 * `all_to_all` has no draw to run — everybody gives to everybody — so the tab would be a
 * button that can only explain why it is empty. `settings` is not a tab at all: it lives
 * behind the gear next to the title (`#/g/<id>/settings`), because the group screen is the
 * wishlists plus the draw, not an admin console.
 */
export function visibleTabs(settings: GroupSettings, exclusionCount = 0): GroupTab[] {
  // A `custom` group with no number of gifts per person and no veto list is a "todos a todos"
  // by another name, and the owner who tuned a budget instead of picking the preset was still
  // shown a draw tab with nothing behind it. The draw stays the moment the rules can name a
  // pairing: a gift count per person, or an excluded pair.
  const canDraw = settings.mode !== 'all_to_all' && !(
    settings.mode === 'custom' &&
    exclusionCount === 0 &&
    settings.maxGifts === null &&
    settings.minGifts === null
  );
  return [
    'wishes',
    ...(canDraw ? ['draw' as const] : []),
    ...(settings.enableMoneyTracking ? ['expenses' as const] : []),
    // Associations need directed edges; all-to-all, many-to-one and unassigned have no
    // source/target to attach them to.
    ...(settings.topology === 'directed' ? ['associations' as const] : []),
    'members',
  ];
}

/** A tab the mode hides (an old link, a bookmark) falls back to the list it always has. */
export function resolveTab(tab: GroupTab, settings: GroupSettings, exclusionCount = 0): GroupTab {
  if (tab === 'settings') return tab;
  return visibleTabs(settings, exclusionCount).includes(tab) ? tab : 'wishes';
}
