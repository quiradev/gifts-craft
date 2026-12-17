import type { Decision, Wish } from './wishes';

/**
 * Undoing a purchase (`bought → reserved`).
 *
 * `bought` used to be terminal for everybody but the person who marked it — and an admin, with a
 * written reason. The owner's call of 2026-12-17 is that this is **organisational**: the group is
 * looking at the same present on the same evening, and whoever notices the mistake taps it back.
 * The role is not consulted, and neither is who closed it.
 *
 * Going back to `reserved` (not to `available`) is still deliberate: the buyers stay exactly who
 * they were and a second tap on "comprar" restores the purchase. Walking out of the gift is a
 * separate action with its own permissions (`canLeaveGift`), so undoing cannot be used to wipe a row.
 *
 * The ledger keeps the transition with its actor, which is now where the record of "who undid what"
 * lives, since a written reason is no longer asked for. The `strict` alternative — only owner and
 * admins may undo — is declared as **T85** in `docs/TASKS.md` rather than built (owner's call,
 * 2026-12-17: not now).
 */
export function canUndoPurchase(
  wish: Wish,
  input: { viewerUid: string; isAdmin: boolean },
): Decision {
  const state = wish.state;
  if (!state) return { ok: false, code: 'not_a_buyer_view' };
  if (state.status !== 'bought') return { ok: false, code: 'not_bought' };
  // Same door as marking it bought: the buyers in it and the group's admins. Nobody else.
  if (input.isAdmin) return { ok: true };
  if (state.buyers.some((buyer) => buyer.uid === input.viewerUid)) return { ok: true };
  if ((state.buyerUids ?? []).length === 0 && state.reservedByUid === input.viewerUid) return { ok: true };
  return { ok: false, code: 'not_a_buyer' };
}
