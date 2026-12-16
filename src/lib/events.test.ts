import { describe, expect, it } from 'vitest';
import { changedSettingFields, eventLine, settingFieldsDetail, settingFieldsText } from './events';
import type { GroupEvent } from './events';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import { es } from '../i18n/es';
import type { TranslationKey } from '../i18n';

/** The real catalogue, with the same interpolation the provider does. */
const t = (key: TranslationKey, vars?: Record<string, string | number>) => {
  const template = es[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
};

const names = new Map([
  ['ana', 'Ana'],
  ['luis', 'Luis'],
]);

const event = (overrides: Partial<GroupEvent>): GroupEvent => ({
  id: 'e1',
  type: 'member.joined',
  at: 1_700_000_000_000,
  actorUid: 'ana',
  subjectUid: null,
  detail: null,
  ...overrides,
});

describe('the group log', () => {
  it('only names settings that really changed', () => {
    const base = normalizeSettings(DEFAULT_PRESETS.custom);
    expect(changedSettingFields(base, base)).toEqual([]);
    const changed = normalizeSettings({ ...base, enableMoneyTracking: true, visibilityMode: 'hidden' });
    expect(changedSettingFields(base, changed)).toEqual(['enableMoneyTracking', 'visibilityMode']);
    expect(settingFieldsDetail(base, changed)).toBe('enableMoneyTracking,visibilityMode');
    expect(settingFieldsDetail(base, base)).toBeNull();
  });

  it('turns the changed fields into words, once per idea', () => {
    expect(settingFieldsText('maxBudgetCents,minBudgetCents', t)).toBe(t('log.field.budget'));
    expect(settingFieldsText('mode,enableMoneyTracking', t)).toBe(`${t('log.field.mode')}, ${t('log.field.money')}`);
    // A key nobody translated is shown as it is: the log does not hide what it does not know.
    expect(settingFieldsText('futureField', t)).toBe('futureField');
    expect(settingFieldsText(null, t)).toBe('');
  });

  it('writes a line per event, with names resolved at read time', () => {
    expect(eventLine(event({}), t, names)).toBe('Ana entró en el grupo.');
    expect(eventLine(event({ type: 'member.joined', subjectUid: 'luis' }), t, names)).toBe('Luis entró en el grupo.');
    expect(eventLine(event({ type: 'member.removed', subjectUid: 'luis' }), t, names)).toBe('Ana sacó a Luis del grupo.');
    expect(eventLine(event({ type: 'group.created' }), t, names)).toBe('Ana creó el grupo.');
    expect(eventLine(event({ type: 'draw.cleared' }), t, names)).toBe('Ana invalidó el sorteo.');
  });

  it('does not invent a name it does not have', () => {
    expect(eventLine(event({ type: 'member.joined', subjectUid: 'unknown' }), t, names))
      .toBe('Alguien entró en el grupo.');
    expect(eventLine(event({ actorUid: 'ghost', type: 'group.renamed' }), t, names)).toBe(
      'Alguien cambió el nombre del grupo.',
    );
  });

  it('describes the settings change with the actor in the sentence', () => {
    expect(
      eventLine(event({ type: 'settings.changed', detail: 'enableMoneyTracking' }), t, names),
    ).toBe(`Ana cambió las reglas: ${t('log.field.money')}.`);
  });

  it('has a line for a type this version does not know', () => {
    expect(eventLine(event({ type: 'wish.exploded' as GroupEvent['type'] }), t, names)).toBe(
      'Un cambio que esta versión no sabe describir.',
    );
  });
});
