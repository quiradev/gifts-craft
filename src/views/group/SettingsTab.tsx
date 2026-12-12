import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import type { TranslationKey } from '../../i18n';
import { DEFAULT_PRESETS, normalizeSettings, validateSettings } from '../../lib/settings';
import type { GroupSettings, GameMode } from '../../lib/settings';
import { updateGroupName, updateGroupSettings, deleteGroupCascade } from '../../data/groupAdmin';
import type { Group } from '../../data/groups';
import { inputClass } from '../../components/Sheet';
import { ShareInvite } from '../../components/ShareInvite';
import { RulesSummary } from '../../components/GroupRules';

const PRESET_LABEL: Record<GameMode, TranslationKey> = {
  secret_santa: 'preset.secret_santa',
  all_to_all: 'preset.all_to_all',
  custom: 'preset.custom',
};

function NumberField({
  label,
  value,
  onChange,
  allowEmpty = true,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  allowEmpty?: boolean;
}) {
  return (
    <label className="block text-xs font-semibold text-muted">
      {label}
      <input
        value={value === null ? '' : String(value)}
        onChange={(event) => {
          const raw = event.target.value.trim();
          if (raw === '' && allowEmpty) return onChange(null);
          const parsed = Number(raw.replace(',', '.'));
          onChange(Number.isFinite(parsed) ? parsed : value);
        }}
        inputMode="decimal"
        placeholder="—"
        className={`numeric mt-1 py-2 ${inputClass}`}
      />
    </label>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-border p-3">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4" />
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

/**
 * Rules editor. A preset only pre-fills this form; the group's own settings are the source
 * of truth and stay editable forever, whatever mode the group was created with.
 */
export function SettingsTab({
  group,
  isAdmin,
  isOwner,
  onError,
  onSaved,
  onDeleted,
}: {
  group: Group;
  isAdmin: boolean;
  isOwner: boolean;
  onError: (message: string) => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(group.name);
  const [settings, setSettings] = useState<GroupSettings>(group.settings);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setSettings(group.settings);
  }, [group.settings]);

  useEffect(() => {
    setName(group.name);
  }, [group.name]);

  const patch = (changes: Partial<GroupSettings>) => setSettings((current) => ({ ...current, ...changes }));
  const issues = validateSettings(settings, Math.max(group.memberCount, 1));

  const save = async () => {
    setBusy(true);
    try {
      const next = normalizeSettings(settings);
      if (name.trim() && name.trim() !== group.name) await updateGroupName(group.id, name, group.inviteCode);
      await updateGroupSettings(group.id, next);
      onSaved();
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold">{t('settings.title')}</h2>
        {isAdmin ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="touch-target rounded-xl bg-primary px-4 py-2.5 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
          >
            {busy ? t('common.saving') : t('common.save')}
          </button>
        ) : null}
      </div>

      {!isAdmin ? (
        <p className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-warning">{t('settings.adminOnly')}</p>
      ) : null}

      <fieldset disabled={!isAdmin} className="space-y-5">
        <label className="block text-sm font-semibold">
          {t('settings.name')}
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className={`mt-1 ${inputClass}`} />
        </label>

        <div className="rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.mode')}</p>
          <p className="mt-1 text-xs text-muted">{t('settings.modeHint')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(['secret_santa', 'all_to_all', 'custom'] as GameMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSettings(normalizeSettings({ ...DEFAULT_PRESETS[mode], mode }))}
                className={`touch-target rounded-full px-4 text-sm font-semibold ${
                  settings.mode === mode ? 'bg-secondary text-neutral' : 'border border-border text-muted'
                }`}
              >
                {t(PRESET_LABEL[mode])}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Toggle
            label={t('settings.money')}
            hint={t('settings.moneyHint')}
            checked={settings.enableMoneyTracking}
            onChange={(checked) => patch({ enableMoneyTracking: checked })}
          />
          <Toggle
            label={t('settings.collaborations')}
            hint={t('settings.collaborationsHint')}
            checked={settings.allowCollaborations}
            onChange={(checked) => patch({ allowCollaborations: checked })}
          />
        </div>

        <section className="rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.rulesPreview')}</p>
          <div className="mt-3">
            <RulesSummary settings={settings} />
          </div>
        </section>

        {settings.enableMoneyTracking ? (
          <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
            <p className="text-sm font-semibold">
              {t('settings.budget', {
                scope: t(settings.budgetScope === 'person' ? 'settings.scope.person' : 'settings.scope.gift'),
              })}
            </p>
            <p className="text-xs text-muted">
              {t('settings.budgetHint', {
                scope: t(settings.budgetScope === 'person' ? 'settings.scope.person' : 'settings.scope.gift'),
              })}
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <NumberField
                label={t('settings.min')}
                value={settings.minBudgetCents === null ? null : settings.minBudgetCents / 100}
                onChange={(value) => patch({ minBudgetCents: value === null ? null : Math.round(value * 100) })}
              />
              <NumberField
                label={t('settings.max')}
                value={settings.maxBudgetCents === null ? null : settings.maxBudgetCents / 100}
                onChange={(value) => patch({ maxBudgetCents: value === null ? null : Math.round(value * 100) })}
              />
              <label className="block text-xs font-semibold text-muted">
                {t('settings.scope.gift')} / {t('settings.scope.person')}
                <select
                  value={settings.budgetScope}
                  onChange={(event) => patch({ budgetScope: event.target.value as GroupSettings['budgetScope'] })}
                  className={`mt-1 py-2 ${inputClass}`}
                >
                  <option value="gift">{t('settings.scope.gift')}</option>
                  <option value="person">{t('settings.scope.person')}</option>
                </select>
              </label>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold">{t('settings.budgetMode')}</p>
              <div className="flex flex-wrap gap-2">
                {(['flexible', 'strict'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => patch({ budgetMode: mode })}
                    className={`touch-target rounded-full px-4 text-sm font-semibold ${
                      settings.budgetMode === mode ? 'bg-secondary text-neutral' : 'border border-border text-muted'
                    }`}
                  >
                    {t(mode === 'flexible' ? 'settings.budgetMode.flexible' : 'settings.budgetMode.strict')}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted">{t('settings.budgetModeHint')}</p>
            </div>
          </div>
        ) : null}

        <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.giftLimits')}</p>
          <p className="text-xs text-muted">{t('settings.giftLimitsHint')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField label={t('settings.min')} value={settings.minGifts} onChange={(value) => patch({ minGifts: value })} />
            <NumberField label={t('settings.max')} value={settings.maxGifts} onChange={(value) => patch({ maxGifts: value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label={t('settings.maxCollaborators')}
              value={settings.maxCollaboratorsPerGift}
              onChange={(value) => patch({ maxCollaboratorsPerGift: value })}
            />
            <p className="self-end text-xs text-muted">{t('settings.maxCollaboratorsHint')}</p>
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.visibility')}</p>
          <p className="text-xs text-muted">{t('settings.visibilityHint')}</p>
          <select
            value={settings.visibilityMode}
            onChange={(event) => patch({ visibilityMode: event.target.value as GroupSettings['visibilityMode'] })}
            className={inputClass}
          >
            <option value="visual">{t('settings.visibility.visual')}</option>
            <option value="hidden">{t('settings.visibility.hidden')}</option>
          </select>

          <p className="text-sm font-semibold">{t('settings.wishlistMode')}</p>
          <p className="text-xs text-muted">{t('settings.wishlistHint')}</p>
          <select
            value={settings.wishlistMode}
            onChange={(event) => patch({ wishlistMode: event.target.value as GroupSettings['wishlistMode'] })}
            className={inputClass}
          >
            <option value="strict_list">{t('settings.wishlist.strict_list')}</option>
            <option value="flexible">{t('settings.wishlist.flexible')}</option>
            <option value="free_ideas">{t('settings.wishlist.free_ideas')}</option>
          </select>
        </div>

        {issues.issues.length > 0 ? (
          <ul className="space-y-1 rounded-xl bg-primary-soft px-4 py-3 text-xs text-warning">
            {issues.issues.map((issue) => (
              <li key={issue.code}>
                {t(`issue.${issue.code}` as TranslationKey, issue.detail ?? {})}
              </li>
            ))}
          </ul>
        ) : null}

      </fieldset>

      <div className="rounded-2xl border border-border bg-surface p-4">
        <p className="text-sm font-semibold">{t('settings.invite')}</p>
        <p className="mt-1 text-xs text-muted">{t('group.inviteHint')}</p>
        <p className="numeric mt-2 text-2xl tracking-[0.25em]">{group.inviteCode}</p>
        <ShareInvite code={group.inviteCode} groupName={group.name} />
      </div>

      {isOwner ? (
        <section className="space-y-3 rounded-2xl border border-danger/40 bg-surface p-4">
          <div>
            <p className="text-sm font-semibold text-danger">{t('settings.dangerZone')}</p>
            <p className="mt-1 text-xs text-muted">{t('settings.deleteGroupHint')}</p>
          </div>

          {confirmingDelete ? (
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t('settings.deleteGroupConfirm')}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => {
                    setDeleting(true);
                    void deleteGroupCascade(group.id, group.ownerUid)
                      .then(() => onDeleted())
                      .catch(() => {
                        onError(t('error.generic'));
                        setDeleting(false);
                        setConfirmingDelete(false);
                      });
                  }}
                  className="touch-target flex-1 rounded-xl bg-danger px-4 text-sm font-semibold text-surface disabled:opacity-50"
                >
                  {deleting ? t('settings.deleting') : t('settings.deleteGroup')}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="touch-target rounded-xl border border-border px-4 text-sm text-muted"
                >
                  {t('settings.deleteNo')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="touch-target rounded-xl border border-danger px-4 text-sm font-semibold text-danger"
            >
              {t('settings.deleteGroup')}
            </button>
          )}
        </section>
      ) : null}
    </div>
  );
}
