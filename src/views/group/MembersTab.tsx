import { useState } from 'react';
import { useI18n } from '../../i18n';
import { removeMember, setMemberRole } from '../../data/groupAdmin';
import type { Group, Member } from '../../data/groups';
import type { Wish } from '../../lib/wishes';
import { Menu } from '../../components/Menu';
import type { MenuItem } from '../../components/Menu';
import { LeaveGroupCard } from '../../components/LeaveGroupCard';
import { Sheet } from '../../components/Sheet';
import { LogPanel } from './LogPanel';
import { ceremonyModeFor } from '../../lib/ceremony';
import type { CeremonyState } from '../../lib/ceremony';
import { navigate } from '../../app/router';

export function MembersTab({
  group,
  members,
  viewerUid,
  isOwner,
  canRemove,
  wishes,
  frozen = false,
  ceremony,
  onStartCeremony,
  hasDraw = false,
  drawVersion,
  onShowReveal,
  onError,
  onLeft,
  onRemoved,
}: {
  group: Group;
  members: Member[];
  viewerUid: string;
  isOwner: boolean;
  canRemove: boolean;
  /** The board's wishes, for the log's derived half (who added what, what was bought). */
  wishes: Wish[];
  /** Set when the viewer no longer belongs to the group: the list stays, the actions go. */
  frozen?: boolean;
  /** Estado en vivo de la entrega de regalos (uno por grupo). */
  ceremony?: CeremonyState | null;
  /** Abre la entrega como gestor; el abridor elegido empieza la partida. */
  onStartCeremony?: (openerUid: string, giftCount?: number) => Promise<void>;
  /** Tarjeta «Tu sorteo»: solo el dueño de la asignación puede abrir la revelación. */
  hasDraw?: boolean;
  drawVersion?: string;
  onShowReveal?: () => void;
  onError: (message: string) => void;
  onLeft: () => void;
  onRemoved: (name: string) => void;
}) {
  const { t } = useI18n();
  /**
   * Miembros y Registro son dos vistas de la misma sección, como los deseos y la lista negra: un
   * botón en la cabecera en vez de otra pestaña en la barra de abajo, que en el móvil ya va llena.
   */
  const [view, setView] = useState<'members' | 'log'>('members');
  const [confirmingUid, setConfirmingUid] = useState<string | null>(null);
  const [removingUid, setRemovingUid] = useState<string | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [openerUid, setOpenerUid] = useState('');
  const [giftCount, setGiftCount] = useState(1);
  const [starting, setStarting] = useState(false);
  const ceremonyMode = ceremonyModeFor(group.settings);
  // El propio gestor también puede abrir sus regalos: la ceremonia activa le deja leer el
  // estado de su lista mientras es el abridor. Antes se excluía a sí mismo y no había forma
  // de que le tocara abrir sin otro móvil.
  const potentialOpeners = members;
  const openerName = members.find((member) => member.uid === ceremony?.openerId)?.displayName ?? '—';
  const managerName = members.find((member) => member.uid === ceremony?.managerId)?.displayName ?? '—';

  const startCeremony = async () => {
    const opener = openerUid || potentialOpeners[0]?.uid;
    if (!opener || !onStartCeremony || starting) return;
    setStarting(true);
    try {
      await onStartCeremony(
        opener,
        ceremonyMode === 'amigo_invisible' ? Math.max(1, Math.min(20, giftCount || 1)) : undefined,
      );
      setStartOpen(false);
      navigate(`/g/${group.id}/ceremony`);
    } catch {
      onError(t('error.generic'));
    } finally {
      setStarting(false);
    }
  };

  const change = async (member: Member, makeAdmin: boolean) => {
    try {
      await setMemberRole(group.id, member.uid, makeAdmin ? 'admin' : 'member', group.ownerUid);
    } catch {
      onError(t('error.generic'));
    }
  };

  const remove = async (member: Member) => {
    setRemovingUid(member.uid);
    try {
      await removeMember(group.id, member.uid, viewerUid);
      onRemoved(member.displayName);
    } catch {
      onError(t('error.generic'));
    } finally {
      setRemovingUid(null);
      setConfirmingUid(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <h2 className="font-display text-xl font-bold">{t(view === 'log' ? 'log.title' : 'members.title')}</h2>

      <div
        role="group"
        aria-label={t('log.board.label')}
        className="flex gap-1 rounded-xl border border-border bg-surface p-1 sm:w-fit"
      >
        {(['members', 'log'] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={`touch-target flex-1 rounded-xl px-3 py-1.5 text-sm font-semibold sm:flex-none ${
              view === id ? 'bg-secondary text-neutral' : 'text-muted hover:text-secondary'
            }`}
          >
            {t(id === 'log' ? 'log.tab' : 'members.title')}
          </button>
        ))}
      </div>

      {view === 'log' ? (
        <LogPanel group={group} members={members} wishes={wishes} viewerUid={viewerUid} />
      ) : (
        <>
      {hasDraw && onShowReveal ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              {t('members.myDraw')}
              <span className="rounded-full bg-neutral px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">
                {t('members.myDrawVersion', { version: (drawVersion ?? '').slice(0, 8) || '—' })}
              </span>
            </p>
            <p className="text-sm text-muted">{t('members.myDrawHint')}</p>
          </div>
          <button
            type="button"
            onClick={onShowReveal}
            className="touch-target rounded-xl border border-secondary px-4 text-sm font-semibold text-secondary"
          >
            {t('members.myDrawOpen')}
          </button>
        </section>
      ) : null}

      {onStartCeremony ? (
        <section
          className={`space-y-2 rounded-2xl border p-4 ${
            ceremony?.active
              ? 'border-success/50 bg-success/10'
              : 'border-border bg-surface'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-2 font-semibold">
                {t('ceremony.cardTitle')}
                {ceremony?.active ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-success">
                    <span className="inline-block size-1.5 rounded-full bg-success" aria-hidden="true" />
                    {t('ceremony.live')}
                  </span>
                ) : null}
              </p>
              <p className="text-sm text-muted">
                {ceremony?.active
                  ? t('ceremony.cardActive', { opener: openerName, manager: managerName })
                  : t('ceremony.cardHint', {
                      mode: ceremonyMode === 'amigo_invisible'
                        ? t('ceremony.modeAi')
                        : t('ceremony.modeReyes'),
                    })}
              </p>
            </div>
            {ceremony?.active ? (
              <button
                type="button"
                onClick={() => navigate(`/g/${group.id}/ceremony`)}
                className="touch-target rounded-xl bg-success px-4 text-sm font-semibold text-surface"
              >
                {t('ceremony.enterLive')}
              </button>
            ) : (
              <button
                type="button"
                disabled={frozen || group.archived || potentialOpeners.length === 0}
                onClick={() => {
                  setOpenerUid(potentialOpeners[0]?.uid ?? '');
                  setStartOpen(true);
                }}
                className="touch-target rounded-xl bg-primary px-4 text-sm font-semibold text-surface disabled:opacity-50"
              >
                {t('ceremony.start')}
              </button>
            )}
          </div>
          {!ceremony?.active && potentialOpeners.length === 0 ? (
            <p className="text-xs text-muted">{t('ceremony.needTwo')}</p>
          ) : null}
          {group.archived && !ceremony?.active ? (
            <p className="text-xs font-semibold text-warning">{t('ceremony.archivedNote')}</p>
          ) : null}
        </section>
      ) : null}
      <p className="text-sm text-muted">{t('members.rolesHint')}</p>

      <ul className="space-y-2">
        {members.map((member) => {
          const isOwnerRow = member.uid === group.ownerUid;
          const isAdminRow = isOwnerRow || group.adminUids?.includes(member.uid);
          const removable = canRemove && !isOwnerRow && member.uid !== viewerUid;
          /** Only the creator names admins, and a group the viewer left keeps no controls. */
          const promotable = isOwner && !isOwnerRow && !frozen;
          /** The phone's version of the two words: same handlers, opened from one `⋮`. */
          const items: MenuItem[] = [];
          if (promotable) {
            items.push({
              id: 'role',
              label: isAdminRow ? t('members.removeAdmin') : t('members.makeAdmin'),
              icon: isAdminRow ? 'person_remove' : 'admin_panel_settings',
              onSelect: () => void change(member, !isAdminRow),
            });
          }
          if (removable) {
            items.push({
              id: 'remove',
              label: t('members.remove'),
              icon: 'delete',
              tone: 'danger',
              onSelect: () => setConfirmingUid(member.uid),
            });
          }
          return (
            <li key={member.uid} className="rounded-2xl border border-border bg-surface p-3">
              <div className="flex items-center gap-3">
                {member.photoURL ? (
                  <img src={member.photoURL} alt="" width={36} height={36} className="size-9 rounded-full" />
                ) : (
                  <span className="grid size-9 place-items-center rounded-full bg-primary-soft text-sm font-semibold">
                    {member.displayName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {member.displayName}
                  {member.uid === viewerUid ? ` (${t('members.you')})` : ''}
                </span>
                <span className="rounded-full bg-neutral px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  {isOwnerRow ? t('group.role.owner') : isAdminRow ? t('group.role.admin') : t('group.role.member')}
                </span>

                {/* Two words, two sizes. From `sm` they fit as buttons and stay visible; on a
                    phone they were crammed next to the name and cut ("Quitar admin" wrapped over
                    the avatar), so they hide behind one `⋮` that opens them as a floating menu.
                    Same actions, same handlers — the phone just names them one tap later. */}
                {promotable || removable ? (
                  <>
                    <div className="hidden shrink-0 items-center gap-2 sm:flex">
                      {promotable ? (
                        <button
                          type="button"
                          onClick={() => void change(member, !isAdminRow)}
                          className="touch-target shrink-0 rounded-xl border border-border px-3 text-xs font-semibold text-secondary"
                        >
                          {isAdminRow ? t('members.removeAdmin') : t('members.makeAdmin')}
                        </button>
                      ) : null}
                      {removable ? (
                        <button
                          type="button"
                          onClick={() => setConfirmingUid(member.uid === confirmingUid ? null : member.uid)}
                          className="touch-target shrink-0 rounded-xl border border-danger px-3 text-xs font-semibold text-danger"
                        >
                          {t('members.remove')}
                        </button>
                      ) : null}
                    </div>
                    <div className="shrink-0 sm:hidden">
                      <Menu label={t('members.actions', { name: member.displayName })} items={items} />
                    </div>
                  </>
                ) : null}
              </div>

              {confirmingUid === member.uid ? (
                <div className="mt-3 space-y-2 border-t border-border pt-3">
                  <p className="text-sm font-semibold">
                    {t('members.removeConfirm', { name: member.displayName, group: group.name })}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={removingUid === member.uid}
                      onClick={() => void remove(member)}
                      className="touch-target flex-1 rounded-xl bg-danger px-4 text-sm font-semibold text-surface disabled:opacity-50"
                    >
                      {removingUid === member.uid ? t('members.removing') : t('members.removeYes')}
                    </button>
                    <button
                      type="button"
                      disabled={removingUid === member.uid}
                      onClick={() => setConfirmingUid(null)}
                      className="touch-target rounded-xl border border-border px-4 text-sm text-muted"
                    >
                      {t('members.removeNo')}
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <LeaveGroupCard
        group={group}
        members={members}
        viewerUid={viewerUid}
        frozen={frozen}
        onLeft={onLeft}
        onError={onError}
      />
        </>
      )}
      <Sheet
        open={startOpen}
        title={t('ceremony.startTitle')}
        onClose={() => setStartOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setStartOpen(false)}
              className="touch-target flex-1 rounded-xl border border-border px-4 text-sm font-semibold text-muted"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={starting || !potentialOpeners.some((member) => member.uid === openerUid)}
              onClick={() => void startCeremony()}
              className="touch-target flex-1 rounded-xl bg-primary px-4 text-sm font-semibold text-surface disabled:opacity-50"
            >
              {t('ceremony.startConfirm')}
            </button>
          </>
        }
      >
        <p className="text-sm text-muted">{t('ceremony.startHint')}</p>
        <label className="mt-3 block text-sm font-semibold">
          {t('ceremony.startOpener')}
          <select
            value={openerUid}
            onChange={(event) => setOpenerUid(event.target.value)}
            className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm"
          >
            {potentialOpeners.map((member) => (
              <option key={member.uid} value={member.uid}>
                {member.displayName}
              </option>
            ))}
          </select>
        </label>
        {ceremonyMode === 'amigo_invisible' ? (
          <label className="mt-3 block text-sm font-semibold">
            {t('ceremony.startGiftCount')}
            <input
              type="number"
              min={1}
              max={20}
              value={giftCount}
              onChange={(event) => setGiftCount(Number(event.target.value) || 1)}
              className="mt-1 w-28 rounded-xl border border-border bg-surface px-3 py-2 text-sm"
            />
            <span className="mt-1 block text-xs font-normal text-muted">
              {t('ceremony.startGiftCountHint')}
            </span>
          </label>
        ) : null}
        <p className="mt-3 text-xs text-muted">{t('ceremony.managerNote')}</p>
      </Sheet>
    </div>
  );
}
