import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { inviteLink } from '../lib/invite';
import { IconButton } from './Icon';

type Status = 'idle' | 'copied' | 'failed';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* permission denied, insecure context: fall through to the old path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

/**
 * The share affordance for a group's invite link.
 *
 * Native share sheet where the platform has one (that is the whole point on a phone),
 * clipboard everywhere else. The link itself is `#/join/CODE`, which works on both hosts
 * without a rewrite and survives the reload.
 */
export function ShareInvite({
  code,
  groupName,
  compact = false,
}: {
  code: string;
  groupName: string;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const link = useMemo(() => inviteLink(code, window.location), [code]);
  const [status, setStatus] = useState<Status>('idle');

  useEffect(() => {
    if (status === 'idle') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    setStatus((await copyText(link)) ? 'copied' : 'failed');
  };

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: t('invite.shareTitle', { name: groupName }),
          text: t('invite.shareText', { name: groupName }),
          url: link,
        });
        return;
      } catch (err) {
        // The user closing the sheet is not a failure — and not a reason to copy instead.
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    }
    await copy();
  };

  if (compact) {
    // Icon-only: on a phone the header holds three controls in one row (settings, rules, share)
    // and a word for each would push the group name off the screen. The label stays as the
    // accessible name, and the tick confirms the copy without a line of text.
    return (
      <IconButton
        name={status === 'copied' ? 'check' : 'share'}
        label={t(status === 'copied' ? 'invite.copied' : 'invite.share')}
        onClick={() => void share()}
      />
    );
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <input
          readOnly
          value={link}
          aria-label={t('invite.linkLabel')}
          onFocus={(event) => event.currentTarget.select()}
          className="numeric min-w-0 flex-1 rounded-xl border border-border bg-neutral px-3 py-2 text-sm text-muted"
        />
        <button
          type="button"
          onClick={() => void copy()}
          className="touch-target rounded-xl border border-secondary px-4 text-sm font-semibold text-secondary"
        >
          {status === 'copied' ? t('invite.copied') : t('invite.copy')}
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className="touch-target rounded-xl bg-primary px-4 text-sm font-semibold text-surface hover:bg-primary-hover"
        >
          {t('invite.share')}
        </button>
      </div>
      {status === 'failed' ? (
        <p role="alert" className="text-xs text-warning">
          {t('invite.copyFailed')}
        </p>
      ) : null}
    </div>
  );
}
