import { useState } from 'react';
import { useI18n } from '../../i18n';
import { drawAssignments } from '../../lib/draw';
import { canExcludePair, exclusionsFor, forcedMembers, isExcluded } from '../../lib/exclusions';
import { saveAssignments, setExclusions, toggleExclusion } from '../../data/groupAdmin';
import type { Exclusion, Group, Member } from '../../data/groups';
import { Icon } from '../../components/Icon';

/**
 * Draw and veto matrix. Presets create the group; this screen is where the owner keeps
 * shaping it — the exclusions are stored on the group and the draw reads them live.
 *
 * Exclusions are edited per person: tap a member to open their list and tick who they cannot
 * be paired with. Chips that would leave somebody with a single possible partner are disabled —
 * a draw with one possible partner is not a draw, it is picking for them.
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
  const [openUid, setOpenUid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string[]>([]);

  const namesByUid = new Map(members.map((member) => [member.uid, member.displayName]));
  const memberUids = members.map((member) => member.uid);
  const exclusions: Exclusion[] = group.exclusions ?? [];
  const assigned = group.assignments?.[viewerUid] ?? [];
  const forced = forcedMembers(memberUids, exclusions);
  const nameOf = (uid: string) => namesByUid.get(uid) ?? uid;
  const oneOption = (uids: string[]) =>
    uids.map((uid) => t('exclusions.oneOption', { name: nameOf(uid) })).join(' · ');

  const togglePair = async (a: string, b: string) => {
    if (!isAdmin) return;
    const removing = isExcluded(exclusions, a, b);
    if (!removing && !canExcludePair(memberUids, exclusions, a, b).allowed) return;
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
      const result = drawAssignments(memberUids, exclusions, {
        attempts: 60,
        seed: Math.floor(Math.random() * 1_000_000),
      });
      if (!result.ok) {
        setBlocked(result.blocked.length > 0 ? result.blocked : []);
        if (result.reason === 'too_few_options' && result.blocked.length > 0) {
          onError(t('draw.forced', { list: oneOption(result.blocked) }));
        } else {
          onError(
            result.blocked.length > 0
              ? t('draw.impossible', { names: result.blocked.map(nameOf).join(', ') })
              : t('draw.impossible', { names: '—' }),
          );
        }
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
          <p className="mt-1 text-lg">{t('draw.yours', { name: nameOf(assigned[0]) })}</p>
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

        {forced.length > 0 ? (
          <p role="status" className="rounded-xl bg-primary-soft px-3 py-2 text-xs text-warning">
            {t('exclusions.forced', { list: oneOption(forced) })}
          </p>
        ) : null}

        <ul className="space-y-2">
          {members.map((member) => {
            const open = openUid === member.uid;
            const vetoes = exclusionsFor(exclusions, member.uid).length;
            const others = members.filter((other) => other.uid !== member.uid);
            const hasBlockedOption = others.some(
              (other) =>
                !isExcluded(exclusions, member.uid, other.uid) &&
                !canExcludePair(memberUids, exclusions, member.uid, other.uid).allowed,
            );
            return (
              <li key={member.uid} className="rounded-2xl border border-border">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenUid(open ? null : member.uid)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary"
                    >
                      {member.displayName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate text-sm font-medium">{member.displayName}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                    {vetoes > 0 ? <span>{t('exclusions.count', { count: vetoes })}</span> : null}
                    <Icon
                      name="chevron_right"
                      size={18}
                      className={`transition-transform ${open ? 'rotate-90' : ''}`}
                    />
                  </span>
                </button>

                {open ? (
                  <div className="space-y-2 border-t border-border px-3 py-2.5">
                    <p className="text-xs text-muted">
                      {t('exclusions.forMember', { name: member.displayName })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {others.map((other) => {
                        const checked = isExcluded(exclusions, member.uid, other.uid);
                        const gate = checked
                          ? null
                          : canExcludePair(memberUids, exclusions, member.uid, other.uid);
                        const blockedNames =
                          gate && !gate.allowed && gate.reason === 'too_few_options'
                            ? gate.blocked.map(nameOf).join(', ')
                            : null;
                        const unavailable = gate !== null && !gate.allowed;
                        return (
                          <button
                            key={other.uid}
                            type="button"
                            aria-pressed={checked}
                            disabled={!isAdmin || unavailable}
                            title={
                              blockedNames
                                ? t('exclusions.whyBlocked', { names: blockedNames })
                                : undefined
                            }
                            aria-label={
                              blockedNames
                                ? `${other.displayName} — ${t('exclusions.whyBlocked', { names: blockedNames })}`
                                : other.displayName
                            }
                            onClick={() => void togglePair(member.uid, other.uid)}
                            className={`flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm ${
                              checked
                                ? 'bg-secondary text-neutral'
                                : 'border border-border text-secondary'
                            } disabled:opacity-40`}
                          >
                            {checked ? <Icon name="check" size={16} /> : null}
                            {other.displayName}
                          </button>
                        );
                      })}
                    </div>
                    {isAdmin && hasBlockedOption ? (
                      <p className="text-[11px] text-muted">{t('exclusions.blockedNote')}</p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        {exclusions.length === 0 ? (
          <p className="numeric text-xs text-muted">{t('draw.blockedPairs', { count: 0 })}</p>
        ) : (
          <div className="space-y-1.5">
            <p className="numeric text-xs text-muted">
              {t('draw.blockedPairs', { count: exclusions.length })}
            </p>
            <ul className="space-y-1 text-sm">
              {exclusions.map((pair) => (
                <li key={`${pair.uidA}|${pair.uidB}`} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {nameOf(pair.uidA)} ✕ {nameOf(pair.uidB)}
                  </span>
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => void togglePair(pair.uidA, pair.uidB)}
                      className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted"
                    >
                      {t('common.delete')}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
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
              {t('draw.impossible', { names: blocked.map(nameOf).join(', ') })}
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
