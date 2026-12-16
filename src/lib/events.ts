import type { TranslationKey } from '../i18n';
import type { GroupSettings } from './settings';

/**
 * El Registro del grupo: una línea por hecho, en una colección que solo crece.
 *
 * Reglas de la casa, y por qué:
 *
 * - **Referencias, no copias.** Un evento guarda `actorUid` / `subjectUid`, nunca un nombre ni el
 *   título de un deseo: el nombre se resuelve al pintar desde la ficha de miembro. Si alguien
 *   cambia su nombre, el Registro cuenta el pasado con el nombre de hoy — que es lo que un registro
 *   de personas quiere decir (`docs/GROUP-HISTORY.md §3.1`).
 * - **Nada que se pueda reescribir.** Las reglas permiten crear y leer; actualizar y borrar, no
 *   (salvo cerrar el grupo, que se lleva su registro por delante). Un registro editable no es un
 *   registro.
 * - **Solo hechos del grupo en esta primera versión**: creado, renombrado, reglas, entradas,
 *   salidas, expulsiones, roles y sorteo. Los hechos de un regalo (reservado, comprado) viven en la
 *   ruta del deseo para que el destinatario no pueda ni listarlos; llegan con la segunda mitad del
 *   diseño, y este módulo no los finge.
 * - **La frase no vive aquí.** Este módulo devuelve claves y nombres; los textos están en los
 *   catálogos, así que se traduce igual que el resto de la app y nada de esto depende de React.
 */

export const EVENT_TYPES = [
  'group.created',
  'group.renamed',
  'settings.changed',
  'member.joined',
  'member.left',
  'member.removed',
  'admin.granted',
  'admin.removed',
  'draw.drawn',
  'draw.cleared',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export type GroupEvent = {
  id: string;
  type: EventType;
  /** Server time in ms, or `null` while the snapshot still has the pending timestamp. */
  at: number | null;
  actorUid: string;
  subjectUid: string | null;
  /**
   * `settings.changed` only: the fields that changed, comma-separated, in a fixed order. Never a
   * value — a budget is the group's business, but the event does not become a second copy of it.
   */
  detail: string | null;
};

export const EVENT_TYPE_SET: ReadonlySet<string> = new Set(EVENT_TYPES);

/**
 * The settings worth a line, in the order a rule matrix reads them. Two fields that mean one thing
 * to a reader (`maxBudgetCents` and `minBudgetCents`) share a label, and the list dedupes.
 */
const SETTING_ORDER: (keyof GroupSettings)[] = [
  'mode',
  'topology',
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
  'enableAssociations',
  'visibilityMode',
  'wishlistMode',
];

const SETTING_LABEL: Partial<Record<keyof GroupSettings, TranslationKey>> = {
  mode: 'log.field.mode',
  topology: 'log.field.topology',
  maxGifts: 'log.field.gifts',
  minGifts: 'log.field.gifts',
  maxBudgetCents: 'log.field.budget',
  minBudgetCents: 'log.field.budget',
  budgetScope: 'log.field.scope',
  budgetMode: 'log.field.budgetMode',
  maxSpendPerGiverCents: 'log.field.cap',
  enableMoneyTracking: 'log.field.money',
  allowCollaborations: 'log.field.collaboration',
  maxCollaboratorsPerGift: 'log.field.collaborators',
  enableAssociations: 'log.field.associations',
  visibilityMode: 'log.field.visibility',
  wishlistMode: 'log.field.wishlist',
};

/** The fields that really changed. Compared as stored, so an untouched field is never logged. */
export function changedSettingFields(
  before: Partial<GroupSettings>,
  after: Partial<GroupSettings>,
): string[] {
  return SETTING_ORDER.filter(
    (field) => JSON.stringify(before[field] ?? null) !== JSON.stringify(after[field] ?? null),
  );
}

/** The comma list the event stores, or `null` when nothing worth naming changed. */
export function settingFieldsDetail(before: Partial<GroupSettings>, after: Partial<GroupSettings>): string | null {
  const fields = changedSettingFields(before, after);
  return fields.length === 0 ? null : fields.join(',');
}

const FALLBACK_FIELDS = (detail: string | null) => (detail ?? '').split(',').filter(Boolean);

/**
 * The changed fields in words. A key nobody translated is shown as it is: this reads like a log,
 * and a log that hides what it does not know is worse than one with a raw key in it.
 */
export function settingFieldsText(
  detail: string | null,
  t: (key: TranslationKey) => string,
): string {
  const labels = FALLBACK_FIELDS(detail).map((key) => {
    const label = SETTING_LABEL[key as keyof GroupSettings];
    return label ? t(label) : key;
  });
  return [...new Set(labels)].join(', ');
}

/** One line per event, in the reader's language. Names come resolved, never stored. */
export function eventLine(
  event: GroupEvent,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  names: Map<string, string>,
): string {
  const actor = names.get(event.actorUid) ?? t('log.someone');
  const subject = event.subjectUid ? (names.get(event.subjectUid) ?? t('log.someone')) : actor;
  switch (event.type) {
    case 'group.created':
      return t('log.line.created', { name: actor });
    case 'group.renamed':
      return t('log.line.renamed', { name: actor });
    case 'settings.changed':
      return t('log.line.settings', { name: actor, fields: settingFieldsText(event.detail, t) });
    case 'member.joined':
      return t('log.line.joined', { name: subject });
    case 'member.left':
      return t('log.line.left', { name: subject });
    case 'member.removed':
      return t('log.line.removed', { name: subject, by: actor });
    case 'admin.granted':
      return t('log.line.adminGranted', { name: subject, by: actor });
    case 'admin.removed':
      return t('log.line.adminRemoved', { name: subject, by: actor });
    case 'draw.drawn':
      return t('log.line.draw', { name: actor });
    case 'draw.cleared':
      return t('log.line.drawCleared', { name: actor });
    default:
      return t('log.line.unknown');
  }
}
