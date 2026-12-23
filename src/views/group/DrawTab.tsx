import { useState } from 'react';
import { useI18n } from '../../i18n';
import { diagnoseTeams, drawAssignments, drawTeamAssignments } from '../../lib/draw';
import { canExcludePair, exclusionsFor, forcedMembers, isExcluded } from '../../lib/exclusions';
import { saveAssignments, setExclusions, toggleExclusion } from '../../data/groupAdmin';
import type { Exclusion, Group, Member } from '../../data/groups';
import type { Team } from '../../lib/associations';
import { Icon } from '../../components/Icon';

/**
 * Draw and veto matrix. Presets create the group; this screen is where the owner keeps
 * shaping it — the exclusions are stored on the group and the draw reads them live.
 *
 * With "Regalos colectivos" on in a one-to-one group the draw works over **colectivos**
 * (`teams`): the admin splits people into collectives (pairs, trios…) and the draw pairs
 * collectives. The assignment itself is written to the secret `assignments/{uid}` documents, so
 * neither the owner nor an admin can see who gives to whom.
 */
export function DrawTab({
  group,
  members,
  viewerUid,
  isAdmin,
  isOwner,
  myRecipients,
  teams,
  onCreateTeam,
  onUpdateTeam,
  onDeleteTeam,
  onError,
  onInfo,
}: {
  group: Group;
  members: Member[];
  viewerUid: string;
  isAdmin: boolean;
  isOwner: boolean;
  /** Lo que el sorteo me asignó: solo lo lee su destinatario. */
  myRecipients: string[];
  teams: Team[];
  onCreateTeam: (team: Omit<Team, 'id'>) => Promise<void>;
  onUpdateTeam: (id: string, team: Partial<Omit<Team, 'id'>>) => Promise<void>;
  onDeleteTeam: (id: string) => void;
  onError: (message: string) => void;
  onInfo: (message: string) => void;
}) {
  const { t } = useI18n();
  const [openUid, setOpenUid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [newTeamName, setNewTeamName] = useState('');

  const namesByUid = new Map(members.map((member) => [member.uid, member.displayName]));
  const memberUids = members.map((member) => member.uid);
  const exclusions: Exclusion[] = group.exclusions ?? [];
  const teamMode =
    group.settings.topology === 'one_to_one' &&
    group.settings.allowCollaborations &&
    group.settings.participantUnit === 'subgroup';
  const teamPresent = teamMode && group.settings.teamGiftMode === 'collective';
  const teamDiagnosis = diagnoseTeams(teams, memberUids);
  const teamOf = (uid: string) => teams.find((team) => team.memberUids.includes(uid)) ?? null;
  const assigned = myRecipients;
  const forced = teamMode ? [] : forcedMembers(memberUids, exclusions);
  const nameOf = (uid: string) => namesByUid.get(uid) ?? uid;
  const teamName = (id: string) => teams.find((team) => team.id === id)?.name || t('draw.teams.unnamed');
  const oneOption = (uids: string[]) =>
    uids.map((uid) => t('exclusions.oneOption', { name: nameOf(uid) })).join(' · ');
  const teamIssues: string[] = [];
  if (teamMode) {
    if (teamDiagnosis.missing.length > 0) {
      teamIssues.push(t('draw.teams.missing', { names: teamDiagnosis.missing.map(nameOf).join(', ') }));
    }
    if (teamDiagnosis.duplicate.length > 0) {
      teamIssues.push(t('draw.teams.duplicate', { names: teamDiagnosis.duplicate.map(nameOf).join(', ') }));
    }
  }

  const ownTeam = teamOf(viewerUid);
  const targetTeam = assigned[0] ? teamOf(assigned[0]) : null;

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

  const createColectivo = async () => {
    const name = newTeamName.trim();
    if (!name || !isAdmin) return;
    try {
      await onCreateTeam({ name: name.slice(0, 40), memberUids: [], spendMode: 'even' });
      setNewTeamName('');
      onInfo(t('draw.teams.created'));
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
      if (teamMode) {
        if (!teamDiagnosis.ok) {
          onError(t('draw.teams.empty'));
          return;
        }
        const teamResult = drawTeamAssignments(teams, memberUids, exclusions, {
          attempts: 60,
          seed: Math.floor(Math.random() * 1_000_000),
          giftMode: group.settings.teamGiftMode === 'collective' ? 'collective' : 'per_member',
        });
        if (!teamResult.ok) {
          setBlocked(teamResult.blocked);
          onError(
            t('draw.impossible', {
              names: teamResult.blocked.length > 0
                ? teamResult.blocked.map(teamName).join(', ')
                : '—',
            }),
          );
          return;
        }
        await saveAssignments(group.id, teamResult.assignments, memberUids, exclusions, viewerUid);
        onInfo(t('draw.done', { count: teams.length, attempts: 1 }));
        return;
      }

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
      <h2 className="font-display text-xl font-bold">
        {teamMode ? t('draw.teams.pageTitle') : t('draw.title')}
      </h2>
      <p className="text-sm text-muted">{teamMode ? t('draw.teams.pageHint') : t('draw.hint')}</p>

      <section className="rounded-2xl border border-border bg-surface p-4">
        <p className="text-sm font-semibold">{t('draw.mine')}</p>
        {teamMode ? (
          <>
            <p className="mt-1 text-lg">
              {t('draw.teams.yours', { name: ownTeam?.name || t('draw.teams.unassigned') })}
            </p>
            <p className="mt-1 text-sm text-muted">
              {targetTeam
                ? t(teamPresent ? 'draw.teams.youGiveToPresent' : 'draw.teams.youGiveTo', {
                    team: ownTeam?.name || t('draw.teams.unnamed'),
                    target: targetTeam.name || t('draw.teams.unnamed'),
                  })
                : t('draw.teams.notDrawn')}
            </p>
            <p className="mt-1 text-xs text-muted">
              {t(teamPresent ? 'draw.teams.presentHint' : 'draw.teams.perMemberHint')}
            </p>
          </>
        ) : assigned.length > 0 && assigned[0] ? (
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

      {teamMode ? (
        <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <div>
            <p className="text-sm font-semibold">{t('draw.teams.title')}</p>
            <p className="text-xs text-muted">{t('draw.teams.hint')}</p>
            <p className="mt-1 text-xs text-muted">{t('draw.teams.minHint')}</p>
          </div>

          {teamIssues.map((issue) => (
            <p key={issue} role="status" className="rounded-xl bg-primary-soft px-3 py-2 text-xs text-warning">
              {issue}
            </p>
          ))}
          {teamDiagnosis.tooFewTeams && teams.length > 0 ? (
            <p role="status" className="rounded-xl bg-primary-soft px-3 py-2 text-xs text-warning">
              {t('draw.teams.empty')}
            </p>
          ) : null}

          <ul className="space-y-2">
            {teams.map((team) => {
              const unassigned = members.filter((member) => !teamOf(member.uid));
              return (
                <li key={team.id} className="rounded-2xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-semibold">
                      {team.name || t('draw.teams.unnamed')}
                      <span className="ml-1.5 text-xs font-normal text-muted">
                        {t('draw.teams.memberCount', { count: team.memberUids.length })}
                      </span>
                    </p>
                    {isAdmin ? (
                      <button
                        type="button"
                        onClick={() => onDeleteTeam(team.id)}
                        className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted"
                      >
                        {t('draw.teams.delete')}
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {team.memberUids.length === 0 ? (
                      <span className="text-xs text-muted">{t('draw.teams.noMembersYet')}</span>
                    ) : null}
                    {team.memberUids.map((uid) => (
                      <button
                        key={uid}
                        type="button"
                        disabled={!isAdmin}
                        aria-label={isAdmin ? t('draw.teams.removeMember', { name: nameOf(uid) }) : nameOf(uid)}
                        onClick={() =>
                          void onUpdateTeam(team.id, {
                            memberUids: team.memberUids.filter((item) => item !== uid),
                          })
                        }
                        className="flex min-h-9 items-center gap-1 rounded-full bg-secondary px-3 text-xs text-neutral disabled:opacity-100"
                      >
                        {nameOf(uid)}
                        {isAdmin ? <Icon name="close" size={14} /> : null}
                      </button>
                    ))}
                  </div>
                  {isAdmin && unassigned.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {unassigned.map((member) => (
                        <button
                          key={member.uid}
                          type="button"
                          onClick={() =>
                            void onUpdateTeam(team.id, {
                              memberUids: [...team.memberUids, member.uid],
                            })
                          }
                          className="flex min-h-9 items-center gap-1 rounded-full border border-border px-3 text-xs text-secondary"
                        >
                          <Icon name="add" size={14} />
                          {member.displayName}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {isAdmin ? (
            <div className="flex gap-2">
              <input
                value={newTeamName}
                onChange={(event) => setNewTeamName(event.target.value)}
                placeholder={t('draw.teams.name')}
                maxLength={40}
                className="touch-target min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-sm focus:border-secondary focus:outline-none"
              />
              <button
                type="button"
                disabled={!newTeamName.trim()}
                onClick={() => void createColectivo()}
                className="touch-target shrink-0 rounded-xl border border-secondary px-3 text-sm font-semibold text-secondary disabled:opacity-40"
              >
                {t('draw.teams.new')}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
        <div>
          <p className="text-sm font-semibold">
            {teamMode ? t('draw.teams.exclusionsTitle') : t('settings.exclusionsTitle')}
          </p>
          <p className="text-xs text-muted">
            {teamMode ? t('draw.teams.exclusionsHint') : t('settings.exclusionsHint')}
          </p>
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
            disabled={busy || (teamMode && !teamDiagnosis.ok)}
            onClick={() => void run()}
            className="touch-target w-full rounded-xl bg-primary px-4 py-3 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
          >
            {busy
              ? t('common.saving')
              : teamMode
                ? t(group.assignmentsDrawnAt ? 'draw.teams.rerun' : 'draw.teams.run')
                : group.assignmentsDrawnAt
                  ? t('draw.rerun')
                  : t('draw.run')}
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
    </div>
  );
}
