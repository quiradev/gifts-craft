/**
 * One icon, from Google's Material Icons font (`@fontsource/material-icons`, imported in
 * `src/styles/app.css`).
 *
 * The font is a ligature font: the *text* `settings` is what paints the cog. That makes the
 * component a `<span>` with a word inside it, which is why it is always `aria-hidden`: the
 * accessible name belongs to the button around it, never to the glyph. A button that is only an
 * icon therefore needs its own `aria-label` — every call site in this repo has one.
 *
 * The current set is deliberately small: an icon that is not in `ICONS` is a name nobody chose.
 * Add it there first, then use it, so a typo fails at compile time instead of painting a blank
 * box in production.
 */
export const ICONS = [
  'settings',
  'info',
  'delete',
  'more_vert',
  'share',
  'link',
  'edit',
  'close',
  'add',
  'arrow_back',
  'photo_library',
  'photo_camera',
  'image',
  'admin_panel_settings',
  'person_remove',
  'person_add',
  'check',
  'check_circle',
  'content_copy',
  'open_in_new',
  'logout',
  'language',
  'group',
  'person',
  'chevron_right',
  'lock',
  'visibility_off',
  'redeem',
  'casino',
  'groups',
  'handshake',
  'payments',
  // Coordinación: salas secretas y comentarios.
  'forum',
  'chat_bubble_outline',
  'send',
  'group_add',
  'straighten',
  'local_shipping',
  'campaign',
  // The wish-symbol catalogue (`src/lib/symbols.ts` picks from these, and a name that is not here
  // does not compile). Everyday objects, because a glyph is what stands in for a missing photo.
  'card_giftcard',
  'emoji_events',
  'home',
  'spa',
  'flight',
  'checkroom',
  'menu_book',
  'headphones',
  'sports_esports',
  'sports_soccer',
  'pets',
  'restaurant',
  'local_cafe',
  'devices',
  'watch',
  'fitness_center',
  'directions_bike',
  'cake',
  'brush',
  'palette',
  'toys',
  'music_note',
  'shopping_bag',
  'kitchen',
  'beach_access',
] as const;

export type IconName = (typeof ICONS)[number];

export function Icon({
  name,
  size = 20,
  className = '',
}: {
  name: IconName;
  /** Font size in pixels; the font is drawn on the em box, so this is the visual size. */
  size?: number;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={`material-icons ${className}`} style={{ fontSize: `${size}px` }}>
      {name}
    </span>
  );
}

/**
 * An icon-only button: the shape the group header and the sheet chrome use. `label` is the
 * accessible name and the tooltip; the glyph is decoration.
 */
export function IconButton({
  name,
  label,
  onClick,
  href,
  current = false,
  tone = 'muted',
  size = 20,
}: {
  name: IconName;
  label: string;
  onClick?: () => void;
  href?: string;
  current?: boolean;
  tone?: 'muted' | 'danger';
  size?: number;
}) {
  const className = `touch-target grid size-9 shrink-0 place-items-center rounded-full border ${
    tone === 'danger'
      ? 'border-danger/40 text-danger hover:border-danger'
      : 'border-border text-muted hover:border-secondary hover:text-secondary'
  } ${current ? 'border-secondary text-secondary' : ''}`;
  const glyph = <Icon name={name} size={size} />;

  if (href) {
    return (
      <a href={href} aria-label={label} title={label} aria-current={current || undefined} className={className}>
        {glyph}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={className}>
      {glyph}
    </button>
  );
}
