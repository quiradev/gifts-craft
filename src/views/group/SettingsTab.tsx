import { useEffect, useState } from 'react';
import { useUnsavedChanges } from '../../lib/useUnsavedChanges';
import { useI18n } from '../../i18n';
import type { TranslationKey } from '../../i18n';
import {
  GIFT_SYSTEMS,
  applyPreset,
  changeGiftSystem,
  estimateBudget,
  normalizeSettings,
  presetSystem,
  validateSettings,
} from '../../lib/settings';
import type { BudgetScope, GroupSettings, GameMode, Topology } from '../../lib/settings';
import { formatMoney } from '../../lib/money';
import { updateGroupName, updateGroupSettings, deleteGroupCascade, setGroupArchived } from '../../data/groupAdmin';
import { patchCeremony } from '../../data/ceremony';
import type { CeremonyState } from '../../lib/ceremony';
import type { Group, Member } from '../../data/groups';
import { inputClass } from '../../components/Sheet';
import { LeaveGroupCard } from '../../components/LeaveGroupCard';
import { ShareInvite } from '../../components/ShareInvite';
import { RulesSummary } from '../../components/GroupRules';

const PRESET_LABEL: Record<GameMode, TranslationKey> = {
  secret_santa: 'preset.secret_santa',
  all_to_all: 'preset.all_to_all',
  custom: 'preset.custom',
  birthday_pot: 'preset.birthday_pot',
  blind_bag: 'preset.blind_bag',
};

const PRESET_ORDER: GameMode[] = ['secret_santa', 'all_to_all', 'birthday_pot', 'blind_bag', 'custom'];

const SYSTEM_LABEL: Record<Topology, TranslationKey> = {
  one_to_one: 'system.one_to_one',
  all_to_all: 'system.all_to_all',
  many_to_one: 'system.many_to_one',
  directed: 'system.directed',
  unassigned: 'system.unassigned',
};

const SYSTEM_HINT: Record<Topology, TranslationKey> = {
  one_to_one: 'system.one_to_one.hint',
  all_to_all: 'system.all_to_all.hint',
  many_to_one: 'system.many_to_one.hint',
  directed: 'system.directed.hint',
  unassigned: 'system.unassigned.hint',
};

function amountModeFor(
  minBudgetCents: number | null,
  maxBudgetCents: number | null,
  current: GroupSettings['amountMode'],
): GroupSettings['amountMode'] {
  if (minBudgetCents === null && maxBudgetCents === null) return 'open';
  if (current === 'fixed' && minBudgetCents !== null && minBudgetCents === maxBudgetCents) return 'fixed';
  return 'range';
}

function giftCountModeFor(maxGifts: number | null, minGifts: number | null): GroupSettings['giftCountMode'] {
  if (maxGifts === null && minGifts === null) return 'unlimited';
  if (maxGifts !== null && maxGifts === minGifts) return 'exact';
  return 'range';
}

/**
 * The three anchors of the money rule, in the order the spec puts them: who pays, who receives,
 * what the present costs. The gift count next to them is the multiplier, and it is the reason the
 * three are not interchangeable (docs/RULES-ENGINE.md §1.1).
 */
const ANCHORS: { scope: BudgetScope; label: TranslationKey; hint: TranslationKey }[] = [
  { scope: 'person', label: 'settings.anchor.giver', hint: 'settings.anchor.giverHint' },
  { scope: 'recipient', label: 'settings.anchor.recipient', hint: 'settings.anchor.recipientHint' },
  { scope: 'gift', label: 'settings.anchor.gift', hint: 'settings.anchor.giftHint' },
];

