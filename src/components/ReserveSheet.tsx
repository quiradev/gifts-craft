import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { Sheet, inputClass } from './Sheet';
import type { Wish } from '../lib/wishes';
import { canRelease, effectiveStatus, projectBudget } from '../lib/wishes';
import { formatMoney, splitEvenly } from '../lib/money';
import { confirmBought, joinWish, releaseWish, reserveWish, setBuyerPaid } from '../data/wishes';
import type { GroupSettings } from '../lib/settings';

/**
 * One sheet for the whole gift lifecycle: reserve, join, pay your share, mark bought,
 * release. Which parts show depends on the state and on the group rules, never on a
 * hidden element.
 */
export function ReserveSheet({
  open,
  onClose,
  wish,
  wishes,
  settings,
  groupId,
  viewerUid,
  viewerName,
  namesByUid,
  role,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  wish: Wish | null;
  wishes: Wish[];
  settings: GroupSettings;
  groupId: string;
  viewerUid: string;
  viewerName: string;
  namesByUid: Map<string, string>;
  role: 'owner' | 'admin' | 'member';
  onError: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const [withOthers, setWithOthers] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  const [amount, setAmount] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const state = wish?.state ?? null;
  const status = wish ? effectiveStatus(wish) : 'available';
  const buyers = state?.buyers ?? [];
  const mine = buyers.find((buyer) => buyer.uid === viewerUid) ?? null;
  const mineUid = mine?.uid ?? null;
  const price = state?.priceCents ?? null;
  const money = settings.enableMoneyTracking;

  useEffect(() => {
    if (!open) return;
    setWithOthers(false);
    setKeepOpen(false);
    if (price === null || !money) {
      setAmount('');
      return;
    }
    // Opening a gift someone else has reserved means joining: the fair default is the even
    // split among everyone who will be in it, not the whole price.
    const headcount = Math.max(buyers.length + (mine ? 0 : 1), 1);
    const share = splitEvenly(price, headcount)[0] ?? price;
    setAmount((share / 100).toFixed(2));
  }, [open, price, money, wish?.id, buyers.length, mineUid]);

  const proposed = useMemo(() => {
    if (!money || price === null) return [];
    const headcount = Math.max(buyers.length + (mine ? 0 : 1), 1);
    return splitEvenly(price, headcount);
  }, [money, price, buyers.length, mine]);

  if (!open || !wish) return null;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      onClose();
    } catch (error) {
      const code = (error as { code?: string }).code;
      onError(code === 'collision' ? t('reserve.alreadyTaken') : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const amountCents = amount.trim() === '' ? null : Math.round(Number(amount.replace(',', '.')) * 100);

  /**
   * Budget only matters when the viewer is taking a share: reserving or joining. Once you are
   * in, `committedCentsFor` already counts your own share and projecting again would double it.
   */
  const budgetRelevant = money && (status === 'available' || (status === 'reserved' && !mine));
  const projection = budgetRelevant
    ? projectBudget({
        settings,
        viewerUid,
        wishes,
        shareCents: amountCents ?? price ?? 0,
        priceCents: price,
      })
    : null;
  const budgetBlocked = Boolean(projection?.exceeds && projection.strict);

  return (
    <Sheet
      open={open}
      title={t('reserve.title')}
      onClose={onClose}
      footer={
        <>
          {status === 'available' ? (
            <button
              type="button"
              disabled={busy || budgetBlocked}
              onClick={() =>
                void run(() =>
                  reserveWish({
                    groupId,
                    wishId: wish.id,
                    uid: viewerUid,
                    alias: `#${buyers.length + 1}`,
                    amountCents,
                    openForMoreCollaborators: withOthers && keepOpen,
                  }),
                )
              }
              className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? t('common.saving') : t('reserve.confirm')}
            </button>
          ) : null}

          {status === 'reserved' && !mine && settings.allowCollaborations ? (
            <button
              type="button"
              disabled={busy || budgetBlocked}
              onClick={() =>
                void run(() =>
                  joinWish({
                    groupId,
                    wishId: wish.id,
                    uid: viewerUid,
                    amountCents,
                    maxCollaborators: state?.maxCollaborators ?? settings.maxCollaboratorsPerGift,
                  }),
                )
              }
              className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
            >
              {t('wishes.join')}
            </button>
          ) : null}

          {status === 'reserved' && mine ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => confirmBought({ groupId, wishId: wish.id, uid: viewerUid }))}
              className="touch-target flex-1 rounded-xl bg-success px-4 font-semibold text-surface disabled:opacity-50"
            >
              {t('wishes.markBought')}
            </button>
          ) : null}

          {status === 'reserved' && (state ? canRelease(wish, viewerUid, role).ok : false) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => releaseWish({ groupId, wishId: wish.id }))}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {t('wishes.release')}
            </button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-3">
          <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-primary-soft">
            {wish.imageUrl ? <img src={wish.imageUrl} alt="" className="size-full object-cover" /> : null}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{wish.title}</p>
            <p className="text-xs text-muted">{t('wishes.forName', { name: namesByUid.get(wish.recipientUid) ?? '' })}</p>
            {money && price !== null ? (
              <p className="numeric mt-1 text-sm">
                {t('reserve.total')}: {formatMoney(price, locale)}
              </p>
            ) : null}
          </div>
        </div>

        {status === 'available' && settings.allowCollaborations ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">{t('reserve.mode')}</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="mode"
                checked={!withOthers}
                onChange={() => {
                  setWithOthers(false);
                  if (money && price !== null) setAmount((price / 100).toFixed(2));
                }}
              />
              {t('reserve.solo')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="mode"
                checked={withOthers}
                onChange={() => {
                  setWithOthers(true);
                  if (money && price !== null) {
                    const share = splitEvenly(price, 2)[0] ?? price;
                    setAmount((share / 100).toFixed(2));
                  }
                }}
              />
              {t('reserve.withOthers')}
            </label>
            {withOthers ? (
              <label className="flex items-center gap-2 pl-6 text-sm text-muted">
                <input type="checkbox" checked={keepOpen} onChange={(event) => setKeepOpen(event.target.checked)} />
                {t('reserve.keepOpen')}
              </label>
            ) : null}
          </fieldset>
        ) : null}

        {money ? (
          <div className="space-y-2 rounded-xl bg-neutral p-3">
            <label className="block text-sm font-semibold">
              {t('reserve.amountMine')}
              <input
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                className={`numeric mt-1 ${inputClass}`}
              />
            </label>
            {proposed.length > 1 ? (
              <p className="numeric text-xs text-muted">
                {t('reserve.splitEven')}: {proposed.map((cents) => formatMoney(cents, locale)).join(' · ')}
              </p>
            ) : null}
            {price !== null && amountCents !== null && amountCents < price && status === 'available' ? (
              <p className="numeric text-xs text-warning">
                {t('reserve.incomplete', { amount: formatMoney(price - amountCents, locale) })}
              </p>
            ) : null}
            {price !== null && amountCents !== null && amountCents > price && status === 'available' ? (
              <p className="numeric text-xs text-muted">
                {t('reserve.splitOver', { amount: formatMoney(amountCents - price, locale) })}
              </p>
            ) : null}
            {projection ? (
              <div className="space-y-1 border-t border-border pt-2 text-xs">
                <p className="text-muted">
                  {t('reserve.budgetTitle', {
                    scope: t(projection.scope === 'person' ? 'settings.scope.person' : 'settings.scope.gift'),
                  })}
                  : <span className="numeric">{formatMoney(projection.limitCents, locale)}</span>
                </p>
                {projection.scope === 'person' && projection.committedCents > 0 ? (
                  <p className="text-muted">
                    {t('reserve.budgetCommitted', {
                      amount: formatMoney(projection.committedCents, locale),
                    })}
                  </p>
                ) : null}
                {projection.exceeds ? (
                  <p className={projection.strict ? 'text-danger' : 'text-warning'}>
                    {t(projection.strict ? 'reserve.budgetBlocked' : 'reserve.budgetOver', {
                      amount: formatMoney(Math.abs(projection.remainingCents), locale),
                    })}
                  </p>
                ) : (
                  <p className="text-muted">
                    {t('reserve.budgetLeft', {
                      amount: formatMoney(projection.remainingCents, locale),
                    })}
                  </p>
                )}
                {projection.belowMinimum && settings.minBudgetCents !== null ? (
                  <p className="text-muted">
                    {t('reserve.belowMin', { amount: formatMoney(settings.minBudgetCents, locale) })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {buyers.length > 0 ? (
          <div>
            <p className="text-sm font-semibold">{t('reserve.buyersTitle')}</p>
            <ul className="mt-2 space-y-1">
              {buyers.map((buyer) => (
                <li key={buyer.uid} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">
                    {buyer.uid === viewerUid
                      ? viewerName
                      : settings.visibilityMode === 'visual'
                        ? (namesByUid.get(buyer.uid) ?? buyer.alias)
                        : buyer.alias}
                  </span>
                  <span className="flex items-center gap-2">
                    {money && buyer.amountCents !== null ? (
                      <span className="numeric text-xs text-muted">{formatMoney(buyer.amountCents, locale)}</span>
                    ) : null}
                    {buyer.uid === viewerUid || role !== 'member' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void setBuyerPaid({
                            groupId,
                            wishId: wish.id,
                            uid: buyer.uid,
                            paid: !buyer.paid,
                          })
                        }
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          buyer.paid ? 'bg-success text-surface' : 'bg-neutral text-muted'
                        }`}
                      >
                        {buyer.paid ? t('reserve.paid') : t('reserve.pending')}
                      </button>
                    ) : (
                      <span className="text-[11px] uppercase text-muted">
                        {buyer.paid ? t('reserve.paid') : t('reserve.pending')}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {settings.visibilityMode === 'hidden' && buyers.length > 0 ? (
          <p className="text-xs text-muted">{t('reserve.hiddenNotice')}</p>
        ) : null}
      </div>
    </Sheet>
  );
}
