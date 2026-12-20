import type { GroupSettings } from './settings';

/**
 * Who may read which wish lists when membership pairs come from a draw.
 *
 * A Secret Santa (or any one-to-one group) has nothing to browse before the draw: the pairing does
 * not exist yet, so showing the other lists would let people reserve gifts for somebody who may
 * not even be their recipient. And once the draw exists, the product promise (`MODES-AND-VISIBILITY
 * §5.2`) is that each member sees their own list and the list of the person the draw assigned to
 * them — nobody else's.
 */
export type WishListGate =
  | { kind: 'open' }
  | { kind: 'locked' }
  | { kind: 'assigned'; recipientUid: string; recipientUids: string[] };

/** Whether the group's pairing comes from a draw (Secret Santa, or any one-to-one group). */
export function drawGatesLists(
  settings: Pick<GroupSettings, 'mode' | 'topology'> | null | undefined,
): boolean {
  if (!settings) return false;
  return settings.mode === 'secret_santa' || settings.topology === 'one_to_one';
}

/**
 * The list gate for one viewer. Until the viewer has a recipient in `assignments` (including after
 * a member leaves and the draw is cleared) the other lists stay locked. A group without a draw is
 * always `open`.
 */
export function wishListGate(input: {
  settings: Pick<GroupSettings, 'mode' | 'topology'> | null | undefined;
  viewerUid: string;
  assignments?: Record<string, readonly string[]> | null;
}): WishListGate {
  if (!drawGatesLists(input.settings)) return { kind: 'open' };
  const recipientUids = input.viewerUid ? [...(input.assignments?.[input.viewerUid] ?? [])] : [];
  const recipientUid = recipientUids[0];
  if (!recipientUid) return { kind: 'locked' };
  return { kind: 'assigned', recipientUid, recipientUids };
}

/** Whether `memberUid`'s wish list may be shown to the viewer under this gate. */
export function canViewMemberList(gate: WishListGate, viewerUid: string, memberUid: string): boolean {
  if (gate.kind === 'open') return true;
  if (memberUid === viewerUid) return true;
  return gate.kind === 'assigned' && gate.recipientUids.includes(memberUid);
}

/** The other members whose lists the viewer may see: everyone, the assigned one, or nobody. */
export function listableMembers<T extends { uid: string }>(
  gate: WishListGate,
  members: readonly T[],
  viewerUid: string,
): T[] {
  return members.filter(
    (member) => member.uid !== viewerUid && canViewMemberList(gate, viewerUid, member.uid),
  );
}

/** Whether the viewer may see a wish addressed to `recipientUid` under this gate. */
export function canViewWishList(gate: WishListGate, viewerUid: string, recipientUid: string): boolean {
  return canViewMemberList(gate, viewerUid, recipientUid);
}
