import { calculateFinancialBalances } from './finance';
import type { FinancialGift, FinancialRelation, FinancialSubgroup } from './finance';
import type { GroupSettings } from './settings';
import type { Wish } from './wishes';

export type ExpenseGift = FinancialGift & { title: string };

export type ExpenseSummary = ReturnType<typeof calculateFinancialBalances> & {
  gifts: ExpenseGift[];
};

/**
 * Build the Expenses view from only the wish states this viewer is allowed to read.
 * A recipient's redacted state stays absent; it is never reconstructed from a ledger row.
 */
export function summarizeExpenses(input: {
  groupId: string;
  settings: Partial<GroupSettings>;
  participants: Array<string | { uid: string; active?: boolean }>;
  wishes: Wish[];
  relations?: FinancialRelation[];
  subgroups?: FinancialSubgroup[];
  contributorUids?: string[];
}): ExpenseSummary {
  const gifts: ExpenseGift[] = input.wishes.flatMap((wish) => {
    const state = wish.state;
    if (!state) return [];
    return [{
      id: wish.id,
      title: wish.title,
      status: state.status,
      priceCents: state.priceCents,
      recipientUid: wish.recipientUid,
      reservedByUid: state.reservedByUid,
      buyers: state.buyers.map((buyer) => ({ uid: buyer.uid, amountCents: buyer.amountCents })),
    }];
  });
  const financial = calculateFinancialBalances({
    groupId: input.groupId,
    settings: input.settings,
    participants: input.participants,
    relations: input.relations,
    subgroups: input.subgroups,
    gifts,
    contributorUids: input.contributorUids,
  });
  return { ...financial, gifts };
}
