/**
 * Hora relativa para los mensajes de las salas y de los comentarios («Hace 2 h», «Ayer»).
 *
 * Funciona con cualquier objeto que sepa darse en milisegundos (`createdAt.toMillis()` de
 * Firestore, un `Date`, un número) y no depende del SDK. Sin fecha devuelve cadena vacía: el
 * mensaje recién escrito aún no la trae del servidor y no debe pintar «hace 56 años».
 */
export type TimestampLike = { toMillis?: () => number; seconds?: number } | number | Date | null | undefined;

export function millisOf(value: TimestampLike): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    const millis = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(millis) ? millis : null;
  }
  if (typeof (value as { seconds?: number }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  return null;
}

/** Unidades en las que se pinta la hora relativa; los textos viven en i18n. */
export type RelativeUnit = 'now' | 'minutes' | 'hours' | 'yesterday' | 'days' | 'date';

export type RelativeStamp = { unit: RelativeUnit; value: number };

/** Clasifica un instante frente a `now` (ms). Puro: lo que se prueba es la frontera. */
export function relativeStamp(then: TimestampLike, nowMs: number = Date.now()): RelativeStamp | null {
  const millis = millisOf(then);
  if (millis === null) return null;
  const diff = Math.max(0, nowMs - millis);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return { unit: 'now', value: 0 };
  if (minutes < 60) return { unit: 'minutes', value: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: 'hours', value: hours };
  const days = Math.floor(hours / 24);
  if (days === 1) return { unit: 'yesterday', value: 1 };
  if (days < 7) return { unit: 'days', value: days };
  return { unit: 'date', value: millis };
}

export function formatRelative(
  then: TimestampLike,
  t: (key: 'time.now' | 'time.minutes' | 'time.hours' | 'time.yesterday' | 'time.days' | 'time.date', vars?: Record<string, string | number>) => string,
  locale: string,
  nowMs: number = Date.now(),
): string {
  const stamp = relativeStamp(then, nowMs);
  if (!stamp) return '';
  switch (stamp.unit) {
    case 'now':
      return t('time.now');
    case 'minutes':
      return t('time.minutes', { count: stamp.value });
    case 'hours':
      return t('time.hours', { count: stamp.value });
    case 'yesterday':
      return t('time.yesterday');
    case 'days':
      return t('time.days', { count: stamp.value });
    default:
      return t('time.date', {
        date: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(stamp.value)),
      });
  }
}
