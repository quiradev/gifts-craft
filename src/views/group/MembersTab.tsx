import { useState } from 'react';
import { useI18n } from '../../i18n';
import { leaveGroup, removeMember, setMemberRole } from '../../data/groupAdmin';
import { successorAfterLeaving, wouldLeaveGroupUngoverned } from '../../lib/succession';
import type { Group, Member } from '../../data/groups';
import { Menu } from '../../components/Menu';
import type { MenuItem } from '../../components/Menu';

export function MembersTab({
  group,
  members,
  viewerUid,
  isOwner,
  canRemove,
  frozen = false,
  onError,
  onLeft,
  onRemoved,
}: {
  group: Group;
  members: Member[];
  viewerUid: string;
  isOwner: boolean;
  canRemove: boolean;
  /** Set when the viewer no longer belongs to the group: the list stays, the actions go. */
  frozen?: boolean;
  onError: (message: string) => void;
  onLeft: () => void;
  onRemoved: (name: string) => void;
}) {
  const { t } = useI18n();
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [confirmingUid, setConfirmingUid] = useState<string | null>(null);
  const [removingUid, setRemovingUid] = useState<string | null>(null);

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
      await removeMember(group.id, member.uid);
      onRemoved(member.displayName);
    } catch {
      onError(t('error.generic'));
    } finally {
      setRemovingUid(null);
      setConfirmingUid(null);
    }
  };

  const leave = async () => {
    setLeaving(true);
    try {
      await leaveGroup(group.id, viewerUid, successorUid);
      onLeft();
    } catch {
      onError(t('error.generic'));
      setLeaving(false);
      setConfirmingLeave(false);
    }
  };

  /**
   * Si soy el último admin nombrado, el puesto pasa a otro miembro al salir. Se decide aquí (y no
   * en el batch) porque la vista ya tiene la lista ordenada por antigüedad, y se dice en voz alta
   * en la confirmación: quien se va debe saber a quién deja el mando.
   */
  const successorUid = successorAfterLeaving(members, group, viewerUid);
  const successorName = successorUid
    ? (members.find((member) => member.uid === successorUid)?.displayName ?? '')
    : '';
  /** El único caso en el que salir no se puede ofrecer: el grupo se quedaría sin nadie y sin admin. */
  const alone = wouldLeaveGroupUngoverned(group, viewerUid, members.length);
  /** El sorteo nombraba a quien se va: sale invalidado y habrá que repetirlo. */
  const drawInvalidated = Object.keys(group.assignments ?? {}).length > 0;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <h2 className="font-display text-xl font-bold">{t('members.title')}</h2>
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

      <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
        <div>
          <p className="text-sm font-semibold">{t('members.leave')}</p>
          <p className="mt-1 text-xs text-muted">
            {alone ? t('members.leaveAlone') : t('members.leaveHint')}
          </p>
        </div>

        {/* La salida del creador es una salida normal: lo único que no se ofrece es abandonar un
            grupo en el que no quedaría nadie (ahí la puerta es borrar el grupo). */}
        {frozen || alone ? null : confirmingLeave ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">{t('members.leaveConfirm', { name: group.name })}</p>
            {successorName ? (
              <p className="text-xs text-muted">{t('members.leaveSuccessor', { name: successorName })}</p>
            ) : null}
            {drawInvalidated ? (
              <p className="text-xs text-muted">{t('members.leaveDrawReset')}</p>
            ) : null}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={leaving}
                onClick={() => void leave()}
                className="touch-target flex-1 rounded-xl bg-danger px-4 text-sm font-semibold text-surface disabled:opacity-50"
              >
                {leaving ? t('members.leaving') : t('members.leaveYes')}
              </button>
              <button
                type="button"
                disabled={leaving}
                onClick={() => setConfirmingLeave(false)}
                className="touch-target rounded-xl border border-border px-4 text-sm text-muted"
              >
                {t('members.leaveNo')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingLeave(true)}
            className="touch-target rounded-xl border border-danger px-4 text-sm font-semibold text-danger"
          >
            {t('members.leave')}
          </button>
        )}
      </section>
    </div>
  );
}
