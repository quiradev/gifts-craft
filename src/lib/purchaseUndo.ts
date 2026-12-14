import type { Decision, ViewerRole, Wish } from './wishes';

/**
 * Undoing a purchase (`bought → reserved`).
 *
 * `bought` used to be terminal for everybody but an admin, and the app never offered the way
 * back to anyone: a member who tapped "mark as bought" by mistake was stuck with a gift the
 * whole group saw as closed. The rule now allows the person who marked it bought, and the
 * interface has to show them the way out.
 *
 * Going back to `reserved` (not to `available`) is deliberate: the buyers stay exactly who
 * they were and a second tap on "comprar" restores the purchase. Emptying the reservation is
 * a separate action with its own permissions, so undoing cannot be used to wipe a row.
 */
export function canUndoPurchase(wish: Wish, viewerUid: string, role: ViewerRole): Decision {
  const state = wish.state;
  if (!state) return { ok: false, code: 'not_a_buyer_view' };
  if (state.status !== 'bought') return { ok: false, code: 'not_bought' };
  if (viewerUid === state.boughtByUid) return { ok: true };
  // A purchase written before `boughtByUid` existed has no marker: let an admin undo it
  // rather than leave it stuck forever.
  if (role === 'owner' || role === 'admin') return { ok: true };
  return { ok: false, code: 'not_your_purchase' };
}
