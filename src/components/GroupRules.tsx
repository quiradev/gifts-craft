import { useMemo } from 'react';
import { useI18n } from '../i18n';
import { formatMoney } from '../lib/money';
import { summarizeRules } from '../lib/rulesSummary';
import type { RuleLine } from '../lib/rulesSummary';
import type { GroupSettings } from '../lib/settings';
import { Sheet } from './Sheet';

const TONE_CLASS: Record<RuleLine['tone'], string> = {
  headline: 'rounded-2xl bg-secondary p-3 text-sm font-semibold text-neutral',
  highlight: 'rounded-2xl border border-primary/30 bg-primary-soft p-3 text-sm',
  normal: 'px-1 text-sm text-muted',
};

export function RulesSummary({ settings }: { settings: GroupSettings }) {
  const { t, locale } = useI18n();
  const lines = useMemo(
    () => summarizeRules(settings, t, (cents) => formatMoney(cents, locale)),
    [settings, t, locale],
  );

  return (
    <ul className="space-y-2">
      {lines.map((line, index) => (
        <li key={`${index}-${line.text}`} className={TONE_CLASS[line.tone]}>
          {line.text}
        </li>
      ))}
    </ul>
  );
}

/** The always-available entry point: every member, not only admins. */
export function RulesButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t('rules.open')}
      title={t('rules.open')}
      className="touch-target grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted hover:border-secondary hover:text-secondary"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5" strokeLinecap="round" />
        <path d="M12 7.6h.01" strokeLinecap="round" />
      </svg>
    </button>
  );
}

export function GroupRules({
  open,
  onClose,
  groupName,
  settings,
}: {
  open: boolean;
  onClose: () => void;
  groupName: string;
  settings: GroupSettings;
}) {
  const { t } = useI18n();

  return (
    <Sheet
      open={open}
      title={t('rules.title')}
      onClose={onClose}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover"
        >
          {t('rules.gotIt')}
        </button>
      }
    >
      <p className="text-sm text-muted">{t('rules.subtitle', { name: groupName })}</p>
      <div className="mt-4">
        <RulesSummary settings={settings} />
      </div>
    </Sheet>
  );
}
