import { useMemo, useState } from 'react';
import type { TranslationKey } from '../../i18n';
import { useI18n } from '../../i18n';
import type { Group, Member } from '../../data/groups';
import type { Wish } from '../../lib/wishes';
import { setBuyerPaid } from '../../data/wishes';
import { debtsFromWishes, viewerDebts } from '../../lib/debts';
import type { DebtLine } from '../../lib/debts';
import {
  giverBudgetCents,
  recipientCountFor,
  summarizeExpenses,
  summarizeMyExpenses,
} from '../../lib/expenses';
import {
  debtProgress,
  giftCountProgress,
  progressOf,
  recipientProgress,
} from '../../lib/expenseProgress';
import { ProgressBar } from '../../components/ProgressBar';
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

/**
 * Gastos, in the order the question is actually asked: *what have I spent, what is left, and (only
 * when the mode shares prices) what has everybody else put in*. The old screen opened with scope
 * balances — «asignado / comprado / reservado / saldo real / proyectado» — which is the ledger's
 * vocabulary and answered nobody's question; the recipient could not even tell whose money it was.
 *
 * The engine (`calculateBalances`) is unchanged and still shown, folded at the bottom as the
 * per-rule breakdown an admin needs to correct prices. `summarizeMyExpenses` is the reading the
 * member gets, and it never counts the money spent *on* the viewer as their spending.
 */