function toDatetimeLocal(ms: number | null): string {
  if (!ms) return '';
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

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
  disabled = false,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`flex items-start gap-3 rounded-xl border border-border p-3 ${disabled ? 'opacity-50' : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4"
      />
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

/**
 * The simulator of the budget card: the anchor translated into money for one giver, with the
 * gift count applied. It is the piece that stops "5 € per gift" from reading as "5 € out of my
 * pocket" when the group buys three presents each.
 */
function BudgetPreview({ settings }: { settings: GroupSettings }) {
  const { t, locale } = useI18n();
  const money = (cents: number) => formatMoney(cents, locale);
  const estimate = estimateBudget(settings);

  if (estimate.perGiverCents === null) {
    return <p className="text-xs text-muted">{t('settings.simulator.none')}</p>;
  }

  return (
    <div className="space-y-1 text-xs">
      <p className="numeric text-muted">{t('settings.simulator.multiplier', { gifts: estimate.giftsPerGiver })}</p>
      {estimate.perRecipientCents !== null ? (
        <p className="numeric">
          {t('settings.simulator.perRecipient', { amount: money(estimate.perRecipientCents) })}
        </p>
      ) : null}
      {estimate.perGiftCents !== null ? (
        <p className="numeric">{t('settings.simulator.perGift', { amount: money(estimate.perGiftCents) })}</p>
      ) : null}
      <p className="numeric font-semibold">
        {t('settings.simulator.perGiver', {
          amount: money(estimate.effectivePerGiverCents ?? estimate.perGiverCents),
        })}
      </p>
      {estimate.capped && estimate.capCents !== null ? (
        <p className="numeric text-danger">
          {t('settings.simulator.capped', {
            amount: money(estimate.capCents),
            gifts: estimate.giftsPerGiver,
            perGift: money(estimate.perGiftCents ?? 0),
            raw: money(estimate.perGiverCents),
          })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Rules editor. A preset only pre-fills this form; the group's own settings are the source
 * of truth and stay editable forever, whatever mode the group was created with.
 */
export function SettingsTab({
  group,
  members,
  viewerUid,
  isAdmin,
  isOwner,
  frozen = false,
  ceremony,
  onError,
  onSaved,
  onDeleted,
  onLeft,
}: {
  group: Group;
  members: Member[];
  viewerUid: string;
  isAdmin: boolean;
  isOwner: boolean;
  frozen?: boolean;
  ceremony?: CeremonyState | null;
  onError: (message: string) => void;
  onSaved: () => void;
  onDeleted: () => void;
  onLeft: () => void;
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
  const normalizedName = name.trim();
  const dirty =
    (normalizedName.length > 0 && normalizedName !== group.name) ||
    JSON.stringify(normalizeSettings(settings)) !== JSON.stringify(normalizeSettings(group.settings));
  useUnsavedChanges(dirty && isAdmin && !busy);
  const issues = validateSettings(settings, Math.max(group.memberCount, 1));
  const oneToOne = settings.topology === 'one_to_one';
  const teamDraw = oneToOne && settings.allowCollaborations;

  const save = async () => {
    setBusy(true);
    try {
      const next = normalizeSettings(settings);
      const modeChanged = next.ceremonyMode !== group.settings.ceremonyMode && ceremony?.active === true;
      if (modeChanged && !window.confirm(t('settings.ceremonyModeCloseConfirm'))) {
        setBusy(false);
        return;
      }
      if (name.trim() && name.trim() !== group.name) await updateGroupName(group.id, name, group.inviteCode, viewerUid);
      await updateGroupSettings({ groupId: group.id, settings: next, actorUid: viewerUid, previous: group.settings });
      if (modeChanged) await patchCeremony(group.id, { active: false });
      onSaved();
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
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
      {isAdmin && dirty ? (
        <p className="numeric rounded-xl bg-primary-soft px-4 py-2 text-xs text-warning">{t('settings.unsaved')}</p>
      ) : null}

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
            {PRESET_ORDER.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={settings.mode === mode}
                onClick={() => setSettings((current) => applyPreset(current, mode))}
                className={`touch-target rounded-full px-4 text-sm font-semibold ${
                  settings.mode === mode ? 'bg-secondary text-neutral' : 'border border-border text-muted'
                }`}
              >
                {t(PRESET_LABEL[mode])}
              </button>
            ))}
          </div>
        </div>

        {/* The gift system is the topology, shown under the name people use. A preset fixes it;
            choosing another one is what turns the preset into Custom. */}
        <div className="rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.system')}</p>
          <p className="mt-1 text-xs text-muted">{t('settings.systemHint')}</p>
          <p className="mt-2 text-xs text-muted">
            {settings.mode === 'custom'
              ? t('settings.system.free')
              : t('settings.system.lockedBy', { preset: t(PRESET_LABEL[settings.mode]) })}
          </p>
          {teamDraw ? <p className="mt-1 text-xs text-muted">{t('settings.system.teamNote')}</p> : null}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {GIFT_SYSTEMS.map((topology) => {
              const selected = settings.topology === topology;
              const lockedByPreset = settings.mode !== 'custom' && presetSystem(settings.mode) === topology;
              return (
                <button
                  key={topology}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    setSettings((current) => {
                      if (lockedByPreset) return current;
                      return changeGiftSystem(current, topology);
                    })
                  }
                  className={`touch-target rounded-xl border p-3 text-left ${
                    selected ? 'border-primary bg-primary-soft' : 'border-border text-muted'
                  }`}
                >
                  <span className="block text-sm font-semibold text-foreground">{t(SYSTEM_LABEL[topology])}</span>
                  <span className="mt-1 block text-xs text-muted">{t(SYSTEM_HINT[topology])}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Subgroups and associations only exist where the topology has edges to point at, so the
            switch is offered only there (the preset `custom` is the directed one by default). Off
            means the tab disappears from the bar and the group draws like any other. */}
        {settings.topology === 'directed' ? (
          <div className="rounded-2xl border border-border bg-surface p-4">
            <Toggle
              label={t('settings.associations')}
              hint={t('settings.associationsHint')}
              checked={settings.enableAssociations}
              onChange={(checked) => patch({ enableAssociations: checked })}
            />
          </div>
        ) : null}

        {/* Coordinación: sala secreta por persona y comentarios de cada regalo. Deshabilitado en
            amigo invisible, donde el reparto ya es secreto. El alias personalizado depende de la
            sala: sin coordinación no se ofrece. */}
        <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <Toggle
            label={t('settings.coordination')}
            hint={
              oneToOne && !settings.allowCollaborations
                ? t('settings.coordinationDisabledHint')
                : t('settings.coordinationHint')
            }
            checked={(!oneToOne || settings.allowCollaborations) && settings.enableCoordination}
            disabled={oneToOne && !settings.allowCollaborations}
            onChange={(checked) =>
              patch({
                enableCoordination: checked,
                ...(checked ? {} : { allowSecretAliases: false }),
              })
            }
          />
          <Toggle
            label={t('settings.secretAliases')}
            hint={t('settings.secretAliasesHint')}
            checked={
              (!oneToOne || settings.allowCollaborations) &&
              settings.enableCoordination &&
              settings.allowSecretAliases
            }
            disabled={(oneToOne && !settings.allowCollaborations) || !settings.enableCoordination}
            onChange={(checked) => patch({ allowSecretAliases: checked })}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Toggle
            label={t('settings.money')}
            hint={t('settings.moneyHint')}
            checked={settings.enableMoneyTracking}
            onChange={(checked) => patch({ enableMoneyTracking: checked })}
          />
          <Toggle
            label={oneToOne ? t('settings.teamsDraw') : t('settings.collaborations')}
            hint={oneToOne ? t('settings.collectivesHint') : t('settings.collaborationsHint')}
            checked={settings.allowCollaborations}
            onChange={(checked) =>
              patch(
                oneToOne
                  ? {
                      allowCollaborations: checked,
                      enableCoordination: checked,
                      ...(checked
                        ? { maxCollaboratorsPerGift: null, maxGifts: null, minGifts: null, giftCountMode: 'unlimited' }
                        : { allowSecretAliases: false }),
                    }
                  : { allowCollaborations: checked },
              )
            }
          />
        </div>

        {oneToOne && settings.allowCollaborations ? (
          <div className="rounded-2xl border border-border bg-surface p-4">
            <p className="text-sm font-semibold">{t('settings.teamGiftMode')}</p>
            <p className="mt-1 text-xs text-muted">{t('settings.teamGiftModeHint')}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {(['per_member', 'collective'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={settings.teamGiftMode === mode}
                  onClick={() => patch({ teamGiftMode: mode })}
                  className={`touch-target rounded-xl border p-3 text-left ${
                    settings.teamGiftMode === mode ? 'border-primary bg-primary-soft' : 'border-border text-muted'
                  }`}
                >
                  <span className="block text-sm font-semibold text-foreground">
                    {t(mode === 'per_member' ? 'settings.teamGiftMode.perMember' : 'settings.teamGiftMode.collective')}
                  </span>
                  <span className="mt-1 block text-xs text-muted">
                    {t(mode === 'per_member' ? 'settings.teamGiftMode.perMemberHint' : 'settings.teamGiftMode.collectiveHint')}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <section className="space-y-2 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.archive')}</p>
          <p className="text-xs text-muted">{t('settings.archiveHint')}</p>
          {isAdmin ? (
            <button
              type="button"
              disabled={busy || frozen}
              onClick={async () => {
                const next = !group.archived;
                if (!window.confirm(next ? t('settings.archiveConfirm') : t('settings.unarchiveConfirm'))) return;
                setBusy(true);
                try {
                  await setGroupArchived(group.id, viewerUid, next);
                  onSaved();
                } catch {
                  onError(t('error.generic'));
                } finally {
                  setBusy(false);
                }
              }}
              className={`touch-target mt-1 rounded-xl border px-4 text-sm font-semibold ${
                group.archived
                  ? 'border-primary text-primary'
                  : 'border-border text-secondary'
              }`}
            >
              {group.archived ? t('settings.unarchive') : t('settings.archiveAction')}
            </button>
          ) : group.archived ? (
            <p className="text-xs font-semibold text-warning">{t('settings.archivedBadge')}</p>
          ) : null}
        </section>

        <section className="space-y-2 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.ceremonyMode')}</p>
          <p className="text-xs text-muted">{t('settings.ceremonyModeHint')}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {([
              [null, t('settings.ceremonyMode.auto')],
              ['reyes', t('settings.ceremonyMode.reyes')],
              ['amigo_invisible', t('settings.ceremonyMode.ai')],
            ] as const).map(([value, label]) => (
              <button
                key={value ?? 'auto'}
                type="button"
                aria-pressed={settings.ceremonyMode === value}
                onClick={() => patch({ ceremonyMode: value })}
                className={`touch-target rounded-full px-4 text-sm font-semibold ${
                  settings.ceremonyMode === value
                    ? 'bg-secondary text-neutral'
                    : 'border border-border text-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.openingAt')}</p>
          <p className="text-xs text-muted">{t('settings.openingAtHint')}</p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="datetime-local"
              value={settings.openingAt ? toDatetimeLocal(settings.openingAt) : ''}
              onChange={(event) => {
                const ms = event.target.value ? new Date(event.target.value).getTime() : null;
                patch({ openingAt: ms && Number.isFinite(ms) ? ms : null });
              }}
              className="touch-target rounded-xl border border-border bg-surface px-3 text-sm focus:border-secondary focus:outline-none"
            />
            {settings.openingAt ? (
              <button
                type="button"
                onClick={() => patch({ openingAt: null })}
                className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-muted hover:border-danger hover:text-danger"
              >
                {t('settings.openingAtClear')}
              </button>
            ) : null}
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('settings.rulesPreview')}</p>
          <RulesSummary settings={settings} />

          <div className="space-y-3 border-t border-border pt-4">
            {settings.enableMoneyTracking ? (
              <>
                <div>
                  <p className="text-sm font-semibold">{t('settings.anchor')}</p>
                  <p className="mt-1 text-xs text-muted">{t('settings.anchorHint')}</p>
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  {ANCHORS.map((anchor) => (
                    <button
                      key={anchor.scope}
                      type="button"
                      aria-pressed={settings.budgetScope === anchor.scope}
                      onClick={() => patch({
                        budgetScope: anchor.scope,
                        accountingScope: anchor.scope === 'person'
                          ? 'per_giver'
                          : anchor.scope === 'recipient' ? 'per_recipient' : 'per_gift',
                      })}
                      className={`touch-target rounded-xl border p-3 text-left ${
                        settings.budgetScope === anchor.scope
                          ? 'border-primary bg-primary-soft'
                          : 'border-border text-muted'
                      }`}
                    >
                      <span className="block text-sm font-semibold text-foreground">{t(anchor.label)}</span>
                      <span className="mt-1 block text-xs text-muted">{t(anchor.hint)}</span>
                    </button>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <NumberField
                    label={t('settings.min')}
                    value={settings.minBudgetCents === null ? null : settings.minBudgetCents / 100}
                    onChange={(value) => {
                      const cents = value === null ? null : Math.round(value * 100);
                      patch({
                        minBudgetCents: cents,
                        amountMode: amountModeFor(cents, settings.maxBudgetCents, settings.amountMode),
                      });
                    }}
                  />
                  <NumberField
                    label={t('settings.max')}
                    value={settings.maxBudgetCents === null ? null : settings.maxBudgetCents / 100}
                    onChange={(value) => {
                      const cents = value === null ? null : Math.round(value * 100);
                      patch({
                        maxBudgetCents: cents,
                        amountMode: amountModeFor(settings.minBudgetCents, cents, settings.amountMode),
                      });
                    }}
                  />
                </div>
              </>
            ) : null}

            {/* The multiplier, next to the anchor on purpose: it is what turns a per-gift limit
                into a per-pocket one. Editable with money off too — it is a gift rule. Hidden in
                the collective draw, where each collective covers its target and there is no
                individual gift cap to set (normalizeSettings forces it to unlimited there). */}
            {!teamDraw ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <NumberField
                    label={t('settings.giftsPerGiver')}
                    value={settings.maxGifts}
                    onChange={(value) => patch({
                      maxGifts: value,
                      giftCountMode: giftCountModeFor(value, settings.minGifts),
                    })}
                  />
                  <p className="self-end text-xs text-muted">{t('settings.giftsPerGiverHint')}</p>
                </div>
                <NumberField
                  label={t('settings.minGifts')}
                  value={settings.minGifts}
                  onChange={(value) => patch({
                    minGifts: value,
                    giftCountMode: giftCountModeFor(settings.maxGifts, value),
                  })}
                />
              </>
            ) : null}

            {settings.enableMoneyTracking ? (
              <>
                <div className="space-y-2">
                  <p className="text-sm font-semibold">{t('settings.budgetMode')}</p>
                  <div className="flex flex-wrap gap-2">
                    {(['flexible', 'strict'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={settings.budgetMode === mode}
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

                {/* The brake belongs to the anchor, not to a fourth competing limit: with the
                    anchor on the giver's total it would only repeat it, so it is not offered there. */}
                {settings.budgetScope === 'person' ? null : (
                  <>
                    <Toggle
                      label={t('settings.cap')}
                      hint={t('settings.capHint')}
                      checked={settings.maxSpendPerGiverCents !== null}
                      onChange={(checked) =>
                        patch({
                          maxSpendPerGiverCents: checked
                            ? Math.max(settings.maxBudgetCents ?? 0, 1000)
                            : null,
                        })
                      }
                    />
                    {settings.maxSpendPerGiverCents !== null ? (
                      <NumberField
                        label={t('settings.capAmount')}
                        value={settings.maxSpendPerGiverCents / 100}
                        allowEmpty={false}
                        onChange={(value) =>
                          patch({ maxSpendPerGiverCents: value === null ? null : Math.round(value * 100) })
                        }
                      />
                    ) : null}
                  </>
                )}

                <div className="rounded-xl bg-neutral p-3">
                  <p className="text-sm font-semibold">{t('settings.simulator')}</p>
                  <div className="mt-2">
                    <BudgetPreview settings={settings} />
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </section>

        {settings.allowCollaborations && !oneToOne ? (
          <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
            <p className="text-sm font-semibold">{t('settings.collaborations')}</p>
            <p className="text-xs text-muted">{t('settings.maxCollaboratorsHint')}</p>
            <NumberField
              label={t('settings.maxCollaborators')}
              value={settings.maxCollaboratorsPerGift}
              onChange={(value) => patch({ maxCollaboratorsPerGift: value })}
            />
          </div>
        ) : null}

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

      {/* Leaving is a member's right in every mode, and the members tab is not always there
          (`visibleTabs` keeps the roster for admins in a one-to-one draw): the settings screen is
          the one screen every member can reach, so the same card lives here too. */}
      <LeaveGroupCard
        group={group}
        members={members}
        viewerUid={viewerUid}
        frozen={frozen}
        onLeft={onLeft}
        onError={onError}
      />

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
