import type { Wish, WishStatus } from './wishes';

/**
 * The member page's list logic, as data: one predicate set and one comparator per order.
 *
 * It lives here, away from the view, because "which wishes does this filter keep" is the part
 * that can be wrong without anybody seeing it — the screen only shows the result. The view keeps
 * the state of the controls and renders; the arithmetic is testable.
 */

export type AddedBy = 'any' | 'owner' | 'others';

export type MemberListFilter = {
  categories: string[];
  priorities: number[];
  states: WishStatus[];
  addedBy: AddedBy;
};

export const EMPTY_FILTER: MemberListFilter = {
  categories: [],
  priorities: [],
  states: [],
  addedBy: 'any',
};

export type MemberListSort = 'priority' | 'priceAsc' | 'priceDesc' | 'recent' | 'title';

/** The wishes addressed to one person: their own and the ones others added for them. */
export function wishesFor(wishes: Wish[], memberUid: string): Wish[] {
  return wishes.filter((wish) => wish.recipientUid === memberUid);
}

/** Categories present in the list, for the filter's chips. */
export function categoriesOf(wishes: Wish[]): string[] {
  const seen = new Set<string>();
  for (const wish of wishes) {
    const category = wish.category?.trim();
    if (category) seen.add(category);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

export function filterWishes(
  wishes: Wish[],
  filter: MemberListFilter,
  memberUid: string,
): Wish[] {
  return wishes.filter((wish) => {
    if (filter.categories.length > 0) {
      const category = wish.category?.trim() ?? '';
      if (!filter.categories.includes(category)) return false;
    }
    if (filter.priorities.length > 0) {
      if (wish.priority === null || !filter.priorities.includes(wish.priority)) return false;
    }
    if (filter.states.length > 0) {
      // A wish whose buyer space is not readable (`state === null`, i.e. the recipient's own view)
      // has no state to filter by: it is dropped rather than silently treated as available.
      if (wish.state === null || !filter.states.includes(wish.state.status)) return false;
    }
    if (filter.addedBy === 'owner' && wish.createdByUid !== memberUid) return false;
    if (filter.addedBy === 'others' && wish.createdByUid === memberUid) return false;
    return true;
  });
}

function priceOf(wish: Wish): number | null {
  return wish.state?.priceCents ?? null;
}

function createdMillis(wish: Wish): number {
  const stamp = wish.createdAt as { toMillis?: () => number } | null | undefined;
  return stamp?.toMillis?.() ?? 0;
}

export function sortWishes(wishes: Wish[], sort: MemberListSort): Wish[] {
  const sorted = [...wishes];
  const byTitle = (a: Wish, b: Wish) => a.title.localeCompare(b.title);
  sorted.sort((a, b) => {
    if (sort === 'title') return byTitle(a, b);
    if (sort === 'recent') {
      const diff = createdMillis(b) - createdMillis(a);
      return diff !== 0 ? diff : byTitle(a, b);
    }
    if (sort === 'priority') {
      const left = a.priority ?? 0;
      const right = b.priority ?? 0;
      return right !== left ? right - left : byTitle(a, b);
    }
    // Price: a wish without a readable price goes last in both directions instead of pretending
    // to be free, which is what `0` would say.
    const left = priceOf(a);
    const right = priceOf(b);
    if (left === null && right === null) return byTitle(a, b);
    if (left === null) return 1;
    if (right === null) return -1;
    if (left === right) return byTitle(a, b);
    return sort === 'priceAsc' ? left - right : right - left;
  });
  return sorted;
}
