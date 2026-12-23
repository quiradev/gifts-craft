/**
 * The two states of the GiftsCraft mark:
 *
 * - `mark`: the isometric "C" block on navy/cream — the "before" state, compact enough for the
 *   header and for the initial loading screen.
 * - `gift`: the wrapped present with the red bow — the final app icon (PWA, favicon, welcome and
 *   invitation screens).
 *
 * Both are decorative: every place that shows them also has the app name or a status text, so
 * the image is `aria-hidden` and carries empty alt text.
 */
export function BrandMark({
  variant = 'gift',
  size = 32,
  className = '',
}: {
  variant?: 'mark' | 'gift';
  size?: number;
  className?: string;
}) {
  const file = variant === 'gift' ? 'gift-256.png' : 'mark-256.png';
  return (
    <img
      src={`${import.meta.env.BASE_URL}icons/${file}`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`shrink-0 select-none object-contain ${className}`}
    />
  );
}
