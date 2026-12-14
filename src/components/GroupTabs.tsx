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
 * The group's sections, in one bar with two layouts and one DOM.
 *
 * On a phone it is a bottom bar (`fixed`, thumb height, safe-area padding) because a row of pills
 * inside the page scrolls away exactly when the list gets long, which is when it is needed. From
 * `sm` up the same buttons become a row pinned under the app header (`sticky top-16`, the header
 * is `h-16` and sticky in `Shell`), so nothing about the group is two taps away.
 *
 * Presentational on purpose — no Firestore, no session — so a preview page can mount it at 390 px
 * and 1280 px and say the two layouts are the ones that were designed, not the ones that fitted.
 * `settings` is not offered: that screen is a route of its own with its own way back (T68).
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
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:sticky sm:top-16 sm:z-20 sm:mx-auto sm:w-full sm:max-w-5xl sm:rounded-2xl sm:border sm:px-2 sm:pb-0 ${className}`}
    >
      <div className="flex items-stretch justify-around sm:justify-start sm:gap-1">
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => navigate(`/g/${groupId}/${id}`)}
            aria-current={activeTab === id ? 'page' : undefined}
            className={`touch-target flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[11px] font-semibold sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-4 sm:py-2 sm:text-sm ${
              activeTab === id ? 'text-secondary sm:bg-secondary sm:text-neutral' : 'text-muted hover:text-secondary'
            }`}
          >
            <Icon name={ICONS[id]} size={20} />
            {t(LABELS[id])}
          </button>
        ))}
      </div>
    </nav>
  );
}
