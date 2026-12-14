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
  settings: 'tab.settings',
};

/** One icon per tab, because on a phone the bar is an icon with a short label under it. */
const ICONS: Record<GroupTab, 'redeem' | 'casino' | 'payments' | 'share' | 'groups' | 'settings'> = {
  wishes: 'redeem',
  draw: 'casino',
  expenses: 'payments',
  associations: 'share',
  members: 'groups',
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
 * bar fills the bottom edge corner to corner, with room above the icons for a thumb, and its top
 * corners ramp up into the screen edges (`Ramp`) so nothing of the page shows through under it.
 * From `sm` up the same buttons become a row pinned under the app header (`sticky top-16`, the
 * header is `h-16` and sticky in `Shell`), so nothing about the group is two taps away.
 *
 * Presentational on purpose — no Firestore, no session — so a preview page can mount it at 390 px
 * and 1280 px and say the two layouts are the ones that were designed, not the ones that fitted.
 * `settings` is not offered: that screen is a route of its own with its own way back (T68), and the
 * caller drops the bar there so a screen that is *about* the group is not navigated like a tab.
 *
 * The selected tab is the brand orange (`primary`) over `primary-soft` on the phone: the bar *is*
 * the bottom of the screen, so a dark pill there reads as a slab sitting on it, while a colour says
 * which section you are in from across the room. The desktop row keeps the dark pill its
 * `tab-active` token asks for, because there it sits under the header over content, not on an edge.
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
  className = '',
}: {
  groupId: string;
  tabs: GroupTab[];
  activeTab: GroupTab;
  className?: string;
}) {
  const { t } = useI18n();

  return (
    <nav
      aria-label={t('tab.nav')}
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface px-1.5 pt-2 pb-[env(safe-area-inset-bottom)] sm:sticky sm:top-16 sm:z-20 sm:mx-auto sm:w-full sm:max-w-5xl sm:rounded-2xl sm:border sm:bg-surface/95 sm:px-2 sm:pt-0 sm:pb-0 sm:backdrop-blur ${className}`}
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
            className={`touch-target flex flex-1 flex-col items-center justify-center gap-1 rounded-xl py-2.5 text-[11px] font-semibold sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-4 sm:py-2 sm:text-sm ${
              activeTab === id
                ? 'bg-primary-soft text-primary sm:bg-secondary sm:text-neutral'
                : 'text-muted hover:text-secondary'
            }`}
          >
            <Icon name={ICONS[id]} size={24} />
            {t(LABELS[id])}
          </button>
        ))}
      </div>
    </nav>
  );
}
