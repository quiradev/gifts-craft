import { useMemo } from 'react';
import type { TranslationKey } from '../../i18n';
import { useI18n } from '../../i18n';
import type { Group, Member } from '../../data/groups';
import type { Wish } from '../../lib/wishes';
import { summarizeExpenses } from '../../lib/expenses';
import type { FinancialBalance, FinancialRelation } from '../../lib/finance';
import { priceAudience } from '../../lib/audience';
import type { AccountingScope } from '../../lib/settings';

const SCOPE_LABEL: Record<AccountingScope, TranslationKey> = {
  per_gift: 'expenses.scope.per_gift',
  per_giver: 'expenses.scope.per_giver',
  per_recipient: 'expenses.scope.per_recipient',
  per_relation: 'expenses.scope.per_relation',
  per_relation_fixed: 'expenses.scope.per_relation_fixed',
};

function money(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents)) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

function balanceLabel(balance: FinancialBalance, names: Map<string, string>, titles: Map<string, string>, unknown: string): string {
  if (balance.giftId) return titles.get(balance.giftId) ?? balance.giftId;
  if (balance.fromUid && balance.recipientUid) {
    return `${names.get(balance.fromUid) ?? balance.fromUid} → ${names.get(balance.recipientUid) ?? balance.recipientUid}`;
  }
  if (balance.fromUid) return names.get(balance.fromUid) ?? balance.fromUid;
  if (balance.recipientUid) return names.get(balance.recipientUid) ?? balance.recipientUid;
  if (balance.fromUnitId && balance.toUnitId) return `${balance.fromUnitId} → ${balance.toUnitId}`;
  return unknown;
}

export function ExpensesTab({
  group,
  members,
  wishes,
  viewerUid,
  isAdmin,
  loading,
  error,
}: {
  group: Group;
  members: Member[];
  wishes: Wish[];
  viewerUid: string;
  isAdmin: boolean;
  loading: boolean;
  error: string | null;
}) {
  const { t } = useI18n();
  const membersByUid = useMemo(() => new Map(members.map((member) => [member.uid, member.displayName])), [members]);
  const relations = useMemo<FinancialRelation[]>(() => Object.entries(group.assignments ?? {}).flatMap(
    ([fromUid, toUids]) => toUids.map((recipientUid) => ({ fromUid, recipientUid })),
  ), [group.assignments]);
  const summary = useMemo(() => summarizeExpenses({
    groupId: group.id,
    settings: group.settings,
    participants: members.map((member) => member.uid),
    wishes,
    relations,
  }), [group.id, group.settings, members, relations, wishes]);
  const titles = useMemo(() => new Map(summary.gifts.map((gift) => [gift.id, gift.title])), [summary.gifts]);
  /**
   * In a one-to-one exchange the price belongs to whoever is buying, so a plain member sees only
   * their own line; an admin keeps the whole board because they correct prices. In a pot everybody
   * sees everyone, which is the point of splitting it.
   */
  const personalOnly = priceAudience(group.settings) === 'giver' && !isAdmin;

  /**
   * What a gift cost, as this viewer may see it: the stored price, or the sum of the shares that
   * are readable. With the price redacted both are unknown, and unknown is not zero.
   */
  const giftCost = (gift: (typeof summary.gifts)[number]): number | null => {
    if (gift.priceCents !== null) return gift.priceCents;
    const shares = (gift.buyers ?? []).filter((buyer) => buyer.amountCents !== null);
    return shares.length > 0 ? shares.reduce((sum, buyer) => sum + (buyer.amountCents ?? 0), 0) : null;
  };

  if (loading) return <p className="text-sm text-muted">{t('expenses.loading')}</p>;
  if (error) return <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">{error}</p>;

  const scopeBalances = summary.balances
    .filter((balance) => balance.kind === 'scope')
    .filter((balance) => !personalOnly || balance.fromUid === viewerUid);
  const capBalances = summary.balances
    .filter((balance) => balance.kind === 'giver_cap')
    .filter((balance) => !personalOnly || balance.fromUid === viewerUid);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <header>
        <h2 className="font-display text-xl font-bold">{t('expenses.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('expenses.hint')}</p>
        {personalOnly ? <p className="mt-1 text-xs text-muted">{t('expenses.ownOnly')}</p> : null}
      </header>
      {summary.issues.length > 0 ? (
        <p role="status" className="rounded-xl border border-warning/40 bg-surface px-4 py-3 text-sm text-warning">{t('expenses.issues')}</p>
      ) : null}
      {scopeBalances.length === 0 && capBalances.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-4 text-sm text-muted">{t('expenses.empty')}</p>
      ) : null}
      {[...scopeBalances, ...capBalances].map((balance) => (
        <section key={`${balance.kind}:${balance.scopeKey}`} className="rounded-2xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">{balance.kind === 'giver_cap' ? t('expenses.scope.giver_cap') : t(SCOPE_LABEL[balance.scope])}</h3>
            <p className="text-sm text-muted">{balanceLabel(balance, membersByUid, titles, t('expenses.unknown'))}</p>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">{t('expenses.assigned')}</dt><dd className="numeric font-semibold">{money(balance.assignedCents)}</dd></div>
            <div><dt className="text-muted">{t('expenses.bought')}</dt><dd className="numeric font-semibold">{money(balance.boughtCents)}</dd></div>
            <div><dt className="text-muted">{t('expenses.reserved')}</dt><dd className="numeric font-semibold">{money(balance.reservedCents)}</dd></div>
            <div><dt className="text-muted">{t('expenses.realAvailable')}</dt><dd className="numeric font-semibold">{money(balance.realAvailableCents)}</dd></div>
            <div><dt className="text-muted">{t('expenses.projectedAvailable')}</dt><dd className={`numeric font-semibold ${balance.exceeds ? 'text-danger' : ''}`}>{money(balance.projectedAvailableCents)}</dd></div>
          </dl>
          {balance.exceeds ? <p className="mt-2 text-xs font-semibold text-danger">{t('expenses.exceeds')}</p> : null}
        </section>
      ))}
      {summary.gifts.length > 0 ? (
        <section className="rounded-2xl border border-border bg-surface p-4">
          <h3 className="font-semibold">{t('expenses.gifts')}</h3>
          <ul className="mt-3 divide-y divide-border">
            {summary.gifts.map((gift) => (
              <li key={gift.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{gift.title}</p>
                  <p className="text-xs text-muted">{t(`wishes.status.${gift.status}` as TranslationKey)}{gift.recipientUid ? ` · ${membersByUid.get(gift.recipientUid) ?? gift.recipientUid}` : ''}</p>
                </div>
                <p className="numeric shrink-0 font-semibold">{money(giftCost(gift))}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
