import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { createGroup } from '../data/groups';
import { navigate } from '../app/router';
import {
  DEFAULT_PRESETS,
  SYSTEM_PRESET,
  applyPreset,
  normalizeSettings,
} from '../lib/settings';
import type { GameMode, GroupSettings, Topology } from '../lib/settings';
import { PresetScene } from '../components/PresetScene';
import { RulesSummary } from '../components/GroupRules';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/Icon';

const PRESETS: { mode: GameMode; label: TranslationKey; hint: TranslationKey }[] = [
  { mode: 'secret_santa', label: 'preset.secret_santa', hint: 'create.mode.secret_santa.hint' },
  { mode: 'all_to_all', label: 'preset.all_to_all', hint: 'create.mode.all_to_all.hint' },
  { mode: 'birthday_pot', label: 'preset.birthday_pot', hint: 'create.mode.birthday_pot.hint' },
  { mode: 'blind_bag', label: 'preset.blind_bag', hint: 'create.mode.blind_bag.hint' },
  { mode: 'custom', label: 'preset.custom', hint: 'create.mode.custom.hint' },
];

const CUSTOM_SYSTEMS: {
  topology: Topology;
  scene: GameMode;
  label: TranslationKey;
  hint: TranslationKey;
}[] = [
  {
    topology: 'directed',
    scene: 'custom',
    label: 'create.options.topology.directed',
    hint: 'create.options.topology.directedHint',
  },
  {
    topology: 'all_to_all',
    scene: 'all_to_all',
    label: 'create.options.topology.all_to_all',
    hint: 'create.options.topology.all_to_allHint',
  },
  {
    topology: 'many_to_one',
    scene: 'birthday_pot',
    label: 'create.options.topology.many_to_one',
    hint: 'create.options.topology.many_to_oneHint',
  },
  {
    topology: 'unassigned',
    scene: 'blind_bag',
    label: 'create.options.topology.unassigned',
    hint: 'create.options.topology.unassignedHint',
  },
];

const STEPS: TranslationKey[] = [
  'create.step.mode',
  'create.step.config',
  'create.step.summary',
];

/** The settings the summary previews and `createGroup` receives for the chosen cards. */
function buildSettings(mode: GameMode, teams: boolean, customTopology: Topology): GroupSettings {
  if (mode === 'custom') {
    const preset = applyPreset(DEFAULT_PRESETS.custom, SYSTEM_PRESET[customTopology]);
    return normalizeSettings({ ...preset, mode: 'custom' });
  }
  if (mode === 'secret_santa' && teams) {
    // Team draw: one_to_one with collective gifts (participantUnit becomes 'subgroup').
    return normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      allowCollaborations: true,
      maxCollaboratorsPerGift: null,
    });
  }
  return normalizeSettings(DEFAULT_PRESETS[mode]);
}

