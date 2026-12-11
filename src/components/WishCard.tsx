import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { formatMoney } from '../lib/money';
import { effectiveStatus, visibleBuyers } from '../lib/wishes';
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
 * A wish card. When `state` is null the viewer is the recipient (or has no access): the
 * card then carries no status, no buyers and no action — the absence is the design, not
 * a hidden element.
 */
export function WishCard({
  wish,
  settings,
  viewerUid,
  namesByUid,
  onOpen,
}: {
  wish: Wish;
  settings: GroupSettings;
  viewerUid: string;
  namesByUid: Map<string, string>;
  onOpen: (wish: Wish) => void;
}) {
  const { t, locale } = useI18n();
  const blind = wish.state === null;
  const status = effectiveStatus(wish);
  const buyers = visibleBuyers({ settings, wish, viewerUid });
  const mine = buyers.some((buyer) => buyer.isMe);
  const price = wish.state?.priceCents ?? null;
  const store = wish.storeName ?? wish.url;

  return (
    <article className="flex gap-3 rounded-2xl border border-border bg-surface p-3">
      <div className="size-20 shrink-0 overflow-hidden rounded-xl bg-primary-soft">
        {wish.imageUrl ? (
          <img src={wish.imageUrl} alt="" className="size-full object-cover" loading="lazy" />
        ) : (
          <span aria-hidden="true" className="grid size-full place-items-center text-lg font-semibold text-primary">
            {(wish.storeName ?? wish.title).slice(0, 2).toUpperCase()}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 text-sm font-semibold">{wish.title || t('wishes.noTitle')}</h3>
          {!blind && status !== 'unknown' ? (
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                STATUS_STYLE[status] ?? STATUS_STYLE.available
              }`}
            >
              {t(STATUS_LABEL[status] ?? 'wishes.status.available')}
            </span>
          ) : null}
        </div>

        {wish.description ? <p className="mt-1 line-clamp-2 text-sm text-muted">{wish.description}</p> : null}

        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {settings.enableMoneyTracking ? (
            <span className="numeric">{price !== null ? formatMoney(price, locale) : t('wishes.noPrice')}</span>
          ) : null}
          {store ? (
            wish.url ? (
              <a
                href={wish.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-dotted underline-offset-2"
              >
                {wish.storeName ?? 'link'}
              </a>
            ) : (
              <span>{store}</span>
            )
          ) : null}
        </p>

        {!blind && buyers.length > 0 ? (
          <p className="mt-1 text-xs text-muted">
            {buyers
              .map((buyer) =>
                buyer.isMe
                  ? t('wishes.you')
                  : buyer.label.startsWith('#')
                    ? `${t('wishes.buyers', { count: '' }).trim()}${buyer.label.replace('#', '')}`
                    : (namesByUid.get(buyer.uid) ?? buyer.label),
              )
              .join(' · ')}
          </p>
        ) : null}

        {!blind ? (
          <button
            type="button"
            onClick={() => onOpen(wish)}
            className="touch-target mt-2 rounded-xl border border-border px-3 text-xs font-semibold text-secondary hover:border-secondary"
          >
            {status === 'available'
              ? t('wishes.reserve')
              : mine
                ? t('wishes.markBought')
                : status === 'reserved'
                  ? t('wishes.join')
                  : t('common.edit')}
          </button>
        ) : null}
      </div>
    </article>
  );
}