export function ExpensesTab({
  group,
  members,
  wishes,
  viewerUid,
  isAdmin,
  myRecipients,
  loading,
  error,
}: {
  group: Group;
  members: Member[];
  wishes: Wish[];
  viewerUid: string;
  isAdmin: boolean;
  /** Solo se conoce la asignación propia: las ajenas son secretas. */
  myRecipients: string[];
  loading: boolean;
  error: string | null;
}) {
  const { t } = useI18n();
  const membersByUid = useMemo(() => new Map(members.map((member) => [member.uid, member.displayName])), [members]);
  const relations = useMemo<FinancialRelation[]>(
    () => (viewerUid ? myRecipients.map((recipientUid) => ({ fromUid: viewerUid, recipientUid })) : []),
    [viewerUid, myRecipients],
  );
  const summary = useMemo(() => summarizeExpenses({
    groupId: group.id,
    settings: group.settings,
    participants: members.map((member) => member.uid),
    wishes,
    relations,
  }), [group.id, group.settings, members, relations, wishes]);
  const assignedRecipients = useMemo(
    () =>
      new Set(
        relations
          .filter((relation) => relation.fromUid === viewerUid && relation.recipientUid)
          .map((relation) => relation.recipientUid as string),
      ).size,
    [relations, viewerUid],
  );
  const mine = useMemo(() => summarizeMyExpenses({
    viewerUid,
    settings: group.settings,
    gifts: summary.gifts,
    includeOthers: !isAdmin,
    // The recipient anchor charges the amount per honoured person: a draw tells us exactly how
    // many people the viewer gives to; with no draw, an all-to-all group gives to everybody else.
    recipientCount: recipientCountFor(group.settings, members.length, assignedRecipients),
  }), [viewerUid, group.settings, summary.gifts, isAdmin, assignedRecipients, members.length]);
  const titles = useMemo(() => new Map(summary.gifts.map((gift) => [gift.id, gift.title])), [summary.gifts]);
  /**
   * In a one-to-one exchange the price belongs to whoever is buying, so a plain member sees only
   * their own line. An admin/owner is not a shared audience either: they see their own scopes in a
   * pot, never the whole board. In a pot everybody sees everyone, which is the point of splitting
   * it — for the members the mode addresses.
   */
  const personalOnly = priceAudience(group.settings) === 'giver' || isAdmin;
  const debtLines = useMemo(() => debtsFromWishes(wishes), [wishes]);
  const debts = useMemo(() => viewerDebts(debtLines, viewerUid), [debtLines, viewerUid]);
  const debtBars = useMemo(() => debtProgress(debtLines, viewerUid), [debtLines, viewerUid]);
  const recipientRows = useMemo(
    () => recipientProgress(mine.ownGifts, group.settings),
    [mine.ownGifts, group.settings],
  );
  const giftCounter = useMemo(
    () => giftCountProgress(group.settings, mine.ownGifts.length),
    [group.settings, mine.ownGifts.length],
  );
  const otherBudget = useMemo(
    () => giverBudgetCents(group.settings, recipientCountFor(group.settings, members.length)),
    [group.settings, members.length],
  );
  const [debtBusy, setDebtBusy] = useState<string | null>(null);
  const [debtError, setDebtError] = useState<string | null>(null);
  const debtKey = (line: DebtLine) => `${line.wishId}:${line.debtorUid}`;
  /**
   * Marca saldada la deuda de una línea. La firma el que mira: si la debe, confirma su propio
   * pago; si la cobra, confirma que el deudor se la ha pagado.
   */
  const settleDebt = async (line: DebtLine) => {
    const wish = wishes.find((entry) => entry.id === line.wishId);
    if (!wish) return;
    setDebtBusy(debtKey(line));
    setDebtError(null);
    try {
      const ownDebt = line.debtorUid === viewerUid;
      await setBuyerPaid({
        groupId: group.id,
        wish,
        uid: ownDebt ? viewerUid : line.debtorUid,
        paid: true,
        ...(ownDebt ? {} : { actorUid: viewerUid }),
      });
    } catch {
      setDebtError(t('error.generic'));
    } finally {
      setDebtBusy(null);
    }
  };

  if (loading) return <p className="text-sm text-muted">{t('expenses.loading')}</p>;
  if (error) return <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">{error}</p>;

  const scopeBalances = summary.balances
    .filter((balance) => balance.kind === 'scope')
    .filter((balance) => !personalOnly || balance.fromUid === viewerUid);
  const capBalances = summary.balances
    .filter((balance) => balance.kind === 'giver_cap')
    .filter((balance) => !personalOnly || balance.fromUid === viewerUid);
  const usedCents = mine.spentCents + mine.committedCents;
  const percent = mine.budgetCents !== null && mine.budgetCents > 0
    ? Math.min(100, Math.round((usedCents / mine.budgetCents) * 100))
    : 0;
  const over = mine.leftCents !== null && mine.leftCents < 0;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <header>
        <h2 className="font-display text-xl font-bold">{t('expenses.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('expenses.hint')}</p>
      </header>

      {summary.issues.length > 0 ? (
        <p role="status" className="rounded-xl border border-warning/40 bg-surface px-4 py-3 text-sm text-warning">{t('expenses.issues')}</p>
      ) : null}

      <section className="rounded-2xl border border-border bg-surface p-4">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('expenses.mine.title')}</h3>
        <p className="numeric mt-2 text-3xl font-bold">{money(mine.spentCents)}</p>
        <p className="text-xs text-muted">{t('expenses.mine.spent')}</p>

        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted">{t('expenses.mine.committed')}</dt>
            <dd className="numeric font-semibold">{money(mine.committedCents)}</dd>
          </div>
          {mine.budgetCents !== null ? (
            <div>
              <dt className="text-muted">{t('expenses.mine.budget')}</dt>
              <dd className="numeric font-semibold">{money(mine.budgetCents)}</dd>
            </div>
          ) : null}
          {mine.leftCents !== null ? (
            <div>
              <dt className="text-muted">{t(over ? 'expenses.mine.over' : 'expenses.mine.left')}</dt>
              <dd className={`numeric font-semibold ${over ? 'text-danger' : ''}`}>{money(Math.abs(mine.leftCents))}</dd>
            </div>
          ) : null}
        </dl>

        {mine.budgetCents !== null ? (
          <ProgressBar
            percent={percent}
            over={over}
            label={t('expenses.mine.usage', { percent })}
            className="mt-4"
          />
        ) : (
          <p className="mt-4 text-xs text-muted">{t('expenses.mine.noBudget')}</p>
        )}

        {giftCounter ? (
          <div className="mt-4 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span>
                {giftCounter.maxGifts !== null
                  ? t('expenses.progress.giftsMax', { count: giftCounter.count, max: giftCounter.maxGifts })
                  : t('expenses.progress.giftsMin', {
                      count: giftCounter.count,
                      min: giftCounter.minGifts ?? 0,
                    })}
              </span>
              {giftCounter.state === 'over' ? (
                <span className="text-xs font-semibold text-danger">{t('expenses.progress.giftsOver')}</span>
              ) : giftCounter.state === 'under' ? (
                <span className="text-xs text-warning">{t('expenses.progress.giftsUnder')}</span>
              ) : null}
            </div>
            {giftCounter.bar ? (
              <ProgressBar
                percent={giftCounter.bar.percent}
                over={giftCounter.bar.over}
                label={t('expenses.progress.giftsLabel', { percent: giftCounter.bar.percent })}
              />
            ) : null}
          </div>
        ) : null}

        {recipientRows.length > 1 && recipientRows.some((row) => row.bar !== null) ? (
          <div className="mt-4 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">
              {t('expenses.progress.byRecipient')}
            </h4>
            {recipientRows.map((row) => (
              <div key={row.recipientUid} className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span>{membersByUid.get(row.recipientUid) ?? row.recipientUid}</span>
                  <span className="numeric text-muted">
                    {money(row.usedCents)}
                    {row.ceilingCents !== null ? ` / ${money(row.ceilingCents)}` : ''}
                  </span>
                </div>
                {row.bar ? (
                  <ProgressBar
                    percent={row.bar.percent}
                    over={row.bar.over}
                    label={t('expenses.progress.recipientLabel', {
                      name: membersByUid.get(row.recipientUid) ?? row.recipientUid,
                      percent: row.bar.percent,
                    })}
                  />
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {mine.partial ? <p className="mt-3 text-xs text-warning">{t('expenses.mine.partial')}</p> : null}
        {mine.ownGifts.length === 0 ? <p className="mt-3 text-sm text-muted">{t('expenses.mine.empty')}</p> : null}
      </section>

      {mine.showOthers ? (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('expenses.others.title')}</h3>
          <p className="text-xs text-muted">{t('expenses.others.scopeNote')}</p>
          {otherBudget !== null ? (
            <p className="text-xs text-muted">
              {t('expenses.progress.othersBudget', { amount: money(otherBudget) })}
            </p>
          ) : null}
          {mine.others.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">{t('expenses.others.empty')}</p>
          ) : (
            <ul className="divide-y divide-border rounded-2xl border border-border bg-surface px-4">
              {mine.others.map((entry) => {
                const used = entry.spentCents + entry.committedCents;
                const bar = progressOf(used, otherBudget);
                const name = membersByUid.get(entry.uid) ?? entry.uid;
                return (
                  <li key={entry.uid} className="space-y-1.5 py-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-medium">{name}</p>
                      <p className="numeric text-muted">
                        {t('expenses.others.spent', { amount: money(entry.spentCents) })}
                        {entry.committedCents > 0
                          ? ` · ${t('expenses.others.committed', { amount: money(entry.committedCents) })}`
                          : ''}
                      </p>
                    </div>
                    {bar ? (
                      <ProgressBar
                        percent={bar.percent}
                        over={bar.over}
                        label={t('expenses.progress.recipientLabel', { name, percent: bar.percent })}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <p className="text-xs text-muted">{t('expenses.others.hidden')}</p>
      )}

      {mine.ownGifts.length > 0 ? (
        <section className="rounded-2xl border border-border bg-surface p-4">
          <h3 className="font-semibold">{t('expenses.mine.gifts')}</h3>
          <ul className="mt-3 divide-y divide-border">
            {mine.ownGifts.map((entry) => (
              <li key={entry.gift.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{entry.gift.title}</p>
                  <p className="text-xs text-muted">
                    {t(`wishes.status.${entry.gift.status}` as TranslationKey)}
                    {entry.gift.recipientUid ? ` · ${membersByUid.get(entry.gift.recipientUid) ?? entry.gift.recipientUid}` : ''}
                  </p>
                </div>
                <p className={`numeric shrink-0 font-semibold ${entry.shareCents === null ? 'text-muted' : ''}`}>
                  {money(entry.shareCents)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rounded-2xl border border-border bg-surface p-4">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('expenses.debts.title')}</h3>
        <p className="mt-1 text-xs text-muted">{t('expenses.debts.hint')}</p>
        {debtError ? (
          <p role="alert" className="mt-2 rounded-xl bg-primary-soft px-3 py-2 text-sm text-danger">{debtError}</p>
        ) : null}
        {debts.owes.length + debts.owed.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t('expenses.debts.empty')}</p>
        ) : (
          <div className="mt-3 space-y-4">
            {debtBars.owes.length > 0 ? (
              <ul className="space-y-2">
                {debtBars.owes.map((row) => (
                  <li key={row.uid} className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{membersByUid.get(row.uid) ?? row.uid}</span>
                      <span className="numeric text-muted">
                        {t('expenses.debts.progress', {
                          paid: money(row.paidCents),
                          total: money(row.totalCents),
                        })}
                      </span>
                    </div>
                    {row.bar ? (
                      <ProgressBar
                        percent={row.bar.percent}
                        label={t('expenses.debts.progressLabel', {
                          name: membersByUid.get(row.uid) ?? row.uid,
                          percent: row.bar.percent,
                        })}
                      />
                    ) : null}
                    <p className="numeric text-xs text-muted">
                      {t('expenses.debts.pendingAmount', { amount: money(row.pendingCents) })}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
            {debtBars.owed.length > 0 ? (
              <ul className="space-y-2">
                {debtBars.owed.map((row) => (
                  <li key={row.uid} className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{membersByUid.get(row.uid) ?? row.uid}</span>
                      <span className="numeric text-muted">
                        {t('expenses.debts.progress', {
                          paid: money(row.paidCents),
                          total: money(row.totalCents),
                        })}
                      </span>
                    </div>
                    {row.bar ? (
                      <ProgressBar
                        percent={row.bar.percent}
                        label={t('expenses.debts.progressLabel', {
                          name: membersByUid.get(row.uid) ?? row.uid,
                          percent: row.bar.percent,
                        })}
                      />
                    ) : null}
                    <p className="numeric text-xs text-muted">
                      {t('expenses.debts.pendingAmount', { amount: money(row.pendingCents) })}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
            {debts.owes.length > 0 ? (
              <ul className="divide-y divide-border rounded-xl border border-border px-3">
                {debts.owes.map((line) => (
                  <li key={`${line.wishId}:${line.debtorUid}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t('expenses.debts.owe', {
                          amount: money(line.amountCents),
                          name: membersByUid.get(line.creditorUid) ?? line.creditorUid,
                        })}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {t('expenses.debts.gift', { title: line.title })}
                      </p>
                    </div>
                    {line.paid ? (
                      <span className="shrink-0 rounded-full bg-success px-2 py-0.5 text-[11px] font-semibold uppercase text-surface">
                        {t('expenses.debts.paid')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={debtBusy === debtKey(line)}
                        onClick={() => void settleDebt(line)}
                        className="touch-target shrink-0 rounded-xl bg-secondary px-3 text-sm font-semibold text-neutral disabled:opacity-50"
                      >
                        {debtBusy === debtKey(line) ? t('common.saving') : t('expenses.debts.resolve')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            {debts.owed.length > 0 ? (
              <ul className="divide-y divide-border rounded-xl border border-border px-3">
                {debts.owed.map((line) => (
                  <li key={`${line.wishId}:${line.debtorUid}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t('expenses.debts.owed', {
                          amount: money(line.amountCents),
                          name: membersByUid.get(line.debtorUid) ?? line.debtorUid,
                        })}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {t('expenses.debts.gift', { title: line.title })}
                      </p>
                    </div>
                    {line.paid ? (
                      <span className="shrink-0 rounded-full bg-success px-2 py-0.5 text-[11px] font-semibold uppercase text-surface">
                        {t('expenses.debts.paid')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={debtBusy === debtKey(line)}
                        onClick={() => void settleDebt(line)}
                        className="touch-target shrink-0 rounded-xl bg-secondary px-3 text-sm font-semibold text-neutral disabled:opacity-50"
                      >
                        {debtBusy === debtKey(line) ? t('common.saving') : t('expenses.debts.confirmReceived')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </section>

      {scopeBalances.length + capBalances.length > 0 ? (
        <details className="rounded-2xl border border-border bg-surface p-4">
          <summary className="cursor-pointer text-sm font-semibold">{t('expenses.details')}</summary>
          <div className="mt-3 space-y-3">
            {[...scopeBalances, ...capBalances].map((balance) => (
              <section key={`${balance.kind}:${balance.scopeKey}`} className="rounded-xl border border-border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-sm font-semibold">{balance.kind === 'giver_cap' ? t('expenses.scope.giver_cap') : t(SCOPE_LABEL[balance.scope])}</h4>
                  <p className="text-xs text-muted">{balanceLabel(balance, membersByUid, titles, t('expenses.unknown'))}</p>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                  <div><dt className="text-muted">{t('expenses.assigned')}</dt><dd className="numeric font-semibold">{money(balance.assignedCents)}</dd></div>
                  <div><dt className="text-muted">{t('expenses.bought')}</dt><dd className="numeric font-semibold">{money(balance.boughtCents)}</dd></div>
                  <div><dt className="text-muted">{t('expenses.reserved')}</dt><dd className="numeric font-semibold">{money(balance.reservedCents)}</dd></div>
                  <div><dt className="text-muted">{t('expenses.realAvailable')}</dt><dd className="numeric font-semibold">{money(balance.realAvailableCents)}</dd></div>
                  <div><dt className="text-muted">{t('expenses.projectedAvailable')}</dt><dd className={`numeric font-semibold ${balance.exceeds ? 'text-danger' : ''}`}>{money(balance.projectedAvailableCents)}</dd></div>
                </dl>
                {balance.exceeds ? <p className="mt-2 text-xs font-semibold text-danger">{t('expenses.exceeds')}</p> : null}
              </section>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
