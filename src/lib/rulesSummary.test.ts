import { describe, expect, it } from 'vitest';
import type { TranslationKey } from '../i18n';
import { es } from '../i18n/es';
import { rulesSignature, summarizeRules } from './rulesSummary';
import type { GroupSettings } from './settings';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';

/** Rendering stub: the lines keep their key and variables, which is all these tests assert. */
function fakeT(key: TranslationKey, vars?: Record<string, string | number>): string {
  return vars ? `${key} ${JSON.stringify(vars)}` : key;
}

/** The real Spanish catalogue, interpolated like the app does: catches a key that does not exist. */
function realT(key: TranslationKey, vars?: Record<string, string | number>): string {
  const template = (es as Record<string, string>)[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

const money = (cents: number) => `${(cents / 100).toFixed(2)} €`;

function textsOf(settings: GroupSettings): string[] {
  return summarizeRules(settings, fakeT, money).map((line) => line.text);
}

describe('the rules card never paints a missing number', () => {
  /** A group stored before the spend cap existed: the key is absent, not null. */
  const legacy = { ...DEFAULT_PRESETS.all_to_all } as GroupSettings;
  delete (legacy as Partial<GroupSettings>).maxSpendPerGiverCents;

  it('says nothing about the cap instead of formatting undefined', () => {
    const texts = textsOf(legacy);
    expect(texts.join(' ')).not.toContain('NaN');
    expect(texts.some((text) => text.startsWith('rules.cap'))).toBe(false);
  });

  it('still prints the cap when the group set one', () => {
    const capped = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, maxSpendPerGiverCents: 1200 });
    const line = textsOf(capped).find((text) => text.startsWith('rules.cap'));
    expect(line).toContain('12.00 €');
    expect(line).not.toContain('NaN');
  });

  it('renders the cap sentence in Spanish without a hole', () => {
    const capped = normalizeSettings({ ...DEFAULT_PRESETS.all_to_all, maxSpendPerGiverCents: 1200 });
    const text = summarizeRules(capped, realT, money)
      .map((line) => line.text)
      .find((value) => value.includes('topada'));
    expect(text).toContain('12.00');
    expect(text).not.toContain('NaN');
    expect(text).not.toContain('{amount}');
  });
});

describe('collective draw summary', () => {
  it('names the collective scope and gift mode instead of the individual cycle', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      allowCollaborations: true,
      maxCollaboratorsPerGift: null,
    });
    const lines = summarizeRules(settings, fakeT, money);
    expect(lines.some((line) => line.text === 'rules.scope.teams')).toBe(true);
    expect(lines.some((line) => line.text === 'rules.team.perMember')).toBe(true);
    expect(lines.some((line) => line.text === 'rules.scope.cycle')).toBe(false);
    const present = normalizeSettings({ ...settings, teamGiftMode: 'collective' });
    expect(summarizeRules(present, fakeT, money).some((line) => line.text === 'rules.team.present')).toBe(true);
  });
});

describe('directed giving summary', () => {
  it('describes directed giving instead of all-to-all', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.custom,
      topology: 'directed',
      enableAssociations: true,
    });
    const texts = textsOf(settings);
    expect(texts).toContain('rules.scope.directed');
    expect(texts).not.toContain('rules.scope.all');
    expect(texts).not.toContain('rules.participation.free');
  });
});

describe('rules signature', () => {
  it('is stable for identical rules', () => {
    const a = normalizeSettings(DEFAULT_PRESETS.all_to_all);
    const b = normalizeSettings(DEFAULT_PRESETS.all_to_all);
    expect(rulesSignature(a)).toBe(rulesSignature(b));
  });

  it('changes when a rule that members can feel changes', () => {
    const base = normalizeSettings(DEFAULT_PRESETS.all_to_all);
    expect(rulesSignature({ ...base, budgetMode: 'strict' })).not.toBe(rulesSignature(base));
    expect(rulesSignature({ ...base, visibilityMode: 'hidden' })).not.toBe(rulesSignature(base));
  });
});

describe('plain-language summary', () => {
  it('leads with the mode and highlights budget and buyer visibility', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      minBudgetCents: 2000,
      maxBudgetCents: 5000,
      budgetScope: 'person',
      budgetMode: 'strict',
    });
    const lines = summarizeRules(settings, fakeT, money);

    expect(lines[0]).toEqual({ text: 'rules.mode.all_to_all', tone: 'headline' });
    const budget = lines.find((line) => line.text.startsWith('rules.budget.strict.range'));
    expect(budget?.tone).toBe('highlight');
    expect(budget?.text).toContain('"scope":"settings.scope.person"');
    expect(budget?.text).toContain('20.00 €');
    expect(lines.some((line) => line.text === 'rules.visibility.visual')).toBe(true);
  });

  it('says that all-to-all does not force anyone to join every gift', () => {
    const settings = normalizeSettings(DEFAULT_PRESETS.all_to_all);
    expect(summarizeRules(settings, fakeT, money).map((line) => line.text)).toContain(
      'rules.participation.free',
    );
  });

  it('does not mention participation rules in a Secret Santa', () => {
    const texts = textsOf(normalizeSettings(DEFAULT_PRESETS.secret_santa));
    expect(texts).not.toContain('rules.participation.free');
    expect(texts).toContain('rules.scope.cycle');
  });

  it('explains money being off instead of showing a budget', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.custom,
      enableMoneyTracking: false,
      maxBudgetCents: 5000,
    });
    const texts = textsOf(settings);
    expect(texts).toContain('rules.budget.off');
    expect(texts).not.toContain('rules.budget.none');
  });

  it('renders every budget combination from the real catalogue, with no missing keys', () => {
    const combinations: Partial<GroupSettings>[] = [
      { minBudgetCents: null, maxBudgetCents: null },
      { minBudgetCents: 1000, maxBudgetCents: null },
      { minBudgetCents: null, maxBudgetCents: 5000 },
      { minBudgetCents: 1000, maxBudgetCents: 5000 },
    ];
    for (const budgetMode of ['flexible', 'strict'] as const) {
      for (const scope of ['gift', 'person'] as const) {
        for (const combo of combinations) {
          const settings = normalizeSettings({
            ...DEFAULT_PRESETS.all_to_all,
            enableMoneyTracking: true,
            budgetMode,
            budgetScope: scope,
            ...combo,
          });
          const lines = summarizeRules(settings, realT, money);
          expect(lines.length).toBeGreaterThan(4);
          for (const line of lines) {
            expect(line.text).not.toContain('rules.');
            expect(line.text).not.toContain('undefined');
            expect(line.text).not.toMatch(/\{\w+\}/);
          }
        }
      }
    }
  });
});
