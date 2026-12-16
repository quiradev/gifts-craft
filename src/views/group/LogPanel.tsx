import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { subscribeEvents } from '../../data/events';
import { deriveLog, eventLine, mergeLog } from '../../lib/events';
import type { EventType, GroupEvent, LogEntry } from '../../lib/events';
import type { Group, Member } from '../../data/groups';
import type { Wish } from '../../lib/wishes';
import { formatMoney } from '../../lib/money';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';

/**
 * El Registro, compuesto de dos fuentes y ordenado por fecha.
 *
 * - **Lo que ya existe se lee, no se copia**: la creación del grupo (`createdAt`), el alta de un
 *   miembro (`joinedAt`), su salida (`leftAt`), cada deseo añadido (`createdAt`) y cada compra
 *   (`boughtAt`). Es lo que pidió el dueño: lecturas agregadas, no una tabla paralela. Y en el caso
 *   de la compra es además la única forma honesta: su precio vive en el espacio del comprador, y el
 *   destinatario no puede leerlo.
 * - **Lo que no tiene fecha en ningún sitio se guarda**: cambios de reglas, renombrados, roles,
 *   expulsiones y sorteo, en `groups/{gid}/events` (append-only).
 *
 * Si esa colección no está disponible (una release de reglas que no llegó, un despliegue a medias),
 * el registro **sigue funcionando** con lo derivado y lo dice en una línea discreta: nunca enseña un
 * error por el suplemento que falta.
 */
const ICON: Record<EventType, IconName> = {
  'group.created': 'group',
  'group.renamed': 'edit',
  'settings.changed': 'settings',
  'member.joined': 'person_add',
  'member.left': 'logout',
  'member.removed': 'person_remove',
  'admin.granted': 'admin_panel_settings',
  'admin.removed': 'admin_panel_settings',
  'draw.drawn': 'casino',
  'draw.cleared': 'close',
  'wish.added': 'redeem',
  'wish.bought': 'payments',
};

export function LogList({
  entries,
  namesByUid,
  note = null,
}: {
  /** `null` while the first snapshot has not arrived. */
  entries: LogEntry[] | null;
  namesByUid: Map<string, string>;
  /** A discreet line under the list: what this view could not read, said without an alarm. */
  note?: string | null;
}) {
  const { t, locale } = useI18n();
  const when = (at: number | null) =>
    at === null ? '' : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));
  const money = (cents: number) => formatMoney(cents, locale);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{t('log.subtitle')}</p>

      {entries === null ? (
        <p className="text-sm text-muted">{t('log.loading')}</p>
      ) : entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">{t('log.empty')}</p>
      ) : (
        <ol className="divide-y divide-border rounded-2xl border border-border bg-surface px-4">
          {entries.map((event) => (
            <li key={event.id} className="flex gap-3 py-3">
              <Icon name={ICON[event.type] ?? 'info'} size={18} className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0">
                <p className="text-sm">{eventLine(event, t, namesByUid, money)}</p>
                {event.at !== null ? (
                  <p className="text-xs text-muted">
                    <time dateTime={new Date(event.at).toISOString()}>{when(event.at)}</time>
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </div>
  );
}

export function LogPanel({
  group,
  members,
  wishes,
  viewerUid,
}: {
  group: Group;
  members: Member[];
  wishes: Wish[];
  viewerUid: string;
}) {
  const { t } = useI18n();
  const [stored, setStored] = useState<GroupEvent[] | null>(null);
  const [storedFailed, setStoredFailed] = useState(false);

  useEffect(() => {
    setStored(null);
    setStoredFailed(false);
    return subscribeEvents(group.id, (next) => setStored(next), () => setStoredFailed(true));
  }, [group.id]);

  const namesByUid = useMemo(
    () => new Map(members.map((member) => [member.uid, member.displayName])),
    [members],
  );
  const derived = useMemo(
    () => deriveLog({ group, members, wishes, viewerUid }),
    [group, members, wishes, viewerUid],
  );
  const entries = useMemo(() => mergeLog(stored ?? [], derived), [stored, derived]);

  return (
    <LogList entries={entries} namesByUid={namesByUid} note={storedFailed ? t('log.derivedOnly') : null} />
  );
}
