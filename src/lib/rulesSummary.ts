import type { TranslationKey } from '../i18n';
import type { BudgetScope, GroupSettings } from './settings';

/**
 * The anchor's name, in the catalogue. One map so the rules summary, the settings form and the
 * reservation sheet cannot label the same setting three different ways.
 */
export const SCOPE_KEY: Record<BudgetScope, TranslationKey> = {
  gift: 'settings.scope.gift',
  person: 'settings.scope.person',
  recipient: 'settings.scope.recipient',
};

/**
 * The group rules in plain language, built from settings only.
 *
 * Copy lives in the catalogues (this module carries keys and numbers, never sentences), and
 * the function is pure so the same lines can be rendered in the settings form and in the
 * dialog every member sees. `tone` is what the dialog uses to highlight what actually
 * changes behaviour: the mode, the budget and who is allowed to know who bought.
 */

export type RuleTone = 'headline' | 'highlight' | 'normal';
export type RuleLine = { text: string; tone: RuleTone };

const MODE_KEY: Record<GroupSettings['mode'], TranslationKey> = {
  secret_santa: 'rules.mode.secret_santa',
  all_to_all: 'rules.mode.all_to_all',
  custom: 'rules.mode.custom',
  birthday_pot: 'rules.mode.birthday_pot',
  blind_bag: 'rules.mode.blind_bag',
};

const WISHLIST_KEY: Record<GroupSettings['wishlistMode'], TranslationKey> = {
  strict_list: 'rules.wishlist.strict_list',
  flexible: 'rules.wishlist.flexible',
  free_ideas: 'rules.wishlist.free_ideas',
};

const SIGNATURE_FIELDS: (keyof GroupSettings)[] = [
  'mode',
  'maxGifts',
  'minGifts',
  'maxBudgetCents',
  'minBudgetCents',
  'budgetScope',
  'budgetMode',
  'maxSpendPerGiverCents',
  'enableMoneyTracking',
  'allowCollaborations',
  'maxCollaboratorsPerGift',
  'visibilityMode',
  'wishlistMode',
];

/**
 * Stable short hash of every rule that changes what a member sees, used only as a
 * localStorage key: dismissing the dialog once per rules version, not once per session.
 * Reads fields in a fixed order so a Firestore round-trip cannot reorder the signature.
 */
export function rulesSignature(settings: GroupSettings): string {
  const raw = SIGNATURE_FIELDS.map((field) => `${field}:${String(settings[field])}`).join('|');
  let hash = 5381;
  for (let index = 0; index < raw.length; index += 1) {
    hash = ((hash << 5) + hash + raw.charCodeAt(index)) | 0;
  }
  return (hash >>> 0).toString(36);
}

function budgetLine(
  settings: GroupSettings,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  formatCents: (cents: number) => string,
): RuleLine {
  if (!settings.enableMoneyTracking) return { text: t('rules.budget.off'), tone: 'highlight' };

  const { minBudgetCents: minRaw, maxBudgetCents: maxRaw } = settings;
  const min = minRaw ?? null;
  const max = maxRaw ?? null;
  if (min === null && max === null) return { text: t('rules.budget.none'), tone: 'highlight' };

  const mode = settings.budgetMode === 'strict' ? 'strict' : 'flexible';
  const scope = t(SCOPE_KEY[settings.budgetScope]);
  const suffix = min !== null && max !== null ? 'range' : max !== null ? 'max' : 'min';
  const vars: Record<string, string | number> = { scope };
  if (min !== null) vars.min = formatCents(min);
  if (max !== null) vars.max = formatCents(max);

  return {
    text: t(`rules.budget.${mode}.${suffix}` as TranslationKey, vars),
    tone: 'highlight',
  };
}

function collaborationLine(
  settings: GroupSettings,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
): RuleLine {
  if (settings.topology === 'one_to_one' && settings.allowCollaborations) {
    return {
      text: t(
        settings.teamGiftMode === 'collective' ? 'rules.team.present' : 'rules.team.perMember',
      ),
      tone: 'normal',
    };
  }
  if (!settings.allowCollaborations) return { text: t('rules.collab.off'), tone: 'normal' };
  if (settings.maxCollaboratorsPerGift !== null) {
    return {
      text: t('rules.collab.max', { max: settings.maxCollaboratorsPerGift }),
      tone: 'normal',
    };
  }
  return { text: t('rules.collab.on'), tone: 'normal' };
}

export function summarizeRules(
  settings: GroupSettings,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  formatCents: (cents: number) => string,
): RuleLine[] {
  /**
   * A group stored before the brake existed has no `spendCap` key at all, so the value is
   * `undefined` rather than null; formatting that printed "NaN %" on the rules card. The cap is
   * read through one null here, and the doc is filled with defaults when it is hydrated
   * (`src/data/groups.ts`), so both sides agree.
   */
  const capCents = settings.maxSpendPerGiverCents ?? null;

  const teamDraw = settings.topology === 'one_to_one' && settings.allowCollaborations;
  const lines: RuleLine[] = [
    { text: t(MODE_KEY[settings.mode]), tone: 'headline' },
    {
      text: t(
        settings.topology === 'directed'
          ? 'rules.scope.directed'
          : settings.mode === 'secret_santa' && !teamDraw
            ? 'rules.scope.cycle'
            : teamDraw
              ? 'rules.scope.teams'
              : 'rules.scope.all',
      ),
      tone: 'normal',
    },
    ...(settings.mode === 'secret_santa' || settings.topology === 'directed'
      ? []
      : [{ text: t('rules.participation.free'), tone: 'normal' as RuleTone }]),
    { text: t('rules.blind'), tone: 'normal' },
    budgetLine(settings, t, formatCents),
    ...(settings.enableMoneyTracking && capCents !== null
      ? [
          {
            text: t('rules.cap', { amount: formatCents(capCents) }),
            tone: 'highlight' as RuleTone,
          },
        ]
      : []),
    collaborationLine(settings, t),
  ];

  if (settings.minGifts !== null) {
    lines.push({ text: t('rules.gifts.min', { min: settings.minGifts }), tone: 'normal' });
  }
  if (settings.maxGifts !== null) {
    lines.push({ text: t('rules.gifts.max', { max: settings.maxGifts }), tone: 'normal' });
  }
  if (settings.minGifts === null && settings.maxGifts === null) {
    lines.push({ text: t('rules.gifts.none'), tone: 'normal' });
  }

  lines.push({
    text: t(
      settings.visibilityMode === 'hidden' ? 'rules.visibility.hidden' : 'rules.visibility.visual',
    ),
    tone: 'highlight',
  });
  lines.push({ text: t(WISHLIST_KEY[settings.wishlistMode]), tone: 'normal' });

  return lines;
}
