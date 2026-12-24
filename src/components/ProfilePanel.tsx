import { useEffect, useMemo, useState } from 'react';
import { LOCALES, useI18n } from '../i18n';
import type { Locale, TranslationKey } from '../i18n';
import { initials, sameProfile, validateProfile } from '../lib/profile';
import type { ProfileDraft, ProfileIssue } from '../lib/profile';
import { inputClass, Sheet } from './Sheet';

/**
 * The person's own settings: how they appear to the rest of the group and how the app talks
 * to them. Everything account-shaped lives here, so the header keeps a single entry point.
 */

export function Avatar({
  name,
  photoURL,
  className = 'size-8 text-xs',
}: {
  name: string;
  photoURL: string;
  className?: string;
}) {
  // A link can be valid and still be broken (deleted file, hotlink block): the initials are
  // the failure state, so the group never sees a torn-image icon.
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photoURL]);

  if (photoURL && !broken) {
    return (
      <img
        src={photoURL}
        alt=""
        onError={() => setBroken(true)}
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-primary font-semibold text-surface ${className}`}
    >
      {initials(name)}
    </span>
  );
}

/** Header entry point: the person's face, because that is what they recognise. */
export function ProfileButton({
  name,
  photoURL,
  onClick,
}: {
  name: string;
  photoURL: string;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t('profile.open')}
      title={t('profile.open')}
      className="touch-target flex max-w-[12rem] items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1 pr-3 text-left hover:border-secondary"
    >
      <Avatar name={name} photoURL={photoURL} />
      <span className="truncate text-sm font-semibold">{name || t('profile.anonymous')}</span>
    </button>
  );
}

export function LanguagePicker({
  disabled = false,
  onChange,
}: {
  disabled?: boolean;
  /** Called after the locale is applied, so the caller can also store the preference. */
  onChange?: (locale: Locale) => void;
}) {
  const { locale, setLocale } = useI18n();
  return (
    <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-0.5">
      {LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          disabled={disabled}
          onClick={() => {
            setLocale(code);
            onChange?.(code);
          }}
          aria-pressed={locale === code}
          className={`touch-target rounded-full px-3 text-xs font-semibold uppercase tracking-wide transition-colors disabled:opacity-50 ${
            locale === code ? 'bg-secondary text-neutral' : 'text-muted hover:text-secondary'
          }`}
        >
          {code}
        </button>
      ))}
    </div>
  );
}

export type ProfileSaveOutcome = { groupsUpdated: number; groupsFailed: string[] };

/**
 * Presentational form: no Firebase, no auth. The panel below wires it, and a test or a
 * preview harness can render it with plain callbacks.
 */
export function ProfileForm({
  initial,
  saving = false,
  onSave,
  onSignOut,
  onLocaleChange,
  onDirtyChange,
}: {
  initial: ProfileDraft;
  saving?: boolean;
  onSave: (draft: ProfileDraft) => Promise<ProfileSaveOutcome | void>;
  onSignOut: () => void;
  onLocaleChange?: (locale: Locale) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ProfileDraft>(initial);
  const [status, setStatus] = useState<'idle' | 'saved' | 'partial' | 'failed'>('idle');
  const [failedCount, setFailedCount] = useState(0);
  const [busy, setBusy] = useState(false);

  // The panel can be opened before the profile document arrives.
  useEffect(() => setDraft(initial), [initial.displayName, initial.photoURL]);

  const validation = useMemo(() => validateProfile(draft), [draft]);
  const unchanged = sameProfile(validation.value, initial);
  const working = busy || saving;
  useEffect(() => {
    onDirtyChange?.(!unchanged);
  }, [unchanged, onDirtyChange]);

  const save = async () => {
    if (!validation.ok) return;
    setBusy(true);
    setStatus('idle');
    try {
      const outcome = await onSave(validation.value);
      if (outcome && outcome.groupsFailed.length > 0) {
        setFailedCount(outcome.groupsFailed.length);
        setStatus('partial');
      } else {
        setStatus('saved');
      }
    } catch {
      setStatus('failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <Avatar name={validation.value.displayName} photoURL={validation.value.photoURL} className="size-16 text-lg" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{t('profile.identity')}</p>
            <p className="text-xs text-muted">{t('profile.identityHint')}</p>
          </div>
        </div>

        <label className="block text-sm font-semibold">
          {t('profile.name')}
          <input
            value={draft.displayName}
            onChange={(event) => setDraft((current) => ({ ...current, displayName: event.target.value }))}
            maxLength={80}
            className={`mt-1 ${inputClass}`}
          />
          <span className="mt-1 block text-xs font-normal text-muted">{t('profile.nameHint')}</span>
        </label>

        <label className="block text-sm font-semibold">
          {t('profile.photo')}
          <input
            value={draft.photoURL}
            onChange={(event) => setDraft((current) => ({ ...current, photoURL: event.target.value }))}
            placeholder="https://…"
            inputMode="url"
            className={`mt-1 ${inputClass}`}
          />
          <span className="mt-1 block text-xs font-normal text-muted">{t('profile.photoHint')}</span>
        </label>

        {draft.photoURL ? (
          <button
            type="button"
            onClick={() => setDraft((current) => ({ ...current, photoURL: '' }))}
            className="touch-target rounded-xl border border-border px-3 text-xs font-semibold text-muted hover:text-secondary"
          >
            {t('profile.photoClear')}
          </button>
        ) : null}

        {validation.issues.length > 0 ? (
          <ul className="space-y-1 rounded-xl bg-primary-soft px-3 py-2 text-xs text-warning">
            {validation.issues.map((issue) => (
              <li key={issue.code}>{t(issueKey(issue), issue.detail ?? {})}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="space-y-2 rounded-2xl border border-border bg-surface p-4">
        <p className="text-sm font-semibold">{t('profile.preferences')}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">{t('profile.language')}</span>
          <LanguagePicker disabled={working} onChange={onLocaleChange} />
        </div>
        <p className="text-xs text-muted">{t('profile.languageHint')}</p>
      </section>

      {status !== 'idle' ? (
        <p
          role="status"
          className={`rounded-xl px-3 py-2 text-xs ${
            status === 'saved' ? 'bg-neutral text-success' : status === 'partial' ? 'bg-primary-soft text-warning' : 'bg-primary-soft text-danger'
          }`}
        >
          {status === 'saved'
            ? t('profile.saved')
            : status === 'partial'
              ? t('profile.savedPartial', { count: failedCount })
              : t('error.generic')}
        </p>
      ) : null}

      <div className="flex gap-2">
        <button
          type="button"
          disabled={working || !validation.ok || unchanged}
          onClick={() => void save()}
          className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
        >
          {working ? t('common.saving') : t('profile.save')}
        </button>
      </div>

      <section className="space-y-2 rounded-2xl border border-border bg-surface p-4">
        <p className="text-sm font-semibold">{t('profile.session')}</p>
        <p className="text-xs text-muted">{t('profile.sessionHint')}</p>
        <button
          type="button"
          onClick={onSignOut}
          className="touch-target rounded-xl border border-border px-4 text-sm text-muted hover:text-secondary"
        >
          {t('action.signOut')}
        </button>
      </section>
    </div>
  );
}

function issueKey(issue: ProfileIssue): TranslationKey {
  return `issue.${issue.code}` as TranslationKey;
}

/** Wired panel: the shell only has to decide when it is open. */
export function ProfilePanel({
  open,
  onClose,
  name,
  photoURL,
  saving,
  onSave,
  onSignOut,
  onLocaleChange,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  photoURL: string;
  saving?: boolean;
  onSave: (draft: ProfileDraft) => Promise<ProfileSaveOutcome | void>;
  onSignOut: () => void;
  onLocaleChange?: (locale: Locale) => void;
}) {
  const { t } = useI18n();
  const [dirty, setDirty] = useState(false);
  return (
    <Sheet open={open} title={t('profile.title')} onClose={onClose} dirty={dirty}>
      <ProfileForm
        initial={{ displayName: name, photoURL }}
        saving={saving}
        onSave={onSave}
        onSignOut={onSignOut}
        onLocaleChange={onLocaleChange}
        onDirtyChange={setDirty}
      />
    </Sheet>
  );
}
