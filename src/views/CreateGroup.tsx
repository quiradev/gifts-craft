import { useState } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { createGroup } from '../data/groups';
import { navigate } from '../app/router';

type Mode = 'secret_santa' | 'all_to_all' | 'custom';

const MODE_OPTIONS: { value: Mode; label: TranslationKey; description: TranslationKey }[] = [
  { value: 'secret_santa', label: 'preset.secret_santa', description: 'create.mode.secret_santa.hint' },
  { value: 'all_to_all', label: 'preset.all_to_all', description: 'create.mode.all_to_all.hint' },
  { value: 'custom', label: 'preset.custom', description: 'create.mode.custom.hint' },
];

export function CreateGroup() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<Mode>('secret_santa');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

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
      });
      navigate(`/g/${groupId}`);
    } catch {
      setError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto max-w-xl space-y-5">
      <h1 className="font-display text-2xl font-bold">{t('create.title')}</h1>

      <div className="space-y-5 rounded-2xl border border-border bg-surface p-5">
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

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t('create.modeLabel')}</legend>
          {MODE_OPTIONS.map((option) => {
            const selected = mode === option.value;
            return (
              <label
                key={option.value}
                className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors ${
                  selected ? 'border-primary bg-primary-soft' : 'border-border bg-surface'
                }`}
              >
                <input
                  type="radio"
                  name="mode"
                  value={option.value}
                  checked={selected}
                  onChange={() => setMode(option.value)}
                  className="mt-1 size-4 accent-[var(--color-primary)]"
                />
                <span>
                  <span className="block text-sm font-semibold">{t(option.label)}</span>
                  <span className="block text-sm text-muted">{t(option.description)}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy}
            className="touch-target flex-1 rounded-xl bg-primary px-4 py-3 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
          >
            {t('action.create')}
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="touch-target rounded-xl border border-border px-4 text-muted"
          >
            {t('action.cancel')}
          </button>
        </div>
      </div>
    </section>
  );
}
