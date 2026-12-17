import { Icon } from './Icon';
import { parseWishSymbol } from '../lib/symbols';
import type { WishSymbol } from '../lib/symbols';
import { wishImageSrc } from '../lib/wishes';
import { useI18n } from '../i18n';

/**
 * The square picture of a wish: the photo, the link's image, or the glyph the person chose.
 *
 * It is one component because the same square appears in three places — the card in the list, the
 * row of a member's page and the top of the detail sheet — and they had drifted: the card drew the
 * photo, the member's page did not (it never received the fetched photos), and a wish with an emoji
 * or an icon drew the first two letters of its title. One square, one order of preference:
 *
 *   1. a photo — the stored `media/photo` (fetched by the list) or the link's `og:image`
 *   2. the emoji or Material icon the person picked
 *   3. the store's or the title's first letters, which is a fallback, not a design
 */

/** One symbol at a rough size; the glyph is drawn from its em box, not from the pixel size. */
export function SymbolMark({ symbol, size = 80 }: { size?: number; symbol: WishSymbol }) {
  if (symbol.kind === 'emoji') {
    return (
      <span aria-hidden="true" style={{ fontSize: `${Math.round(size * 0.6)}px`, lineHeight: 1 }}>
        {symbol.value}
      </span>
    );
  }
  return <Icon name={symbol.value} size={Math.round(size * 0.55)} className="text-primary" />;
}

export function WishThumb({
  wish,
  src = null,
  className = 'size-20',
  glyphSize = 80,
  onImageClick,
}: {
  /** Only the fields the square reads: a card passes its wish, the form passes its draft. */
  wish: { title: string; storeName?: string | null; imageUrl?: string | null };
  /** The resolved photo, when the list has already fetched it (`customImages`). */
  src?: string | null;
  /** The square's size classes. */
  className?: string;
  /** The nominal size the glyph is drawn at; the square's real size comes from `className`. */
  glyphSize?: number;
  /** Called when the image (photo or link image) is clicked — opens the lightbox. */
  onImageClick?: (imageSrc: string) => void;
}) {
  const { t } = useI18n();
  const image = wishImageSrc({ imageUrl: wish.imageUrl ?? null }, src);
  const symbol = parseWishSymbol(wish.imageUrl);
  const initials = (wish.storeName || wish.title || t('wishes.noTitle')).slice(0, 2).toUpperCase();

  const hasRealImage = image && !symbol;

  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-xl bg-primary-soft ${className}`}
    >
      {image ? (
        <img
          src={image}
          alt=""
          className={`size-full object-cover ${hasRealImage && onImageClick ? 'cursor-zoom-in' : ''}`}
          loading="lazy"
          onClick={(e) => {
            e.stopPropagation();
            hasRealImage && onImageClick?.(image);
          }}
        />
      ) : symbol ? (
        <SymbolMark symbol={symbol} size={glyphSize} />
      ) : (
        <span aria-hidden="true" className="text-lg font-semibold text-primary">
          {initials}
        </span>
      )}
    </span>
  );
}
