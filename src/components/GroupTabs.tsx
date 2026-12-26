import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { Icon } from './Icon';
import { navigate } from '../app/router';
import type { GroupTab } from '../app/router';

const LABELS: Record<GroupTab, TranslationKey> = {
  wishes: 'tab.wishes',
  draw: 'tab.draw',
  expenses: 'tab.expenses',
  associations: 'tab.associations',
  members: 'tab.members',
  ceremony: 'tab.ceremony',
  reveal: 'tab.reveal',
  settings: 'tab.settings',
};

/**
 * One icon per tab, because on a phone the bar is an icon with a short label under it.
 *
 * `associations` is a handshake and not a share arrow: the tab is about teams and partner
 * exchanges, and the share glyph belongs to the invite button in the header. Google's own
 * `partner_exchange` does not exist in the bundled Material Icons font (it is a Material Symbols
 * addition), so the closest glyph that *does* exist wins.
 */
const ICONS: Record<GroupTab, 'redeem' | 'casino' | 'payments' | 'handshake' | 'groups' | 'card_giftcard' | 'emoji_events' | 'settings'> = {
  wishes: 'redeem',
  draw: 'casino',
  expenses: 'payments',
  associations: 'handshake',
  members: 'groups',
  ceremony: 'card_giftcard',
  reveal: 'emoji_events',
  settings: 'settings',
};

/**
 * Radius of the bar's top corners, in px. On a phone the bar owns the whole bottom edge, so its
 * corners are rounded *outwards* — the top edge climbs into the screen edge instead of curling
 * away from it — and that curve is what makes the bar read as part of the screen rather than a
 * band laid on top of it. The two shapes are SVG so the arc (and its hairline) stay smooth at any
 * density; `bg-surface` and `border-border` are the same tokens the bar itself paints with.
 */
const CORNER = 14;

function Ramp({ side }: { side: 'left' | 'right' }) {
  const corner = side === 'left' ? { left: 0 } : { right: 0 };
  const fill =
    side === 'left'
      ? `M0 0 A${CORNER} ${CORNER} 0 0 0 ${CORNER} ${CORNER} L0 ${CORNER} Z`
      : `M${CORNER} 0 A${CORNER} ${CORNER} 0 0 1 0 ${CORNER} L${CORNER} ${CORNER} Z`;
  const edge = side === 'left' ? `M0 0 A${CORNER} ${CORNER} 0 0 0 ${CORNER} ${CORNER}` : `M${CORNER} 0 A${CORNER} ${CORNER} 0 0 1 0 ${CORNER}`;

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${CORNER} ${CORNER}`}
      width={CORNER}
      height={CORNER}
      className="pointer-events-none absolute bottom-full text-surface sm:hidden"
      style={corner}
    >
      <path d={fill} fill="currentColor" />
      <path d={edge} fill="none" className="stroke-border" strokeWidth={1} />
    </svg>
  );
}

/**
 * The group's sections, in one bar with two layouts and one DOM.
 *
 * On a phone it is a bottom bar (`fixed`, opaque, safe-area padding) because a row of pills
 * inside the page scrolls away exactly when the list gets long, which is when it is needed. The
 * bar fills the bottom edge corner to corner (≈59 px: 6 px above the icons, the 44 px row and 8 px
 * below it, plus whatever `env(safe-area-inset-bottom)` adds), its top corners ramp up into the
 * screen edges (`Ramp`) so nothing of the page shows through under it, and the tabs are
 * **icons only**: at thumb width a five-part bar with a word under each glyph is all label and no
 * icon, so the word is `sr-only` — it names the button for a screen reader and shows up again from
 * `sm` up, where the same buttons become a row pinned under the app header (`sticky top-16`, the
 * header is `h-16` and sticky in `Shell`) with the icon *and* the text. Nothing about the group is
 * two taps away on either.
 *
 * Presentational on purpose — no Firestore, no session — so a preview page can mount it at 390 px
 * and 1280 px and say the two layouts are the ones that were designed, not the ones that fitted.
 * `settings` is not offered: that screen is a route of its own with its own way back (T68), and the
 * caller drops the bar there so a screen that is *about* the group is not navigated like a tab.
 *
 * The selected tab is the brand orange (`primary`) in a soft pill (`primary-soft`) *around the
 * glyph* on the phone: the bar *is* the bottom of the screen, so a dark slab as wide as the slot
 * reads as a hole punched in it, and the pill hugging the icon is what says which section you are
 * in. Colour and shape both carry that, so the state is never colour alone. The desktop row keeps
 * the dark pill its `tab-active` token asks for, because there it sits under the header over
 * content, not on an edge.
 *
 * Never mount this under an ancestor that transforms: a `transform` — the identity matrix a filled
 * animation leaves behind included — makes that ancestor the containing block for `position: fixed`,
 * and the bar then hangs off the content instead of the screen. The caller keeps it as a sibling of
 * the animated wrappers for exactly that reason (`GroupView`).
 */
export function GroupTabs({
  groupId,
  tabs,
  activeTab,
  ceremonyActive = false,
  className = '',
}: {
  groupId: string;
  tabs: GroupTab[];
  activeTab: GroupTab;
  ceremonyActive?: boolean;
  className?: string;
}) {
  const { t } = useI18n();

  return (
    <nav
      aria-label={t('tab.nav')}
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface px-1.5 pt-1.5 pb-[calc(env(safe-area-inset-bottom)_+_0.5rem)] sm:sticky sm:top-16 sm:z-20 sm:mx-auto sm:w-full sm:max-w-5xl sm:rounded-2xl sm:border sm:bg-surface/95 sm:px-2 sm:pt-0 sm:pb-0 sm:backdrop-blur ${className}`}
    >
      <Ramp side="left" />
      <Ramp side="right" />
      <div className="flex items-stretch justify-around sm:justify-start sm:gap-1">
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => navigate(`/g/${groupId}/${id}`)}
            aria-current={activeTab === id ? 'page' : undefined}
            className={`touch-target flex flex-1 items-center justify-center rounded-xl text-[11px] font-semibold sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-4 sm:py-2 sm:text-sm ${
              activeTab === id ? 'sm:bg-secondary sm:text-neutral' : 'sm:hover:text-secondary'
            }`}
          >
            {/* The pill hugs the glyph, not the whole slot: at thumb width a slab as wide as the
                button is what made the bar look heavy. Colour and shape both say which tab is on,
                so the state is never colour alone. */}
            <span
              className={`relative grid size-11 place-items-center rounded-full ${
                activeTab === id
                  ? 'bg-primary-soft text-primary'
                  : 'text-muted hover:text-secondary'
              } sm:size-auto sm:rounded-none sm:bg-transparent sm:text-inherit`}
            >
              <Icon name={ICONS[id]} size={24} />
              {id === 'ceremony' && ceremonyActive ? (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 size-2.5 rounded-full bg-success ring-2 ring-surface motion-safe:animate-pulse sm:top-0 sm:right-0"
                />
              ) : null}
            </span>
            {/* Icon only on a phone, but the name stays in the tree for a screen reader: `hidden`
                would take the label out of the accessibility tree on mobile as well. */}
            <span className="sr-only sm:not-sr-only">{t(LABELS[id])}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
