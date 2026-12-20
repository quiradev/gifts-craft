import { useState } from 'react';
import { useI18n } from '../i18n';
import { leaveGroup } from '../data/groupAdmin';
import { successorAfterLeaving, wouldLeaveGroupUngoverned } from '../lib/succession';
import type { Group, Member } from '../data/groups';

/**
 * «Salir del grupo», in one place for two screens.
 *
 * Leaving is a right of every member, not an admin tool, and it must not depend on the roster
 * being visible: in a one-to-one draw or a blind bag the members tab stays with the admins
 * (`visibleTabs`), so the settings screen carries the same card. Same component, same
 * confirmation, same successor sentence — two copies of this flow would drift apart exactly on
 * the detail that matters (who inherits the seat, and that a draw stops naming the leaver).
 */
export function LeaveGroupCard({
  group,
  members,
  viewerUid,
  frozen = false,
  onLeft,
  onError,
}: {
  group: Group;
  members: Member[];
  viewerUid: string;
  /** Set when the viewer no longer belongs to the group: the card has nothing to offer. */
  frozen?: boolean;
  onLeft: () => void;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);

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
  const drawInvalidated = Boolean(group.assignmentsDrawnAt || group.assignmentsId);

  const leave = async () => {
    setLeaving(true);
    try {
      await leaveGroup(group.id, viewerUid, successorUid);
      onLeft();
    } catch {
      onError(t('error.generic'));
      setLeaving(false);
      setConfirming(false);
    }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
      <div>
        <p className="text-sm font-semibold">{t('members.leave')}</p>
        <p className="mt-1 text-xs text-muted">
          {alone ? t('members.leaveAlone') : t('members.leaveHint')}
        </p>
      </div>

      {/* La salida del creador es una salida normal: lo único que no se ofrece es abandonar un
          grupo en el que no quedaría nadie (ahí la puerta es borrar el grupo). */}
      {frozen || alone ? null : confirming ? (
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
              onClick={() => setConfirming(false)}
              className="touch-target rounded-xl border border-border px-4 text-sm text-muted"
            >
              {t('members.leaveNo')}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="touch-target rounded-xl border border-danger px-4 text-sm font-semibold text-danger"
        >
          {t('members.leave')}
        </button>
      )}
    </section>
  );
}
