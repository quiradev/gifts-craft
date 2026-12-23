import type { GroupSettings } from '../lib/settings';
import type { GroupTab } from './router';

/**
 * Who is asking. The roster is not a public page in every mode, and the bar's length depends on
 * it, so the viewer is part of the question rather than something the caller filters out later.
 * `isAdmin` defaults to **false**: a caller that forgets passes the restrictive answer, never the
 * permissive one.
 */
export type TabViewer = { isAdmin?: boolean };

/**
 * Which tabs the group screen offers.
 *
 * `all_to_all` has no draw to run — everybody gives to everybody — so the tab would be a
 * button that can only explain why it is empty. `settings` is not a tab at all: it lives
 * behind the gear next to the title (`#/g/<id>/settings`), because the group screen is the
 * wishlists plus the draw, not an admin console.
 */
export function visibleTabs(
  settings: GroupSettings,
  exclusionCount = 0,
  viewer: TabViewer = {},
): GroupTab[] {
  const isAdmin = viewer.isAdmin === true;
  // A `custom` group with no number of gifts per person and no veto list is a "todos a todos"
  // by another name, and the owner who tuned a budget instead of picking the preset was still
  // shown a draw tab with nothing behind it. The draw stays the moment the rules can name a
  // pairing: a gift count per person, or an excluded pair.
  const canDraw = settings.mode !== 'all_to_all' && !(
    settings.mode === 'custom' &&
    exclusionCount === 0 &&
    settings.maxGifts === null &&
    settings.minGifts === null
  ) &&
    // A directed group with associations has its own directed draw (people and collectives as
    // units): showing the individual Secret Santa draw beside it offers two competing draws.
    !(settings.topology === 'directed' && settings.enableAssociations);
  /**
   * Subgroups and associations need directed edges; all-to-all, many-to-one and unassigned have no
   * source/target to attach them to. The group can also switch them off inside `directed`
   * (`settings.enableAssociations`): a group whose mode does not use teams should not carry a tab
   * that names them.
   */
  const canAssociate = settings.topology === 'directed' && settings.enableAssociations;
  /**
   * The roster is a tool, not a directory: it is where you pick whom to gift (all-to-all), where
   * the teams and associations are read (directed), and where an admin promotes or removes people
   * (every mode). In a one-to-one draw or a blind bag a plain member has nothing to do with it —
   * the names add no choice they can make — so it stays for the admins, and leaving the group has
   * its own card in the settings screen.
   */
  const canSeeRoster = isAdmin || settings.topology === 'all_to_all' || settings.topology === 'directed';
  return [
    'wishes',
    ...(canDraw ? ['draw' as const] : []),
    ...(settings.enableMoneyTracking ? ['expenses' as const] : []),
    ...(canAssociate ? ['associations' as const] : []),
    ...(canSeeRoster ? ['members' as const] : []),
  ];
}

/** A tab the mode hides (an old link, a bookmark) falls back to the list it always has. */
export function resolveTab(
  tab: GroupTab,
  settings: GroupSettings,
  exclusionCount = 0,
  viewer: TabViewer = {},
): GroupTab {
  if (tab === 'settings') return tab;
  return visibleTabs(settings, exclusionCount, viewer).includes(tab) ? tab : 'wishes';
}
