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
  // Derived, never stored: they are read from the wish itself, which is also the only way the
  // recipient's blindness survives (a purchase event in the group's collection would be readable
  // by the person the gift is for).
  'wish.added',
  'wish.bought',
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
 * Una línea del registro, con lo que el pintor necesita y el evento no guarda.
 *
 * `wishTitle` y `amountCents` no están en `GroupEvent` a propósito: no se persisten, se leen del
 * deseo en el momento de pintar. Es la diferencia entre un registro que **apunta** y uno que
 * **copia** — el título de un regalo cambia, y el registro no debe quedarse con la copia vieja.
 */
export type LogEntry = GroupEvent & {
  source: 'stored' | 'derived';
  wishTitle?: string | null;
  amountCents?: number | null;
};

type Stamp = { toMillis?: () => number } | null | undefined;
const millis = (stamp: Stamp): number | null => {
  const value = stamp?.toMillis?.();
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

type DerivableWish = {
  id: string;
  title: string;
  recipientUid: string;
  createdByUid: string;
  createdAt?: Stamp;
  state?: {
    status?: string;
    boughtAt?: unknown;
    boughtByUid?: string | null;
    priceCents?: number | null;
  } | null;
};

/**
 * Los hechos que **no** se guardan: se leen de los datos que ya existen.
 *
 * El encargo del dueño era un registro de lecturas agregadas, no una tabla paralela: «agregar un
 * deseo, modificar algo…», ordenado por fecha. La mitad de esos hechos ya tienen su fecha en el
 * documento que los cuenta — el alta de un miembro en `joinedAt`, la salida en `leftAt`, la
 * creación del grupo en `createdAt`, la compra en `boughtAt` — así que guardarlos otra vez sería
 * duplicar; y en el caso de la compra, además, sería enseñarle al destinatario el precio de su
 * propio regalo.
 *
 * Lo que sí se guarda (`groups/{gid}/events`) es exactamente lo que no tiene fecha en ningún
 * sitio: cambios de reglas, renombrados, roles y el sorteo. Ver `docs/TASKS.md` (T79).
 *
 * Un hecho, una fuente. Si algo se puede derivar, no se escribe: así no hay líneas repetidas y el
 * registro no depende de que un despliegue de reglas haya llegado.
 */
export function deriveLog(input: {
  group: { createdAt?: Stamp; ownerUid: string } | null;
  members: Array<{ uid: string; joinedAt?: Stamp; leftAt?: Stamp; removedAt?: Stamp }>;
  wishes: DerivableWish[];
  /** Who is looking: the recipient of a wish never reads the purchase of it. */
  viewerUid: string;
}): LogEntry[] {
  const entries: LogEntry[] = [];

  const created = millis(input.group?.createdAt);
  if (input.group && created !== null) {
    entries.push({
      id: 'group.created',
      type: 'group.created',
      at: created,
      actorUid: input.group.ownerUid,
      subjectUid: null,
      detail: null,
      source: 'derived',
    });
  }

  for (const member of input.members) {
    const joinedAt = millis(member.joinedAt);
    if (joinedAt !== null) {
      entries.push({
        id: `member.joined:${member.uid}`,
        type: 'member.joined',
        at: joinedAt,
        actorUid: member.uid,
        subjectUid: member.uid,
        detail: null,
        source: 'derived',
      });
    }
    const leftAt = millis(member.leftAt);
    if (leftAt !== null) {
      entries.push({
        id: `member.left:${member.uid}`,
        type: 'member.left',
        at: leftAt,
        actorUid: member.uid,
        subjectUid: member.uid,
        detail: null,
        source: 'derived',
      });
    }
    // A removal keeps its own stored line: the record marks it, but the *actor* lives nowhere.
  }

  for (const wish of input.wishes) {
    const addedAt = millis(wish.createdAt);
    if (addedAt !== null) {
      entries.push({
        id: `wish.added:${wish.id}`,
        type: 'wish.added',
        at: addedAt,
        actorUid: wish.createdByUid,
        subjectUid: wish.recipientUid,
        detail: null,
        source: 'derived',
        wishTitle: wish.title,
      });
    }
    const state = wish.state;
    if (!state || state.status !== 'bought') continue;
    // The recipient's own list arrives with no state at all (`private/state` is denied to them),
    // so this line cannot leak through that door either.
    if (wish.recipientUid === input.viewerUid) continue;
    const boughtAt = millis(state.boughtAt as Stamp);
    if (boughtAt === null) continue;
    entries.push({
      id: `wish.bought:${wish.id}`,
      type: 'wish.bought',
      at: boughtAt,
      actorUid: state.boughtByUid ?? '',
      subjectUid: wish.recipientUid,
      detail: null,
      source: 'derived',
      wishTitle: wish.title,
      amountCents: state.priceCents ?? null,
    });
  }

  return entries;
}

/** Stored + derived, newest first. Derived entries never collide with stored ones: the kinds differ. */
export function mergeLog(stored: GroupEvent[], derived: LogEntry[]): LogEntry[] {
  const all: LogEntry[] = [
    ...stored.map((event) => ({ ...event, source: 'stored' as const })),
    ...derived,
  ];
  return all.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 200);
}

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
  event: LogEntry | GroupEvent,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  names: Map<string, string>,
  formatCents: (cents: number) => string = (cents) => (cents / 100).toFixed(2),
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
    case 'wish.added': {
      const entry = event as LogEntry;
      return t('log.line.wishAdded', {
        name: actor,
        title: entry.wishTitle || t('wishes.noTitle'),
        for: names.get(entry.subjectUid ?? '') ?? t('log.someone'),
      });
    }
    case 'wish.bought': {
      const title = (event as LogEntry).wishTitle || t('wishes.noTitle');
      const amountCents = (event as LogEntry).amountCents ?? null;
      const forName = names.get(event.subjectUid ?? '') ?? t('log.someone');
      const buyer = event.actorUid ? actor : t('log.someone');
      return amountCents === null
        ? t('log.line.wishBought', { name: buyer, title, for: forName })
        : t('log.line.wishBoughtAmount', { name: buyer, title, for: forName, amount: formatCents(amountCents) });
    }
    default:
      return t('log.line.unknown');
  }
}
