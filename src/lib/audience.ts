import type { GroupSettings } from './settings';
import type { Wish } from './wishes';

/**
 * Who sees what a gift costs, and who may be told about a secret wish.
 *
 * Two product rules, both decided by the group's configuration rather than by the screen:
 *
 * - **Price follows the topology.** In a one-to-one exchange (`secret_santa`) exactly one person
 *   buys for each recipient, so the price is that giver's business: the rest of the group seeing
 *   "Ana is spending 40 € on Bea" adds nothing and gives away the pairing. When several people can
 *   buy the same gift (`birthday_pot`, `all_to_all`, `directed`, subgroups) the price has to be
 *   shared, because splitting a pot without knowing the total is guesswork.
 * - **The recipient never sees the price**, whatever the mode says: their list is a wishlist, not
 *   an invoice (the same blindness the state document enforces in `firestore.rules`).
 *
 * This is the visibility the interface paints. It is not the security boundary — a member can
 * still read `private/state` — so the module is named for what it does and the rule-level split
 * lives in its own card (`docs/BUDGETS-AND-GIFT-ASSOCIATIONS.md`).
 */
export type PriceAudience = 'giver' | 'group';

export function priceAudience(settings: Pick<GroupSettings, 'topology'> | null | undefined): PriceAudience {
  return settings?.topology === 'one_to_one' ? 'giver' : 'group';
}

export function canSeeGiftPrice(input: {
  settings: Pick<GroupSettings, 'topology'> | null | undefined;
  wish: Wish;
  viewerUid: string;
  isAdmin: boolean;
  /** Members whose assignment names this wish's recipient, from the group's draw. */
  assignedGivers?: readonly string[];
}): boolean {
  const { settings, wish, viewerUid, isAdmin, assignedGivers = [] } = input;
  if (wish.recipientUid === viewerUid) return false;
  const state = wish.state;
  if (!state) return false;

  /**
   * Being in the purchase is the only thing that makes a price yours: you are a buyer, you are
   * the one who marked it bought, or the draw put you on it as giver. Admins and owners get no
   * blanket visibility on top of that: correcting a price is a rule-level action, not a reason to
   * read everybody's board. A plain member in a shared-purchases topology still sees the price
   * because the mode says the cost is shared; an admin is not a member of the shared audience.
   */
  const buyers = state.buyers.map((buyer) => buyer.uid);
  const directlyInvolved =
    buyers.includes(viewerUid) ||
    state.boughtByUid === viewerUid ||
    assignedGivers.includes(viewerUid) ||
    // A legacy reservation has no uid mirror: its reserver is read from `reservedByUid`.
    ((state.buyerUids ?? []).length === 0 && state.reservedByUid === viewerUid);
  if (directlyInvolved) return true;
  if (isAdmin) return false;
  return priceAudience(settings) === 'group';
}

/**
 * Hides the money and keeps the facts around it: the status (`reserved`, `bought`) and who is in
 * the purchase stay readable, because those are not a price and hiding them would make the card
 * lie about a gift being taken.
 */
export function redactGiftPrice(wish: Wish, visible: boolean): Wish {
  if (visible) return wish;
  const state = wish.state;
  if (!state) return wish;
  return {
    ...wish,
    state: {
      ...state,
      priceCents: null,
      priceConfirmedByUid: null,
      buyers: state.buyers.map((buyer) => ({ ...buyer, amountCents: null })),
    },
  };
}

/** `recipient → the members the draw assigned to them`, deduped and in member order. */
export function giversByRecipient(
  assignments: Record<string, readonly string[]> | null | undefined,
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const [giver, recipients] of Object.entries(assignments ?? {})) {
    for (const recipient of recipients) {
      const list = map[recipient] ?? [];
      if (!list.includes(giver)) list.push(giver);
      map[recipient] = list;
    }
  }
  return map;
}

export type ReaderLike = { uid: string; displayName: string };

/**
 * The people offered in the "who can see it" list of a secret wish for `recipientUid`.
 *
 * Co-givers first: if the draw assigned four people to Bea, those four are exactly the ones a secret
 * about Bea's present is told to. Anyone already chosen stays in the list even when they are not a
 * co-giver, so a saved selection can be narrowed instead of silently hidden. Before there is a draw
 * nobody is a co-giver, and the whole group is offered rather than an empty list.
 */
export function candidateReaders(
  participants: readonly ReaderLike[],
  input: {
    authorUid: string;
    recipientUid: string;
    assignedGivers?: readonly string[];
    chosen?: readonly string[];
  },
): ReaderLike[] {
  const { authorUid, recipientUid, assignedGivers = [], chosen = [] } = input;
  const pool = participants.filter(
    (participant) => participant.uid !== authorUid && participant.uid !== recipientUid,
  );
  if (assignedGivers.length === 0) return pool;
  const allowed = new Set<string>([...assignedGivers, ...chosen]);
  return pool.filter((participant) => allowed.has(participant.uid));
}
