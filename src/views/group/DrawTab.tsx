import { useState } from 'react';
import { useI18n } from '../../i18n';
import { drawAssignments } from '../../lib/draw';
import { saveAssignments, setExclusions, toggleExclusion } from '../../data/groupAdmin';
import type { Exclusion, Group, Member } from '../../data/groups';

/**
 * Draw and veto matrix. Presets create the group; this screen is where the owner keeps
 * shaping it — the exclusions are stored on the group and the draw reads them live.
 */
export function DrawTab({
  group,
  members,
  viewerUid,
  isAdmin,
  isOwner,
  onError,
  onInfo,
}: {
  group: Group;
  members: Member[];
  viewerUid: string;
  isAdmin: boolean;
  isOwner: boolean;
  onError: (message: string) => void;
  onInfo: (message: string) => void;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string[]>([]);

  const namesByUid = new Map(members.map((member) => [member.uid, member.displayName]));
  const exclusions: Exclusion[] = group.exclusions ?? [];
  const assigned = group.assignments?.[viewerUid] ?? [];

  const pairKey = (a: string, b: string) => [a, b].sort().join('|');
  const blockedKeys = new Set(exclusions.map((pair) => pairKey(pair.uidA, pair.uidB)));

  const tap = async (uid: string) => {
    if (!isAdmin) return;
    const next = selected.includes(uid) ? selected.filter((item) => item !== uid) : [...selected, uid];
    setSelected(next);
    if (next.length !== 2) return;
    const [a, b] = next;
    if (!a || !b) return;
    setSelected([]);
    try {
      await setExclusions(group.id, toggleExclusion(exclusions, a, b, viewerUid));
    } catch {
      onError(t('error.generic'));
    }
  };

  const run = async () => {
    // Only the owner runs the draw. Re-running is allowed — it is how a group fixes a
    // mistake — but it reshuffles everybody, so it asks first once a draw exists.
    if (!isOwner) {
      onError(t('draw.ownerOnly'));
      return;
    }
    if (group.assignmentsDrawnAt && !window.confirm(t('draw.rerunConfirm'))) return;

    setBusy(true);
    setBlocked([]);
    try {
      const memberUids = members.map((member) => member.uid);
      const result = drawAssignments(memberUids, exclusions, {
        attempts: 60,
        seed: Math.floor(Math.random() * 1_000_000),
      });
      if (!result.ok) {
        setBlocked(result.blocked.length > 0 ? result.blocked : []);
        onError(
          result.blocked.length > 0
            ? t('draw.impossible', { names: result.blocked.map((uid) => namesByUid.get(uid) ?? uid).join(', ') })
            : t('draw.impossible', { names: '—' }),
        );
        return;
      }
      await saveAssignments(group.id, result.assignments, memberUids, exclusions, viewerUid);
      onInfo(t('draw.done', { count: memberUids.length, attempts: result.attempts }));
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <h2 className="font-display text-xl font-bold">{t('draw.title')}</h2>
      <p className="text-sm text-muted">{t('draw.hint')}</p>

      <section className="rounded-2xl border border-border bg-surface p-4">
        <p className="text-sm font-semibold">{t('draw.mine')}</p>
        {assigned.length > 0 && assigned[0] ? (
          <p className="mt-1 text-lg">{t('draw.yours', { name: namesByUid.get(assigned[0]) ?? assigned[0] })}</p>
        ) : (
          <p className="mt-1 text-sm text-muted">{t('draw.notDrawn')}</p>
        )}
        {group.assignmentsDrawnAt ? (
          <p className="mt-2 text-xs text-muted">
            {t('draw.drawnAt', { when: new Date(group.assignmentsDrawnAt.toMillis()).toLocaleString() })}
          </p>
        ) : null}
        {isAdmin && group.assignmentsDrawnAt ? (
          <p className="mt-1 text-xs text-warning">{t('draw.rerunWarning')}</p>
        ) : null}
        {!isOwner ? <p className="mt-2 text-xs text-muted">{t('draw.ownerOnly')}</p> : null}
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
        <div>
          <p className="text-sm font-semibold">{t('settings.exclusionsTitle')}</p>
          <p className="text-xs text-muted">{t('settings.exclusionsHint')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {members.map((member) => (
            <button
              key={member.uid}
              type="button"
              disabled={!isAdmin}
              onClick={() => void tap(member.uid)}
              className={`touch-target rounded-full px-3 text-sm ${
                selected.includes(member.uid) ? 'bg-secondary text-neutral' : 'border border-border text-secondary'
              } disabled:opacity-60`}
            >
              {member.displayName || member.uid}
            </button>
          ))}
        </div>
        {exclusions.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {exclusions.map((pair) => {
              const key = pairKey(pair.uidA, pair.uidB);
              return (
                <li key={key} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {namesByUid.get(pair.uidA) ?? pair.uidA} ✕ {namesByUid.get(pair.uidB) ?? pair.uidB}
                  </span>
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => void setExclusions(group.id, toggleExclusion(exclusions, pair.uidA, pair.uidB, viewerUid))}
                      className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted"
                    >
                      {t('common.delete')}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="numeric text-xs text-muted">{t('draw.blockedPairs', { count: blockedKeys.size })}</p>
        )}
      </section>

      {isOwner ? (
        <div className="space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run()}
            className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
          >
            {busy ? t('common.saving') : group.assignmentsDrawnAt ? t('draw.rerun') : t('draw.run')}
          </button>
          {group.assignmentsDrawnAt ? (
            <p className="text-xs text-warning">{t('draw.rerunWarning')}</p>
          ) : null}
          {blocked.length > 0 ? (
            <p className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-warning">
              {t('draw.impossible', { names: blocked.map((uid) => namesByUid.get(uid) ?? uid).join(', ') })}
            </p>
          ) : null}
        </div>
      ) : null}

      {isOwner && Object.keys(group.assignments ?? {}).length > 0 ? (
        <section className="rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('draw.fullTable')}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {Object.entries(group.assignments).map(([giver, targets]) => (
              <li key={giver} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{namesByUid.get(giver) ?? giver}</span>
                <span className="min-w-0 truncate text-muted">
                  → {targets.map((uid) => namesByUid.get(uid) ?? uid).join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
