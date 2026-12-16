import { Icon } from './Icon';
import { domainOf } from '../lib/metadata';

/**
 * The link of a wish, as a pill: a chain glyph and the domain.
 *
 * Why not the URL: a pasted link is a few hundred characters with no spaces in it, so it cannot
 * wrap — on a phone it either overflows the card or is cut mid-token, and the card's own layout
 * pays for text nobody reads. The domain is what a person recognises, and the whole URL stays one
 * tap away.
 *
 * `interactive` is not decoration: the card is a single `<button>` (tapping anywhere opens the
 * item), and an `<a>` inside a `<button>` is not valid HTML. So inside the card the pill is a
 * visual affordance, and in the sheet — where the item is open — it is the real link. Both are
 * `truncate`d, so a domain longer than the row is cut with an ellipsis instead of overflowing.
 */
export function LinkPill({
  url,
  label,
  interactive = true,
  className = '',
}: {
  url: string | null | undefined;
  /** Overrides the domain (the store's own name, when we know it). */
  label?: string | null;
  interactive?: boolean;
  className?: string;
}) {
  const domain = domainOf(url);
  const text = label?.trim() || domain;
  if (!text) return null;

  const classes = `inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-border bg-neutral px-2 py-0.5 text-[11px] font-semibold text-secondary align-middle ${className}`;
  const body = (
    <>
      <Icon name="link" size={12} className="shrink-0" />
      <span className="truncate">{text}</span>
    </>
  );

  if (!interactive || !url) {
    return <span className={classes}>{body}</span>;
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      className={`${classes} hover:border-secondary hover:text-secondary`}
    >
      {body}
    </a>
  );
}
