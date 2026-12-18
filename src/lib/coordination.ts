import type { GroupSettings } from './settings';

/**
 * Coordinación: la sala secreta por persona y los comentarios de cada regalo.
 *
 * Todo lo que decide «quién ve esto», «cómo me llamo» y «qué plantilla se inserta» vive aquí,
 * fuera de las vistas, para poder probarlo sin Firestore ni navegador. Las vistas solo pintan.
 */

export const ALIAS_MAX = 20;
export const MESSAGE_MAX = 500;

/** Presets de alias que ofrece el editor de la sala secreta (además del alias automático). */
export const ALIAS_PRESETS = ['Oliver', 'Duende', 'Reno', 'Emisario', 'Santa'] as const;

export type CoordinationSettings = Pick<GroupSettings, 'mode' | 'enableCoordination' | 'allowSecretAliases'>;

/**
 * Si el grupo coordina: la sala secreta y los comentarios existen solo cuando el ajuste está
 * encendido y la modalidad no es amigo invisible (allí el reparto ya es secreto y se oculta).
 */
export function coordinationAvailable(settings: CoordinationSettings | null | undefined): boolean {
  if (!settings) return false;
  return settings.enableCoordination === true && settings.mode !== 'secret_santa';
}

/** El alias automático de la posición `index` (0-based) en el grupo o en el regalo. */
export function automaticAlias(index: number): string {
  return `Comprador #${Math.max(0, Math.floor(index)) + 1}`;
}

/** Reconoce un alias automático y devuelve su número (1-based), o `null`. */
export function automaticAliasNumber(alias: string | null | undefined): number | null {
  const match = /^Comprador #(\d+)$/.exec((alias ?? '').trim());
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/**
 * El alias con el que habla un miembro en la sala secreta: su alias personalizado si el grupo lo
 * permite y lo tiene, y si no el automático según su posición en el grupo.
 *
 * `memberIndex` es la posición del miembro en el listado estable del grupo (por `joinedAt`), que es
 * la que da el número del alias automático.
 */
export function secretAliasFor(input: {
  customAlias: string | null | undefined;
  allowCustom: boolean;
  memberIndex: number;
}): string {
  const custom = (input.customAlias ?? '').trim();
  if (input.allowCustom && custom) return custom.slice(0, ALIAS_MAX);
  return automaticAlias(input.memberIndex);
}

/**
 * El alias con el que habla un comprador en los comentarios de un regalo: **siempre**
 * `Comprador #N`, por su posición en la lista de compradores de ese regalo. Los alias
 * personalizados no se usan aquí (lo pide la especificación).
 */
export function buyerAliasFor(buyers: readonly { uid: string }[], uid: string): string | null {
  const index = buyers.findIndex((buyer) => buyer.uid === uid);
  return index < 0 ? null : automaticAlias(index);
}

/**
 * El alias con el que habla cualquiera en los comentarios de un regalo. Un comprador habla como
 * `Comprador #N`; quien todavía no está apuntado (quiere participar en un regalo reservado por
 * otra persona) habla con su nombre, recortado al límite del campo, porque quien reservó tiene
 * que saber quién le está pidiendo entrar.
 */
export function commentAliasFor(input: {
  buyers: readonly { uid: string }[];
  uid: string;
  fallbackName: string;
}): string {
  const buyer = buyerAliasFor(input.buyers, input.uid);
  if (buyer) return buyer;
  const name = input.fallbackName.trim().slice(0, ALIAS_MAX);
  return name || 'Participante';
}

/** Plantillas de las sugerencias rápidas de la sala secreta. */
export const ROOM_TEMPLATES = ['group_add', 'straighten', 'local_shipping'] as const;
export type RoomTemplate = (typeof ROOM_TEMPLATES)[number];

/** Sanea un alias que llega del formulario: recortado y como mucho `ALIAS_MAX` caracteres. */
export function cleanAlias(value: string): string {
  return value.trim().slice(0, ALIAS_MAX);
}

/** Sanea el texto de un mensaje: recortado y como mucho `MESSAGE_MAX`; vacío no se envía. */
export function cleanMessage(value: string): string {
  return value.trim().slice(0, MESSAGE_MAX);
}
