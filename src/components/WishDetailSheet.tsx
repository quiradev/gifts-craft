import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { Sheet, inputClass } from './Sheet';
import { LinkPill } from './LinkPill';
import type { Wish } from '../lib/wishes';
import { canEditWish, canJoin, canRelease, effectiveStatus, isRecipientBlind, projectBudget } from '../lib/wishes';
import { canUndoPurchase } from '../lib/purchaseUndo';
import { formatMoney, splitEvenly } from '../lib/money';
import { SCOPE_KEY } from '../lib/rulesSummary';
import { confirmBought, joinWish, releaseWish, reopenPurchase, reserveWish, setBuyerAmount, setBuyerPaid } from '../data/wishes';
import type { GroupSettings } from '../lib/settings';

/**
 * The wish, in full — and the whole gift lifecycle in the same place: reserve, join, pay your
 * share, mark bought, release.
 *
 * It is one sheet and not two on purpose. The card clamps the notes to two lines and cannot show
 * the category, and opening a *detail* view that could not act — or an *action* view that hid the
 * notes — would mean tapping a gift twice to do one thing. Which parts show depends on the state
 * and on the group rules, never on a hidden element; for the recipient of the list that means the
 * notes and the link, and no price, no status and no buyers, because that is all they receive.
 */
export function WishDetailSheet({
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
  imageSrc = null,
  onError,
  onEdit,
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
  /** The picture, resolved by the list: a stored photo is a data URL, the rest are plain URLs. */
  imageSrc?: string | null;
  onError: (message: string) => void;
  /** Hands the item to the edit form. Absent when the viewer may not rewrite it. */
  onEdit?: (wish: Wish) => void;
}) {
  const { t, locale } = useI18n();
  const [withOthers, setWithOthers] = useState(false);
  const [amount, setAmount] = useState<string>('');
  const [shareDraft, setShareDraft] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const state = wish?.state ?? null;
  const status = wish ? effectiveStatus(wish) : 'available';
  const buyers = state?.buyers ?? [];
  const mine = buyers.find((buyer) => buyer.uid === viewerUid) ?? null;
  const mineUid = mine?.uid ?? null;
  const price = state?.priceCents ?? null;
  const money = settings.enableMoneyTracking;
  /**
   * The recipient of a wish is blind to its buyer space, and they can now open this sheet for their
   * own list. Everything below that only makes sense to somebody who may take a share — the split,
   * the budget, the buyers — is gated on this, not on `state`: an empty money box in front of the
   * person the gift is for is exactly the leak the field whitelist exists to prevent.
   */
  const blind = wish ? isRecipientBlind(wish, viewerUid) : false;
  const canEdit = wish ? canEditWish(wish, viewerUid).ok : false;

  useEffect(() => {
    if (!open) return;
    setWithOthers(false);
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

  /**
   * The row the viewer already owns, in euros. A share is a plan until somebody buys: the third
   * person to join splits what is left, and the real cost usually differs from the guess — so it
   * is editable while the gift is reserved *and* after it is bought, which is the reversible
   * correction the rules already allow (a buyer keeps their own row in step).
   */
  useEffect(() => {
    if (!open) return;
    setShareDraft(mine?.amountCents == null ? '' : (mine.amountCents / 100).toFixed(2));
  }, [open, wish?.id, mineUid, mine?.amountCents]);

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
      const messages: Record<string, string> = {
        collision: t('reserve.alreadyTaken'),
        closed: t('wishes.joinClosed'),
        full: buyersMax !== null
          ? t('wishes.joinFull', { count: buyers.length, max: buyersMax })
          : t('wishes.joinClosed'),
      };
      onError(messages[code ?? ''] ?? t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const amountCents = amount.trim() === '' ? null : Math.round(Number(amount.replace(',', '.')) * 100);

  /**
   * Why the join button may be missing. `canJoin` is the predicate the transaction re-checks, and
   * the sheet now asks it *before* offering the button: a closed reservation or a full one came
   * back as "somebody got there first", which was both wrong and impossible to act on.
   */
  const joinDecision = status === 'reserved' && !mine
    ? canJoin({ settings, wish, viewerUid, wishes })
    : null;
  const joinRefusal = joinDecision && !joinDecision.ok ? joinDecision.code : null;
  const buyersMax = state?.maxCollaborators ?? settings.maxCollaboratorsPerGift;

  /** The share the viewer already owns: empty means "still unknown", never zero. */
  const shareCents = shareDraft.trim() === '' ? null : Math.round(Number(shareDraft.replace(',', '.')) * 100);
  const shareValid = shareDraft.trim() === '' || Number.isFinite(Number(shareDraft.replace(',', '.')));
  const shareChanged = (mine?.amountCents ?? null) !== shareCents;

  /** Saves without closing the sheet: correcting a share is something you may repeat. */
  const saveShare = async () => {
    if (!money || !shareValid || !shareChanged) return;
    setBusy(true);
    try {
      await setBuyerAmount({ groupId, wish, uid: viewerUid, amountCents: shareCents });
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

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
        wishId: wish.id,
        recipientUid: wish.recipientUid,
      })
    : null;
  const budgetBlocked = Boolean(projection?.exceeds && projection.strict);

  return (
    <Sheet
      open={open}
      title={t('wishDetail.title')}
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
                    wish,
                    uid: viewerUid,
                    alias: `#${buyers.length + 1}`,
                    amountCents,
                    openForMoreCollaborators: withOthers,
                  }),
                )
              }
              className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? t('common.saving') : t('reserve.confirm')}
            </button>
          ) : null}

          {status === 'reserved' && !mine && settings.allowCollaborations && joinDecision?.ok ? (
            <button
              type="button"
              disabled={busy || budgetBlocked}
              onClick={() =>
                void run(() =>
                  joinWish({
                    groupId,
                    wish,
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
              onClick={() => void run(() => confirmBought({ groupId, wish, uid: viewerUid }))}
              className="touch-target flex-1 rounded-xl bg-success px-4 font-semibold text-surface disabled:opacity-50"
            >
              {t('wishes.markBought')}
            </button>
          ) : null}

          {/* A purchase closed by mistake comes back to `reserved` with the same buyers; the
              rules let the buyer who marked it (and an admin) write that, and this is the only
              place the app ever offers it. */}
          {wish && canUndoPurchase(wish, viewerUid, role).ok ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const reason = role === 'member' ? null : window.prompt(t('wishes.undoReasonPrompt'));
                if (role !== 'member' && !reason?.trim()) return;
                void run(() => reopenPurchase({
                  groupId, wish, actorUid: viewerUid, isAdmin: role !== 'member', reason,
                }));
              }}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {t('wishes.reopenPurchase')}
            </button>
          ) : null}

          {status === 'reserved' && (state ? canRelease(wish, viewerUid, role).ok : false) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => releaseWish({
                groupId, wish, actorUid: viewerUid, isAdmin: role !== 'member',
              }))}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {t('wishes.release')}
            </button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        {/* What the person actually wrote. The card clamps the notes to two lines and has no room
            for the category, so this is the only place the whole item can be read. */}
        <div className="flex gap-3">
          <div className="size-20 shrink-0 overflow-hidden rounded-xl bg-primary-soft">
            {imageSrc ? (
              <img src={imageSrc} alt="" className="size-full object-cover" />
            ) : (
              <span aria-hidden="true" className="grid size-full place-items-center text-lg font-semibold text-primary">
                {(wish.storeName ?? wish.title).slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold leading-snug">{wish.title || t('wishes.noTitle')}</h3>
            <p className="text-xs text-muted">
              {t('wishes.forName', { name: namesByUid.get(wish.recipientUid) ?? '' })}
            </p>
            {wish.category ? (
              <p className="mt-1 inline-flex rounded-full bg-neutral px-2 py-0.5 text-[11px] uppercase tracking-wide text-muted">
                {wish.category}
              </p>
            ) : null}
            {money && price !== null ? (
              <p className="numeric mt-1 text-sm">
                {t('reserve.total')}: {formatMoney(price, locale)}
              </p>
            ) : null}
          </div>
        </div>

        {wish.description ? (
          <p className="whitespace-pre-line text-sm leading-relaxed">{wish.description}</p>
        ) : null}

        {/* The store's name and the domain, never the raw URL: a pasted link does not wrap and
            would push the sheet around. The pill is the real link here — this is the screen where
            the item is open. */}
        {wish.url ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {wish.storeName ? <span className="min-w-0 truncate text-sm text-muted">{wish.storeName}</span> : null}
            <LinkPill url={wish.url} className="text-xs" />
          </div>
        ) : wish.storeName ? (
          <p className="min-w-0 truncate text-sm text-muted">{wish.storeName}</p>
        ) : null}

        {canEdit && onEdit ? (
          <button
            type="button"
            onClick={() => onEdit(wish)}
            className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-muted"
          >
            {t('common.edit')}
          </button>
        ) : null}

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
            {/* Choosing to share it is what leaves the reservation open. Before, "con más gente"
                still needed a second tick nobody explained, and a reservation that looked shared
                was closed to everybody else. */}
            <p className="pl-6 text-xs text-muted">
              {t(withOthers ? 'reserve.withOthersHint' : 'reserve.soloHint')}
            </p>
          </fieldset>
        ) : null}

        {money && !blind ? (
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
            {/* An empty amount is a valid reservation: the split is settled when the price is
                known. Saying it out loud is cheaper than a validator nobody understands. */}
            {amount.trim() === '' ? (
              <p className="text-xs text-muted">{t('reserve.amountOptional')}</p>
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
                {projection.limitCents !== null && projection.remainingCents !== null ? (
                  <>
                    <p className="text-muted">
                      {t('reserve.budgetTitle', { scope: t(SCOPE_KEY[projection.scope]) })}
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
                  </>
                ) : null}
                {/* The brake blocks whatever the anchor's flexibility, so it is said in the
                    blocking tone even in flexible mode. */}
                {projection.exceedsCap && projection.capCents !== null ? (
                  <p className="text-danger">
                    {t('reserve.budgetBlocked', {
                      amount: formatMoney(projection.totalCents - projection.capCents, locale),
                    })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Why there is no join button. Without this, a closed reservation or a full one answered
            "somebody got there first" and looked like a race that never happened. */}
        {joinRefusal ? (
          <p role="status" className="rounded-xl bg-neutral px-3 py-2 text-xs text-muted">
            {joinRefusal === 'full'
              ? t('wishes.joinFull', { count: buyers.length, max: buyersMax ?? buyers.length })
              : joinRefusal === 'gift_limit_reached'
                ? t('wishes.giftLimit', { max: settings.maxGifts ?? 0 })
                : t('wishes.joinClosed')}
          </p>
        ) : null}

        {/* A share is a plan, and the real cost is known later: the row is yours to correct,
            before and after the purchase. Empty is "not decided yet", not zero. */}
        {money && mine && !blind ? (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <label className="block text-sm font-semibold">
              {t('reserve.shareMine')}
              <input
                value={shareDraft}
                onChange={(event) => setShareDraft(event.target.value)}
                inputMode="decimal"
                className={`numeric mt-1 ${inputClass}`}
              />
            </label>
            <p className="text-xs text-muted">
              {status === 'bought' ? t('reserve.shareHintBought') : t('reserve.shareHint')}
            </p>
            {!shareValid ? <p className="text-xs text-danger">{t('reserve.amountInvalid')}</p> : null}
            <button
              type="button"
              disabled={busy || !shareValid || !shareChanged}
              onClick={() => void saveShare()}
              className="touch-target rounded-xl bg-secondary px-4 text-sm font-semibold text-neutral disabled:opacity-50"
            >
              {busy ? t('common.saving') : t('reserve.shareSave')}
            </button>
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
                            wish,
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
