import type { GroupTab } from '../app/router';
import { useI18n } from '../i18n';
import { Icon, IconButton } from './Icon';
import { RulesButton } from './GroupRules';
import { ShareInvite } from './ShareInvite';

/**
 * The top of a group screen — and the one place the phone layout is not a narrowed copy of the
 * desktop one.
 *
 * On a phone the old header put ⚙, the ⓘ and a "Share link" button in the same row as the group
 * name, so a name of any length was cut to an ellipsis and the words themselves wrapped over the
 * avatar. Here the controls move up into the row that already carries "← Your groups" — one icon
 * each, the same 36px circle — and the name gets the full width and as many lines as it needs.
 *
 * Presentational on purpose: no auth, no Firestore. That is what lets `devPreview` mount it at two
 * widths and say the two layouts are the ones that were designed, not the ones that fitted.
 */
export function GroupHeader({
  groupId,
  name,
  inviteCode,
  tab,
  onShowRules,
  role = 'member',
  variant = 'board',
}: {
  groupId: string;
  name: string;
  inviteCode: string;
  /** The route's tab, so the gear can say it is the one you are on. */
  tab: GroupTab | null;
  onShowRules: () => void;
  /** Who is looking: the badge explains why they see admin actions, if they do. */
  role?: 'owner' | 'admin' | 'member';
  /**
   * `settings` is a screen of its own, not a tab: no tabs underneath, no gear to open the page you
   * are already on, and the way back goes *into* the group instead of out of it. Everything else
   * about the group (share, the rules card, the invite code) stays on the board.
   */
  variant?: 'board' | 'settings';
}) {
  const { t } = useI18n();

  return (
    <header className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <a
          href={variant === 'settings' ? `#/g/${groupId}/wishes` : '#/'}
          className="-ml-2 flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted hover:text-secondary"
        >
          <Icon name="arrow_back" size={18} />
          {variant === 'settings' ? t('group.back') : t('home.title')}
        </a>
        {variant === 'settings' ? null : (
        <div className="flex shrink-0 items-center gap-1.5">
          <IconButton
            href={`#/g/${groupId}/settings`}
            name="settings"
            label={t('tab.settings')}
            current={tab === 'settings'}
          />
          <RulesButton onClick={onShowRules} />
          <ShareInvite compact code={inviteCode} groupName={name} />
        </div>
        )}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="font-display min-w-0 max-w-full text-2xl font-bold wrap-break-word">{name}</h1>
          <span
            className="rounded-full bg-neutral px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted"
          >
            {role === 'owner' ? t('group.role.owner') : role === 'admin' ? t('group.role.admin') : t('group.role.member')}
          </span>
        </div>
        {variant === 'settings' ? null : (
        <p className="flex items-center gap-2 text-xs text-muted">
          <span>{t('settings.invite')}</span>
          <span className="numeric rounded-lg bg-surface px-2 py-0.5 tracking-[0.2em] text-secondary">
            {inviteCode}
          </span>
        </p>
        )}
      </div>
    </header>
  );
}
