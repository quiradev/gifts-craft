import { useI18n } from '../i18n';
import { Icon } from './Icon';

/**
 * The card that replaces other people's lists while a draw-gated group is not ready to show them:
 * before the draw (`untilDraw`), or for a list the viewer was not assigned (`notAssigned`).
 */
export function ListLock({
  reason,
  name,
}: {
  reason: 'untilDraw' | 'notAssigned';
  /** The person the draw assigned, when there is one, to say who the viewer may see instead. */
  name?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Icon name="lock" size={18} />
        {t(reason === 'untilDraw' ? 'wishes.lock.untilDraw.title' : 'wishes.lock.notAssigned.title')}
      </p>
      <p className="mt-1 text-xs text-muted">
        {reason === 'untilDraw'
          ? t('wishes.lock.untilDraw.body')
          : name
            ? t('wishes.lock.notAssigned.bodyNamed', { name })
            : t('wishes.lock.notAssigned.body')}
      </p>
    </div>
  );
}
