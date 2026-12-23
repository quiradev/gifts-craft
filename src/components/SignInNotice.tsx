import { useI18n } from '../i18n';
import { Icon } from './Icon';

/**
 * Privacy notice shown wherever a signed-out visitor can create an account: the login screen
 * and the invitation landing card. It is the first thing a new person reads about what the
 * app does with their Google account, so it lives in one shared component — same wording in
 * both entry points, no drifting copies.
 *
 * The last bullet (encryption of everything that is not a wish) is deliberately written as
 * pending: the encryption itself is still a backlog task, and the notice must not claim it
 * is already in place.
 */
export function SignInNotice() {
  const { t } = useI18n();
  return (
    <aside
      aria-label={t('login.notice.title')}
      className="w-full space-y-2 rounded-xl border border-border bg-surface p-4 text-left text-sm"
    >
      <p className="flex items-center gap-2 font-semibold">
        <Icon name="lock" size={18} />
        {t('login.notice.title')}
      </p>
      <ul className="list-disc space-y-1 pl-5 text-muted">
        <li>{t('login.notice.google')}</li>
        <li>{t('login.notice.purpose')}</li>
        <li>{t('login.notice.data')}</li>
      </ul>
    </aside>
  );
}