export function CreateGroup() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<GameMode>('secret_santa');
  const [teams, setTeams] = useState(false);
  const [customTopology, setCustomTopology] = useState<Topology>('directed');
  const [infoMode, setInfoMode] = useState<GameMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settings = useMemo(
    () => buildSettings(mode, teams, customTopology),
    [mode, teams, customTopology],
  );

  if (!user) return null;

  const presetLabel = (value: GameMode): string =>
    t((PRESETS.find((preset) => preset.mode === value)?.label ?? 'preset.custom') as TranslationKey);

  const submit = async () => {
    if (!name.trim()) {
      setError(t('error.nameRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const groupId = await createGroup({
        uid: user.uid,
        displayName: user.displayName?.trim() || user.email?.trim() || '',
        photoURL: user.photoURL ?? '',
        name,
        mode,
        settings,
      });
      navigate(`/g/${groupId}`);
    } catch {
      setError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    setError(null);
    setStep((current) => Math.min(2, current + 1));
  };

  return (
    <section className="mx-auto max-w-xl space-y-5">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold">{t('create.title')}</h1>
        <ol className="flex flex-wrap items-center gap-2 text-xs" aria-label={t('create.title')}>
          {STEPS.map((label, index) => {
            const state = index === step ? 'current' : index < step ? 'done' : 'todo';
            return (
              <li key={label} className="flex items-center gap-2">
                <span
                  aria-current={state === 'current' ? 'step' : undefined}
                  className={`grid size-5 place-items-center rounded-full text-[11px] font-semibold ${
                    state === 'current'
                      ? 'bg-primary text-surface'
                      : state === 'done'
                        ? 'bg-primary-soft text-primary'
                        : 'border border-border text-muted'
                  }`}
                >
                  {state === 'done' ? <Icon name="check" size={12} /> : index + 1}
                </span>
                <span className={state === 'current' ? 'font-semibold text-secondary' : 'text-muted'}>
                  {t(label)}
                </span>
                {index < STEPS.length - 1 ? <span className="h-px w-4 bg-border" aria-hidden="true" /> : null}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="space-y-5 rounded-2xl border border-border bg-surface p-5">
        {step === 0 ? (
          <>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
              {t('create.chooseMode')}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t('create.modeLabel')}>
              {PRESETS.map((preset) => {
                const selected = mode === preset.mode;
                return (
                  <div
                    key={preset.mode}
                    className={`relative rounded-2xl border p-3 transition-colors ${
                      selected ? 'border-primary bg-primary-soft' : 'border-border bg-surface'
                    }`}
                  >
                    {selected ? (
                      <span className="absolute right-2 top-2 text-primary">
                        <Icon name="check_circle" size={18} />
                      </span>
                    ) : null}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setMode(preset.mode);
                        setError(null);
                      }}
                      className="block w-full text-left"
                    >
                      <PresetScene
                        mode={preset.mode}
                        teams={preset.mode === 'secret_santa' && teams}
                        className="h-24"
                      />
                      <span className="mt-2 block text-sm font-semibold">{t(preset.label)}</span>
                      <span className="mt-0.5 block text-sm text-muted">{t(preset.hint)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInfoMode(preset.mode)}
                      className="touch-target mt-2 inline-flex items-center gap-1 text-xs font-semibold text-muted underline-offset-4 hover:text-secondary hover:underline"
                    >
                      <Icon name="info" size={14} />
                      {t('create.moreInfo')}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <label className="block">
              <span className="text-sm font-semibold">{t('create.nameLabel')}</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('create.namePlaceholder')}
                maxLength={80}
                className="touch-target mt-1.5 w-full rounded-xl border border-border bg-surface px-3 focus:border-secondary focus:outline-none"
              />
            </label>

            {mode === 'secret_santa' ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">{t('create.options.secret_santa.title')}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      { value: false, label: 'create.options.classic', hint: 'create.options.classicHint' },
                      { value: true, label: 'create.options.teams', hint: 'create.options.teamsHint' },
                    ] as const
                  ).map((option) => {
                    const selected = teams === option.value;
                    return (
                      <button
                        key={String(option.value)}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setTeams(option.value)}
                        className={`rounded-2xl border p-3 text-left transition-colors ${
                          selected ? 'border-primary bg-primary-soft' : 'border-border bg-surface'
                        }`}
                      >
                        <PresetScene mode="secret_santa" teams={option.value} className="h-20" />
                        <span className="mt-2 block text-sm font-semibold">{t(option.label)}</span>
                        <span className="mt-0.5 block text-sm text-muted">{t(option.hint)}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            {mode === 'custom' ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">{t('create.options.custom.title')}</legend>
                <div className="grid grid-cols-2 gap-3">
                  {CUSTOM_SYSTEMS.map((system) => {
                    const selected = customTopology === system.topology;
                    return (
                      <button
                        key={system.topology}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setCustomTopology(system.topology)}
                        className={`rounded-2xl border p-3 text-left transition-colors ${
                          selected ? 'border-primary bg-primary-soft' : 'border-border bg-surface'
                        }`}
                      >
                        <PresetScene mode={system.scene} className="h-16" />
                        <span className="mt-2 block text-sm font-semibold">{t(system.label)}</span>
                        <span className="mt-0.5 block text-xs text-muted">{t(system.hint)}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            {mode !== 'secret_santa' && mode !== 'custom' ? (
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-neutral p-3">
                <PresetScene mode={mode} className="h-16 w-28 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">{presetLabel(mode)}</p>
                  <p className="text-sm text-muted">
                    {t(PRESETS.find((preset) => preset.mode === mode)?.hint ?? 'create.rulesHint')}
                  </p>
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <div className="rounded-2xl border border-border bg-neutral p-4 text-center">
              <PresetScene mode={mode} teams={mode === 'secret_santa' && teams} className="mx-auto h-28 max-w-xs" />
              <p className="mt-2 font-display text-lg font-bold">{name.trim() || t('create.namePlaceholder')}</p>
              <p className="text-sm text-muted">
                {presetLabel(mode)}
                {mode === 'secret_santa'
                  ? ` · ${t(teams ? 'create.options.teams' : 'create.options.classic')}`
                  : null}
                {mode === 'custom'
                  ? ` · ${t(
                      CUSTOM_SYSTEMS.find((system) => system.topology === customTopology)?.label ??
                        'create.options.topology.directed',
                    )}`
                  : null}
              </p>
            </div>
            <div className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
                {t('create.summary.title')}
              </h2>
              <RulesSummary settings={settings} />
              <p className="text-xs text-muted">{t('create.rulesHint')}</p>
            </div>
          </>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((current) => Math.max(0, current - 1))}
              disabled={busy}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {t('create.back')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="touch-target rounded-xl border border-border px-4 text-muted"
            >
              {t('action.cancel')}
            </button>
          )}
          {step < 2 ? (
            <button
              type="button"
              onClick={next}
              className="touch-target flex-1 rounded-xl bg-primary px-4 py-3 font-semibold text-surface hover:bg-primary-hover"
            >
              {t('create.next')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={busy}
              className="touch-target flex-1 rounded-xl bg-primary px-4 py-3 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? t('create.creating') : t('action.create')}
            </button>
          )}
        </div>
      </div>

      <Sheet
        open={infoMode !== null}
        title={infoMode ? presetLabel(infoMode) : ''}
        onClose={() => setInfoMode(null)}
        footer={
          <button
            type="button"
            onClick={() => setInfoMode(null)}
            className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover"
          >
            {t('rules.gotIt')}
          </button>
        }
      >
        {infoMode ? (
          <>
            <PresetScene
              mode={infoMode}
              teams={infoMode === 'secret_santa' && teams}
              className="mx-auto h-28 max-w-xs"
            />
            <div className="mt-4">
              <RulesSummary settings={normalizeSettings(DEFAULT_PRESETS[infoMode])} />
            </div>
          </>
        ) : null}
      </Sheet>
    </section>
  );
}
