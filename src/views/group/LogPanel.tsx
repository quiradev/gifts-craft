import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { subscribeEvents } from '../../data/events';
import { eventLine } from '../../lib/events';
import type { EventType, GroupEvent } from '../../lib/events';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';

/**
 * El Registro, tal cual: una línea por hecho y una hora.
 *
 * Se suscribe al abrirse (y solo entonces): la sección de miembros se mira mucho y el registro
 * poco, así que no tiene sentido pagar una consulta por cada visita al grupo. La colección es
 * append-only, de modo que un snapshot que llega tarde no puede contradecir a uno anterior.
 *
 * El pintado vive en `LogList`, sin Firestore: es lo que permite mirar la lista en un banco de
 * pruebas a 390 px sin una sesión de verdad.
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
};

export function LogList({
  events,
  namesByUid,
  failed = false,
}: {
  /** `null` while the first snapshot has not arrived. */
  events: GroupEvent[] | null;
  namesByUid: Map<string, string>;
  failed?: boolean;
}) {
  const { t, locale } = useI18n();
  const when = (at: number | null) =>
    at === null ? '' : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{t('log.subtitle')}</p>

      {failed ? (
        <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">{t('log.error')}</p>
      ) : events === null ? (
        <p className="text-sm text-muted">{t('log.loading')}</p>
      ) : events.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">{t('log.empty')}</p>
      ) : (
        <ol className="divide-y divide-border rounded-2xl border border-border bg-surface px-4">
          {events.map((event) => (
            <li key={event.id} className="flex gap-3 py-3">
              <Icon name={ICON[event.type] ?? 'info'} size={18} className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0">
                <p className="text-sm">{eventLine(event, t, namesByUid)}</p>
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
    </div>
  );
}

export function LogPanel({
  groupId,
  namesByUid,
}: {
  groupId: string;
  namesByUid: Map<string, string>;
}) {
  const [events, setEvents] = useState<GroupEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    return subscribeEvents(groupId, (next) => setEvents(next), () => setFailed(true));
  }, [groupId]);

  return <LogList events={events} namesByUid={namesByUid} failed={failed} />;
}
