import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { Sheet, inputClass } from './Sheet';
import { LinkPill } from './LinkPill';
import { WishThumb } from './WishThumb';
import { ImageLightbox } from './ImageLightbox';
import { Icon } from './Icon';
import { MessageThread } from './MessageThread';
import {
  addWishComment,
  deleteWishComment,
  editWishComment,
  subscribeWishComments,
} from '../data/rooms';
import type { WishComment } from '../data/rooms';
import { buyerAliasFor, commentAliasFor, coordinationAvailable } from '../lib/coordination';
import type { Wish } from '../lib/wishes';
import {
  canChangeSharing,
  canEditWish,
  canJoin,
  canLeaveGift,
  canMarkBought,
  canMarkPaid,
  effectiveStatus,
  isRecipientBlind,
  projectBudget,
  suggestedShareCents,
} from '../lib/wishes';
import { canUndoPurchase } from '../lib/purchaseUndo';
import { formatMoney, splitEvenly } from '../lib/money';
import { SCOPE_KEY } from '../lib/rulesSummary';
import {
  confirmBought,
  joinWish,
  leaveWish,
  reopenPurchase,
  reserveWish,
  setBuyerAmount,
  setBuyerPaid,
  setSharing,
} from '../data/wishes';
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
  /**
   * The purchase step: the sheet asks what the present really cost before closing it, because the
   * total is what re-spreads everybody's row (`confirmBought`). One step inside this sheet, not a
   * second dialog on top of it — the same shape as deleting a wish.
   */
  const [confirming, setConfirming] = useState(false);
  const [realTotal, setRealTotal] = useState<string>('');
  /** Quién puso el dinero: el que marca la compra es el pagador; no se elige entre compradores. */
  const [payerUid, setPayerUid] = useState<string>('');
  /** Paso para que cada comprador confirme lo que ha puesto y que ya ha pagado. */
  const [paying, setPaying] = useState(false);
  const [payDraft, setPayDraft] = useState<string>('');
  const [payBusy, setPayBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Dos vistas dentro del mismo modal: la ficha y la subventana de comentarios. */
  const [view, setView] = useState<'main' | 'comments'>('main');
  const [comments, setComments] = useState<WishComment[]>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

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
  /** Coordinación: comentarios disponibles en cualquier modalidad que no sea amigo invisible. */
  const coordination = coordinationAvailable(settings) && !blind;
  /** Identidad fija en los comentarios: `Comprador #N` si está apuntado; su nombre si solo quiere entrar. */
  const myBuyerAlias = buyerAliasFor(buyers, viewerUid);
  const myCommentAlias = commentAliasFor({ buyers, uid: viewerUid, fallbackName: viewerName });
  /**
   * Los comentarios existen en cuanto hay una reserva (aunque sea de una sola persona): quien
   * reservó en solitario puede recibir ahí a alguien que quiera participar y contestarle. La
   * ventana la ven todos los miembros menos el destinatario; los compradores hablan como
   * `Comprador #N` y quien no está apuntado, con su nombre.
   */
  const canComment = coordination && buyers.length >= 1;
  const commentsView = view === 'comments';
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setWithOthers(false);
    setConfirming(false);
    setPayerUid('');
    setPaying(false);
    setPayDraft('');
    setView('main');
    setComments([]);
    setCommentDraft('');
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

  /**
   * What the purchase step starts at: the wish's own total when there is one, and otherwise the sum
   * of what the rows planned — which is the only estimate anybody has when nobody wrote a price.
   */
  const plannedTotal = useMemo(() => {
    if (price !== null) return price;
    const planned = buyers.reduce<number>((sum, buyer) => sum + (buyer.amountCents ?? 0), 0);
    return planned > 0 ? planned : null;
  }, [price, buyers]);

  const proposed = useMemo(() => {
    if (!money || price === null) return [];
    const headcount = Math.max(buyers.length + (mine ? 0 : 1), 1);
    return splitEvenly(price, headcount);
  }, [money, price, buyers.length, mine]);

  // Los comentarios solo se escuchan cuando la subventana está abierta: no hacen falta en la ficha.
  const commentsOpen = open && view === 'comments';
  // Por referencia: quien monta pasa un `onError` nuevo en cada render y con él en las deps la
  // suscripción se reabría y vaciaba la lista cada vez que llegaba un snapshot del tablero.
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    if (!commentsOpen || !wish) return;
    setComments([]);
    return subscribeWishComments(
      groupId,
      wish,
      setComments,
      () => onErrorRef.current(tRef.current('error.generic')),
    );
    // La ruta del regalo la fijan estos campos; el objeto `wish` cambia en cada snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commentsOpen, groupId, wish?.id, wish?.type, wish?.recipientUid, wish?.createdByUid]);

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
        'permission-denied': t('wishForm.rulesStale'),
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
  /** Any buyer may close the purchase they paid for; leaving is your own row. */
  const isAdmin = role !== 'member';
  const markDecision = canMarkBought(wish, { viewerUid });
  const leaveDecision = canLeaveGift(wish, viewerUid);
  const shareDecision = canChangeSharing(wish, viewerUid);
  const undoDecision = canUndoPurchase(wish, { viewerUid, isAdmin });
  const canPay = canMarkPaid(wish, viewerUid).ok;
  const payerValid = buyers.some((buyer) => buyer.uid === payerUid);
  const payCents = payDraft.trim() === '' ? null : Math.round(Number(payDraft.replace(',', '.')) * 100);
  const payValid =
    payCents !== null && Number.isFinite(Number(payDraft.replace(',', '.'))) && payCents >= 0;
  /** The purchase step's total, in cents; empty means "not filled in yet", never zero. */
  const realTotalCents = realTotal.trim() === ''
    ? null
    : Math.round(Number(realTotal.replace(',', '.')) * 100);
  const realTotalEmpty = realTotal.trim() === '';
  const realTotalValid =
    !realTotalEmpty &&
    Number.isFinite(Number(realTotal.replace(',', '.'))) &&
    realTotalCents !== null &&
    realTotalCents >= 0;
  const joinRefusal = joinDecision && !joinDecision.ok ? joinDecision.code : null;
  const buyersMax = state?.maxCollaborators ?? settings.maxCollaboratorsPerGift;

  /** The share the viewer already owns: empty means "still unknown", never zero. */
  const shareCents = shareDraft.trim() === '' ? null : Math.round(Number(shareDraft.replace(',', '.')) * 100);
  const shareValid = shareDraft.trim() === '' || Number.isFinite(Number(shareDraft.replace(',', '.')));
  const shareChanged = (mine?.amountCents ?? null) !== shareCents;

  /**
   * Opening or closing the reservation, without closing the sheet: it is a switch, not a one-way
   * action, and going back and forth to the board to flip it was the complaint.
   */
  const changeSharing = async (next: boolean) => {
    setBusy(true);
    try {
      await setSharing({ groupId, wish, actorUid: viewerUid, open: next });
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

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

  /** Confirm what I put in and that I have already paid my share of a bought gift. */
  const confirmPaid = async () => {
    if (!payValid || payCents === null) return;
    setPayBusy(true);
    try {
      await setBuyerPaid({ groupId, wish, uid: viewerUid, paid: true, amountCents: payCents });
      setPaying(false);
    } catch {
      onError(t('error.generic'));
    } finally {
      setPayBusy(false);
    }
  };

  const unmarkPaid = async () => {
    setPayBusy(true);
    try {
      await setBuyerPaid({ groupId, wish, uid: viewerUid, paid: false });
    } catch {
      onError(t('error.generic'));
    } finally {
      setPayBusy(false);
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

  const sendComment = async () => {
    if (!wish || !canComment || commentBusy) return;
    const text = commentDraft.trim();
    if (!text) return;
    setCommentBusy(true);
    try {
      await addWishComment({
        groupId,
        wish,
        authorUid: viewerUid,
        alias: myCommentAlias,
        text,
      });
      setCommentDraft('');
    } catch (error) {
      const code = (error as { code?: string }).code;
      onError(code === 'permission-denied' ? t('wishForm.rulesStale') : t('error.generic'));
    } finally {
      setCommentBusy(false);
    }
  };

  const notifyBought = async () => {
    if (!wish || !myBuyerAlias || !canComment || commentBusy) return;
    setCommentBusy(true);
    try {
      await addWishComment({
        groupId,
        wish,
        authorUid: viewerUid,
        alias: myBuyerAlias,
        text: t('comments.alreadyBoughtText'),
      });
    } catch {
      onError(t('error.generic'));
    } finally {
      setCommentBusy(false);
    }
  };

  const hasDrafts =
    commentDraft.trim().length > 0 ||
    amount.trim().length > 0 ||
    shareDraft.trim().length > 0 ||
    realTotal.trim().length > 0 ||
    payDraft.trim().length > 0 ||
    withOthers ||
    payerUid.length > 0;
  return (
    <Sheet
      open={open}
      title={t('wishDetail.title')}
      onClose={onClose}
      dirty={hasDrafts}
      footer={
        commentsView ? (
          <div className="flex w-full items-center gap-2">
            <input
              value={commentDraft}
              onChange={(event) => setCommentDraft(event.target.value.slice(0, 500))}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void sendComment();
                }
              }}
              maxLength={500}
              disabled={!canComment}
              placeholder={
                canComment
                  ? t('comments.placeholder', { alias: myCommentAlias })
                  : t('comments.notBuyer')
              }
              className="min-w-0 flex-1 rounded-full border border-border bg-neutral px-4 py-2.5 text-sm focus:border-secondary focus:outline-none disabled:opacity-60"
            />
            <button
              type="button"
              aria-label={t('comments.send')}
              title={t('comments.send')}
              disabled={commentBusy || !canComment || commentDraft.trim() === ''}
              onClick={() => void sendComment()}
              className="touch-target grid size-11 shrink-0 place-items-center rounded-full text-white disabled:opacity-40"
              style={{ backgroundColor: '#C43D1D' }}
            >
              <Icon name="send" size={19} />
            </button>
          </div>
        ) : confirming ? (
          <>
            <button
              type="button"
              disabled={busy || !realTotalValid || !payerValid}
              onClick={() =>
                void run(() =>
                  confirmBought({
                    groupId,
                    wish,
                    uid: viewerUid,
                    priceCents: realTotalCents,
                    payerUid,
                  }),
                )
              }
              className="touch-target flex-1 rounded-xl bg-success px-4 font-semibold text-surface disabled:opacity-50"
            >
              {busy ? t('common.saving') : t('reserve.boughtConfirm')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
          </>
        ) : (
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

          {/* Closing the purchase is the payer's act: only a buyer of it can mark it, and the
              total they write is the real one. An admin can undo a mistake, not close someone
              else's — that would force them to type a price they are not allowed to see. */}
          {markDecision.ok ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPayerUid(mine?.uid ?? '');
                setRealTotal(plannedTotal === null ? '' : (plannedTotal / 100).toFixed(2));
                setConfirming(true);
              }}
              className="touch-target flex-1 rounded-xl bg-success px-4 font-semibold text-surface disabled:opacity-50"
            >
              {t('wishes.markBought')}
            </button>
          ) : null}

          {/* A purchase closed by mistake comes back to `reserved` with the same buyers, and any
              member can undo it. The ledger keeps the actor. */}
          {undoDecision.ok ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => reopenPurchase({ groupId, wish, actorUid: viewerUid }))}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {t('wishes.reopenPurchase')}
            </button>
          ) : null}

          {status === 'reserved' && !markDecision.ok ? (
            <p className="text-xs text-muted">{t('wishes.markBoughtOnlyPayer')}</p>
          ) : null}

          {/* Your row, and only yours: this used to be "Liberar", which emptied the reservation
              including everybody else's part. */}
          {leaveDecision.ok ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => leaveWish({ groupId, wish, actorUid: viewerUid }))}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {buyers.length > 1 ? t('wishes.leaveGift') : t('wishes.leaveGiftSolo')}
            </button>
          ) : null}
        </>
        )
      }
    >
      <div className="space-y-4">
        {/* The purchase, step by step: the total first, because it is what re-spreads the rows.
            The payer is whoever is closing it — the form no longer lets someone else be named. */}
        {!commentsView && confirming ? (
          <div className="space-y-2 rounded-xl border border-success/40 bg-neutral p-3">
            <p className="text-sm font-semibold">{t('reserve.boughtTitle')}</p>
            <label className="block text-sm">
              {t('reserve.boughtTotal')}
              <input
                value={realTotal}
                onChange={(event) => setRealTotal(event.target.value)}
                inputMode="decimal"
                autoFocus
                className={`numeric mt-1 ${inputClass}`}
              />
            </label>
            <p className="text-xs text-muted">{t('reserve.boughtHint')}</p>
            {realTotalEmpty ? (
              <p className="text-xs text-danger">{t('reserve.boughtAmountRequired')}</p>
            ) : !realTotalValid ? (
              <p className="text-xs text-danger">{t('reserve.amountInvalid')}</p>
            ) : null}
          </div>
        ) : null}

        {/* What the person actually wrote. The card clamps the notes to two lines and has no room
            for the category, so this is the only place the whole item can be read. */}
        <div className="flex gap-3">
          <WishThumb
            wish={wish}
            src={imageSrc}
            className="size-24"
            onImageClick={setLightboxSrc}
          />
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold leading-snug">{wish.title || t('wishes.noTitle')}</h3>
            <p className="text-xs text-muted">
              {t('wishes.forName', { name: namesByUid.get(wish.recipientUid) ?? '' })}
              {!blind
                ? ` · ${t('wishDetail.total', {
                    price: money && price !== null ? formatMoney(price, locale) : t('wishes.noPrice'),
                  })}`
                : ''}
            </p>
            {wish.category ? (
              <p className="mt-1 inline-flex rounded-full bg-neutral px-2 py-0.5 text-[11px] uppercase tracking-wide text-muted">
                {wish.category}
              </p>
            ) : null}
          </div>
        </div>

        {commentsView ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
              <button
                type="button"
                onClick={() => setView('main')}
                className="touch-target -ml-1 flex items-center gap-1 rounded-lg px-1 py-1 text-sm text-muted hover:text-secondary"
              >
                <Icon name="arrow_back" size={18} />
                {t('comments.back')}
              </button>
              {canComment ? (
                <span className="truncate text-xs text-muted">
                  {t('comments.identity', { alias: myCommentAlias })}
                </span>
              ) : null}
            </div>

            {!canComment ? (
              <p className="rounded-xl bg-neutral px-3 py-2 text-xs text-muted">{t('comments.notBuyer')}</p>
            ) : myBuyerAlias ? (
              <button
                type="button"
                disabled={commentBusy}
                onClick={() => void notifyBought()}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-secondary hover:border-secondary disabled:opacity-50"
              >
                <Icon name="campaign" size={16} />
                {t('comments.alreadyBought')}
              </button>
            ) : (
              <button
                type="button"
                disabled={commentBusy}
                onClick={() => setCommentDraft(t('comments.wantToJoinText'))}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-secondary hover:border-secondary disabled:opacity-50"
              >
                <Icon name="group_add" size={16} />
                {t('comments.wantToJoin')}
              </button>
            )}

            {comments.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-center text-sm text-muted">
                {t('comments.empty')}
              </p>
            ) : (
              <MessageThread
                messages={comments}
                viewerUid={viewerUid}
                resolveAlias={(message) => message.alias}
                busy={commentBusy}
                onEdit={async (commentId, text) => {
                  try {
                    await editWishComment({ groupId, wish, commentId, text });
                  } catch {
                    onError(t('error.generic'));
                  }
                }}
                onDelete={async (commentId) => {
                  try {
                    await deleteWishComment({ groupId, wish, commentId });
                  } catch {
                    onError(t('error.generic'));
                  }
                }}
              />
            )}
          </div>
        ) : (
        <>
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

        {/* One amount field at a time. Before the reservation (or when joining) this is the plan
            you bring; once you are in, the only editable number is your own row (`reserve.shareMine`
            below). Two boxes called "my share" was what the owner could not tell apart. */}
        {money && !blind && (status === 'available' || (status === 'reserved' && !mine && joinDecision?.ok)) ? (
          <div className="space-y-2 rounded-xl bg-neutral p-3">
            <label className="block text-sm font-semibold">
              {!settings.allowCollaborations || (status === 'available' && !withOthers)
                ? t('wishDetail.costFinally')
                : t('reserve.amountMine')}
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
        {money && mine && !blind && !confirming ? (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <label className="block text-sm font-semibold">
              {buyers.length === 1 ? t('reserve.costMine') : t('reserve.shareMine')}
              <input
                value={shareDraft}
                onChange={(event) => setShareDraft(event.target.value)}
                inputMode="decimal"
                className={`numeric mt-1 ${inputClass}`}
              />
            </label>
            <p className="text-xs text-muted">
              {buyers.length === 1
                ? t('reserve.costHint')
                : status === 'bought'
                  ? t('reserve.shareHintBought')
                  : t('reserve.shareHint')}
            </p>
            {!shareValid ? <p className="text-xs text-danger">{t('reserve.amountInvalid')}</p> : null}
            <button
              type="button"
              disabled={busy || !shareValid || !shareChanged}
              onClick={() => void saveShare()}
              className="touch-target rounded-xl bg-secondary px-4 text-sm font-semibold text-neutral disabled:opacity-50"
            >
              {busy
                ? t('common.saving')
                : buyers.length === 1
                  ? t('reserve.costSave')
                  : t('reserve.shareSave')}
            </button>
          </div>
        ) : null}

        {/* "Solo yo" ↔ "con más gente", in both directions and after the fact. Closing it never
            removes the people already in — that is "quitar mi participación", below. */}
        {mine && status === 'reserved' && settings.allowCollaborations && shareDecision.ok ? (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <p className="text-sm font-semibold">{t('reserve.sharing')}</p>
            <div role="group" aria-label={t('reserve.sharing')} className="flex gap-1.5">
              {[false, true].map((open) => (
                <button
                  key={String(open)}
                  type="button"
                  disabled={busy}
                  aria-pressed={(state?.openForMoreCollaborators ?? false) === open}
                  onClick={() => void changeSharing(open)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-50 ${
                    (state?.openForMoreCollaborators ?? false) === open
                      ? 'bg-secondary text-white'
                      : 'border border-border text-muted hover:border-secondary'
                  }`}
                >
                  {t(open ? 'reserve.withOthers' : 'reserve.solo')}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">
              {t(state?.openForMoreCollaborators ? 'reserve.withOthersHint' : 'reserve.soloHint')}
            </p>
          </div>
        ) : null}

        {/* Confirmar el pago: solo con el regalo ya comprado y solo la propia fila. Aquí se sugiere
            lo que queda por repartir y se puede corregir con lo que cada uno puso de verdad. */}
        {paying && canPay && status === 'bought' ? (
          <div className="space-y-2 rounded-xl border border-success/40 bg-neutral p-3">
            <p className="text-sm font-semibold">{t('reserve.payTitle')}</p>
            <label className="block text-sm">
              {t('reserve.payAmount')}
              <input
                value={payDraft}
                onChange={(event) => setPayDraft(event.target.value)}
                inputMode="decimal"
                autoFocus
                className={`numeric mt-1 ${inputClass}`}
              />
            </label>
            <p className="text-xs text-muted">{t('reserve.payHint')}</p>
            {!payValid ? <p className="text-xs text-danger">{t('reserve.amountInvalid')}</p> : null}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={payBusy || !payValid}
                onClick={() => void confirmPaid()}
                className="touch-target flex-1 rounded-xl bg-success px-4 text-sm font-semibold text-surface disabled:opacity-50"
              >
                {payBusy ? t('common.saving') : t('reserve.payConfirm')}
              </button>
              <button
                type="button"
                disabled={payBusy}
                onClick={() => setPaying(false)}
                className="touch-target rounded-xl border border-border px-4 text-sm text-muted disabled:opacity-50"
              >
                {t('common.cancel')}
              </button>
            </div>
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
                    {/* `paid` solo existe con el regalo comprado. Antes de eso no se pinta nada:
                        un «Pendiente» pulsable en una reserva parecía marcar la compra. */}
                    {status === 'bought' ? (
                      buyer.uid === viewerUid && canPay ? (
                        buyer.paid ? (
                          <button
                            type="button"
                            disabled={payBusy}
                            onClick={() => void unmarkPaid()}
                            title={t('reserve.unmarkPaid')}
                            className="rounded-full bg-success px-2 py-0.5 text-[11px] font-semibold uppercase text-surface disabled:opacity-50"
                          >
                            {t('reserve.paid')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={payBusy}
                            onClick={() => {
                              const suggested = state ? suggestedShareCents(state, viewerUid) : null;
                              const base = suggested ?? mine?.amountCents ?? null;
                              setPayDraft(base === null ? '' : (base / 100).toFixed(2));
                              setPaying(true);
                            }}
                            title={t('reserve.markPaidHint')}
                            className="rounded-full bg-neutral px-2 py-0.5 text-[11px] font-semibold uppercase text-muted disabled:opacity-50"
                          >
                            {t('reserve.pending')}
                          </button>
                        )
                      ) : (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            buyer.paid ? 'bg-success text-surface' : 'bg-neutral text-muted'
                          }`}
                        >
                          {buyer.paid ? t('reserve.paid') : t('reserve.pending')}
                        </span>
                      )
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {settings.visibilityMode === 'hidden' && buyers.length > 0 ? (
          <p className="text-xs text-muted">{t('reserve.hiddenNotice')}</p>
        ) : null}

        {/* La puerta a la subventana de comentarios, al final de la tarjeta y antes del botón
            principal. Sin contador: `Ir a comentarios`, nunca `(3)`. */}
        {canComment ? (
          <button
            type="button"
            onClick={() => setView('comments')}
            className="flex w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm font-semibold text-secondary hover:border-secondary"
          >
            <Icon name="chat_bubble_outline" size={19} className="text-primary" />
            <span className="min-w-0 flex-1 truncate text-left">{t('comments.open')}</span>
            <Icon name="chevron_right" size={18} className="text-muted" />
          </button>
        ) : null}
        </>
        )}
      </div>

      <ImageLightbox open={!!lightboxSrc} onClose={() => setLightboxSrc(null)} src={lightboxSrc!} alt={wish.title || ''} />
    </Sheet>
  );
}
