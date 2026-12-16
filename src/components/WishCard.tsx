import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { Icon } from './Icon';
import { LinkPill } from './LinkPill';
import { formatMoney } from '../lib/money';
import { effectiveStatus, isIdeaWish, isRecipientBlind, visibleBuyers, wishImageSrc } from '../lib/wishes';
import type { Wish } from '../lib/wishes';
import type { GroupSettings } from '../lib/settings';

export const STATUS_STYLE: Record<string, string> = {
  available: 'bg-neutral text-muted',
  reserved: 'bg-tertiary text-secondary',
  bought: 'bg-success text-surface',
};

const STATUS_LABEL: Record<string, TranslationKey> = {
  available: 'wishes.status.available',
  reserved: 'wishes.status.reserved',
  bought: 'wishes.status.bought',
};

/**
 * A wish card. The whole card is one button: it opens the wish in full (`WishDetailSheet`), which is
 * also where the lifecycle actions live. A card is a *summary* — the notes clamped to two lines, no
 * category, no room for the link — so the only honest thing a tap can do is show the whole item. A
 * second "I will get this" button here would be a second door into the same sheet, labelled before
 * the person has read what the thing is.
 *
 * The card therefore holds no links either: an `<a>` inside a `<button>` is not valid HTML, and the
 * store link is one tap away in the sheet. What a tap does is the same everywhere on the card.
 *
 * Two different absences look alike in the data and must not look alike here:
 *   - `isRecipientBlind` — the viewer is the person the gift is for. No status, no buyers, no
 *     price; the absence is the design, not a hidden element.
 *   - `state === null` on somebody else's card — the buyer space has not been watched yet
 *     (the listener opens when the card approaches the screen). Nothing is known yet, so the
 *     card shows no status and no price placeholder.
 */
export function WishCard({
  wish,
  settings,
  viewerUid,
  namesByUid,
  canEdit = false,
  imageSrc,
  onWatch,
  onOpen,
  onEdit,
}: {
  wish: Wish;
  settings: GroupSettings;
  viewerUid: string;
  namesByUid: Map<string, string>;
  /**
   * The viewer may rewrite this item — the recipient of the list, or whoever wrote it
   * (`canEditWish`). Note that it is independent of `blind`: the recipient of a wish is blind to
   * its buyer space and still owns the list item.
   */
  canEdit?: boolean;
  /**
   * The picture to paint, already resolved by the list: a photo the person picked off their phone
   * arrives as a data URL fetched per wish, and the link's `og:image` is a plain URL. Absent means
   * "resolve it yourself", which is right for a wish without a stored photo.
   */
  imageSrc?: string | null;
  /** Called once, when the card first approaches the viewport. */
  onWatch?: (wishId: string) => void;
  onOpen: (wish: Wish) => void;
  onEdit?: (wish: Wish) => void;
}) {
  const { t, locale } = useI18n();
  const cardRef = useRef<HTMLElement | null>(null);

  /**
   * The buyer space of a wish is its own document, so it is subscribed per card — but only when
   * the card is near the screen. A hundred-wish board then loads the states of what is being
   * looked at, not a hundred.
   */
  useEffect(() => {
    if (!onWatch) return;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      onWatch(wish.id);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onWatch(wish.id);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [onWatch, wish.id]);

  const blind = isRecipientBlind(wish, viewerUid);
  const loaded = wish.state !== null;
  const buyers = visibleBuyers({ settings, wish, viewerUid });
  const price = wish.state?.priceCents ?? null;
  const image = imageSrc ?? wishImageSrc(wish, null);

  return (
    <article ref={cardRef} className="rounded-2xl border border-border bg-surface">
      <button
        type="button"
        onClick={() => onOpen(wish)}
        aria-label={t('wishes.openLabel', { title: wish.title || t('wishes.noTitle') })}
        className="flex w-full gap-3 rounded-2xl p-3 text-left"
      >
        <span className="size-20 shrink-0 overflow-hidden rounded-xl bg-primary-soft">
          {image ? (
            <img src={image} alt="" className="size-full object-cover" loading="lazy" />
          ) : (
            <span className="grid size-full place-items-center text-lg font-semibold text-primary">
              {(wish.storeName ?? wish.title).slice(0, 2).toUpperCase()}
            </span>
          )}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className="line-clamp-2 text-sm font-semibold">{wish.title || t('wishes.noTitle')}</span>
            {isIdeaWish(wish) ? (
              // An idea is not "available" or "reserved": nobody can reserve it, and its status is
              // not the viewer's business either. What matters is *why* it looks different.
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-secondary"
                title={t('wishes.ideaHint')}
              >
                <Icon name="lock" size={12} />
                {t('wishes.idea')}
              </span>
            ) : !blind && effectiveStatus(wish) !== 'unknown' && wish.state !== null ? (
              <span
                className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                  STATUS_STYLE[effectiveStatus(wish)] ?? STATUS_STYLE.available
                }`}
              >
                {t(STATUS_LABEL[effectiveStatus(wish)] ?? 'wishes.status.available')}
              </span>
            ) : null}
          </span>

          {wish.description ? (
            <span className="mt-1 block line-clamp-2 text-sm text-muted">{wish.description}</span>
          ) : null}

          <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {settings.enableMoneyTracking && !isIdeaWish(wish) ? (
              <span className="numeric">
                {price !== null
                  ? formatMoney(price, locale)
                  : loaded
                    ? t('wishes.noPrice')
                    : // Not watched yet: unknown is not the same as "no price".
                      null}
              </span>
            ) : null}
            {/* The link, as a pill with its domain: a pasted URL is a few hundred characters with
                no spaces in it, so the card could not wrap it and paid for it with its layout.
                Tapping the card opens the item, and there the pill *is* the link. */}
            {wish.url ? (
              <LinkPill url={wish.url} label={wish.storeName} interactive={false} />
            ) : wish.storeName ? (
              <span className="min-w-0 truncate">{wish.storeName}</span>
            ) : null}
            {wish.priority !== null ? (
              <span
                className="inline-flex items-center gap-0.5"
                aria-label={t('wishes.priority', { n: wish.priority })}
                title={t('wishes.priority', { n: wish.priority })}
              >
                {[1, 2, 3, 4, 5].map((mark) => (
                  <span
                    key={mark}
                    className={`size-1.5 rounded-full ${mark <= wish.priority! ? 'bg-secondary' : 'bg-border'}`}
                  />
                ))}
              </span>
            ) : null}
          </span>

          {!blind && loaded && buyers.length > 0 ? (
            <span className="mt-1 block truncate text-xs text-muted">
              {buyers
                .map((buyer) =>
                  buyer.isMe
                    ? t('wishes.you')
                    : buyer.label.startsWith('#')
                      ? `${t('wishes.buyers', { count: '' }).trim()}${buyer.label.replace('#', '')}`
                      : (namesByUid.get(buyer.uid) ?? buyer.label),
                )
                .join(' · ')}
            </span>
          ) : null}
        </span>
      </button>

      {canEdit && onEdit ? (
        <div className="flex justify-end px-2 pb-2">
          <button
            type="button"
            onClick={() => onEdit(wish)}
            aria-label={t('wishes.editLabel', { title: wish.title || t('wishes.noTitle') })}
            title={t('common.edit')}
            className="touch-target grid size-9 place-items-center rounded-full text-muted hover:text-secondary"
          >
            <Icon name="edit" size={18} />
          </button>
        </div>
      ) : null}
    </article>
  );
}
