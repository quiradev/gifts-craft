import { describe, expect, it } from 'vitest';
import { changedSettingFields, deriveLog, eventLine, mergeLog, settingFieldsDetail, settingFieldsText } from './events';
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
  ['marta', 'Marta'],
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

describe('the derived half of the log', () => {
  const stamp = (ms: number) => ({ toMillis: () => ms });
  const group = { createdAt: stamp(1_000), ownerUid: 'ana' };
  const members = [
    { uid: 'ana', joinedAt: stamp(1_000) },
    { uid: 'luis', joinedAt: stamp(3_000), leftAt: stamp(9_000) },
  ];
  const wishes = [
    {
      id: 'w1',
      title: 'Libro',
      recipientUid: 'marta',
      createdByUid: 'ana',
      createdAt: stamp(2_000),
      state: null,
    },
    {
      id: 'w2',
      title: 'Taza',
      recipientUid: 'marta',
      createdByUid: 'luis',
      createdAt: stamp(2_500),
      state: { status: 'bought', boughtAt: stamp(5_000), boughtByUid: 'luis', priceCents: 1500 },
    },
    {
      // Bought for the viewer: their own gift's price is none of their business.
      id: 'w3',
      title: 'Mío',
      recipientUid: 'ana',
      createdByUid: 'luis',
      createdAt: stamp(2_600),
      state: { status: 'bought', boughtAt: stamp(6_000), boughtByUid: 'luis', priceCents: 900 },
    },
  ];

  it('reads creation, joins, leaves and purchases without storing them', () => {
    const entries = deriveLog({ group, members, wishes, viewerUid: 'ana' });
    const kinds = entries.map((entry) => `${entry.type}:${entry.subjectUid ?? ''}`);
    expect(kinds).toContain('group.created:');
    expect(kinds).toContain('member.joined:luis');
    expect(kinds).toContain('member.left:luis');
    expect(kinds).toContain('wish.added:marta');
    expect(kinds).toContain('wish.bought:marta');
  });

  it('never tells the viewer what was spent on them', () => {
    const entries = deriveLog({ group, members, wishes, viewerUid: 'ana' });
    expect(entries.some((entry) => entry.id === 'wish.bought:w3')).toBe(false);
    expect(entries.some((entry) => entry.id === 'wish.added:w3')).toBe(true);
  });

  it('puts the newest first and mixes both sources', () => {
    const stored = [
      { id: 'e1', type: 'group.renamed' as const, at: 4_000, actorUid: 'ana', subjectUid: null, detail: null },
    ];
    const merged = mergeLog(stored, deriveLog({ group, members, wishes, viewerUid: 'ana' }));
    expect(merged[0]?.at).toBe(9_000);
    expect(merged.at(-1)?.at).toBe(1_000);
    expect(merged.some((entry) => entry.source === 'stored')).toBe(true);
    expect(merged.some((entry) => entry.source === 'derived')).toBe(true);
  });

  it('writes the purchase line with the amount', () => {
    const entries = deriveLog({ group, members, wishes, viewerUid: 'ana' });
    const bought = entries.find((entry) => entry.type === 'wish.bought');
    expect(bought).toBeTruthy();
    expect(eventLine(bought!, t, names, (cents) => `${cents / 100} €`)).toBe(
      'Luis marcó Taza como comprado para Marta por 15 €.',
    );
  });
});
