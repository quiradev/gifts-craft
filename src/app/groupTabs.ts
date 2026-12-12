import type { GameMode } from '../lib/settings';
import type { GroupTab } from './router';

/**
 * Which tabs the group screen offers.
 *
 * `all_to_all` has no draw to run — everybody gives to everybody — so the tab would be a
 * button that can only explain why it is empty. `settings` is not a tab at all: it lives
 * behind the gear next to the title (`#/g/<id>/settings`), because the group screen is the
 * wishlists plus the draw, not an admin console.
 */
export function visibleTabs(mode: GameMode): GroupTab[] {
  if (mode === 'all_to_all') return ['wishes', 'members'];
  return ['wishes', 'draw', 'members'];
}

/** A tab the mode hides (an old link, a bookmark) falls back to the list it always has. */
export function resolveTab(tab: GroupTab, mode: GameMode): GroupTab {
  if (tab === 'settings') return tab;
  return visibleTabs(mode).includes(tab) ? tab : 'wishes';
}
