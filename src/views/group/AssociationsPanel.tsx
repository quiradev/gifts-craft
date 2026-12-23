import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Association, Team } from '../../lib/associations';
import { drawAssociations } from '../../lib/associations';

type TeamDraft = Omit<Team, 'id'>;
type AssociationDraft = Omit<Association, 'id'>;

const emptyTeam = (): TeamDraft => ({ name: '', memberUids: [], spendMode: 'even' });
const emptyAssociation = (): AssociationDraft => ({ fromUnitId: '', toUnitId: '', mode: 'manual', active: true });

type Labels = {
  title: string;
  subtitle: string;
  team: string;
  association: string;
  even: string;
  wallet: string;
  manual: string;
  draw: string;
  mixed: string;
  delete: string;
  createTeam: string;
  createAssociation: string;
  impact: string;
  name: string;
  members: string;
  spendMode: string;
  from: string;
  to: string;
  mode: string;
  active: string;
  save: string;
  cancel: string;
  edit: string;
  loading: string;
  error: string;
  noMembers: string;
  empty: string;
  drawTitle: string;
  drawHint: string;
  drawTargets: string;
  drawCycles: string;
  drawClosed: string;
  drawOpen: string;
  drawRun: string;
  drawImpact: string;
  drawDone: string;
  drawFailed: string;
  drawIsolated: string;
  drawCulprits: string;
  drawWarning: string;
  drawRedrawConfirm: string;
};

type Props = {
  teams: Team[];
  associations: Association[];
  participants: Array<{ uid: string; name: string }>;
  labels: Labels;
  loading: boolean;
  error: string | null;
  /**
   * Subgroups and associations are group-level decisions: the rules let only the owner and admins
   * write them, so the forms and the edit/delete buttons are hidden for everybody else. Reading
   * stays open to the whole group, which is why the lists are always rendered.
   */
  canAdminister: boolean;
  /**
   * Pairs the group has vetoed (`group.exclusions`). The draw receives only the ones whose two
   * ends are units of this board, because an exclusion names people and a unit may be a subgroup.
   */
  exclusions?: Array<{ uidA: string; uidB: string }>;
  onCreateTeam: (team: TeamDraft) => void | Promise<void>;
  onUpdateTeam: (id: string, team: Partial<TeamDraft>) => void | Promise<void>;
  onDeleteTeam: (id: string) => void;
  onCreateAssociation: (association: AssociationDraft) => void | Promise<void>;
  onUpdateAssociation: (id: string, association: Partial<AssociationDraft>) => void | Promise<void>;
  onDeleteAssociation: (id: string) => void;
  onError: (message: string) => void;
};

/** Presentational panel: all persistence is owned by the caller. */
export function AssociationsPanel({
  teams,
  associations,
  participants,
  labels,
  loading,
  error,
  canAdminister,
  exclusions,
  onCreateTeam,
  onUpdateTeam,
  onDeleteTeam,
  onCreateAssociation,
  onUpdateAssociation,
  onDeleteAssociation,
  onError,
}: Props) {
  const [teamForm, setTeamForm] = useState<TeamDraft>(emptyTeam);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [associationForm, setAssociationForm] = useState<AssociationDraft>(emptyAssociation);
  const [associationId, setAssociationId] = useState<string | null>(null);
  const [drawTargets, setDrawTargets] = useState(1);
  const [drawCycles, setDrawCycles] = useState<'closed' | 'open'>('closed');
  const [drawBusy, setDrawBusy] = useState(false);
  const [drawOutcome, setDrawOutcome] = useState<{ kind: 'done' | 'error'; message: string } | null>(null);

  /**
   * Units are collectives plus the people outside any collective. Including a person and their
   * own collective at once used to make the draw pair a team with one of its own members.
   */
  const groupedUids = new Set(teams.flatMap((team) => team.memberUids));
  const units = [
    ...teams.map((team) => team.id),
    ...participants.filter((participant) => !groupedUids.has(participant.uid)).map((participant) => participant.uid),
  ];

  const participantName = (uid: string) => participants.find((participant) => participant.uid === uid)?.name ?? uid;
  const unitLabel = (uid: string) => teams.find((team) => team.id === uid)?.name ?? participantName(uid);
  const modeLabel = (mode: Association['mode']) => labels[mode];

  async function submitTeam(event: FormEvent) {
    event.preventDefault();
    if (!teamForm.name.trim() || teamForm.memberUids.length === 0) {
      onError(labels.error);
      return;
    }
    try {
      if (teamId) await onUpdateTeam(teamId, teamForm);
      else await onCreateTeam(teamForm);
      setTeamId(null);
      setTeamForm(emptyTeam());
    } catch {
      onError(labels.error);
    }
  }

  async function submitAssociation(event: FormEvent) {
    event.preventDefault();
    if (!associationForm.fromUnitId || !associationForm.toUnitId || associationForm.fromUnitId === associationForm.toUnitId) {
      onError(labels.error);
      return;
    }
    try {
      if (associationId) await onUpdateAssociation(associationId, associationForm);
      else await onCreateAssociation(associationForm);
      setAssociationId(null);
      setAssociationForm(emptyAssociation());
    } catch {
      onError(labels.error);
    }
  }

  /**
   * Runs the engine and writes what it returns. Re-drawing is how a group fixes a mistake, so the
   * previous drawn edges are removed first; manual and mixed edges stay, because they are the
   * owner's decisions rather than the draw's. A refused graph is reported by person, not by
   * "impossible".
   */
  async function runDraw() {
    setDrawBusy(true);
    setDrawOutcome(null);
    try {
      const result = drawAssociations(units, {
        targetsPerGiver: drawTargets,
        // Con dos unidades (dos colectivos que se intercambian) la cadena cerrada no existe:
        // el emparejamiento abierto es justo A↔B.
        cycles: units.length === 2 ? 'open' : drawCycles,
        exclusions: (exclusions ?? []).filter(
          (exclusion) => units.includes(exclusion.uidA) && units.includes(exclusion.uidB),
        ),
        attempts: 40,
        seed: Math.floor(Math.random() * 0x7fffffff),
      });
      if (!result.ok) {
        const blocked = result.isolated.map(unitLabel).join(', ');
        const message = [
          labels.drawFailed.replace('{reason}', result.reason),
          result.isolated.length > 0 ? labels.drawIsolated.replace('{names}', blocked) : '',
          result.blockedExclusions.length > 0
            ? labels.drawCulprits.replace('{count}', String(result.blockedExclusions.length))
            : '',
        ]
          .filter(Boolean)
          .join(' ');
        setDrawOutcome({ kind: 'error', message });
        return;
      }

      const previousDrawn = associations.filter((entry) => entry.mode === 'draw');
      // Re-drawing changes the assignment of everybody who was already told who they buy for.
      if (previousDrawn.length > 0 && !window.confirm(labels.drawRedrawConfirm)) {
        setDrawOutcome(null);
        return;
      }
      for (const previous of previousDrawn) {
        onDeleteAssociation(previous.id);
      }
      let written = 0;
      for (const [from, targets] of Object.entries(result.assignments)) {
        for (const to of targets) {
          await onCreateAssociation({ fromUnitId: from, toUnitId: to, mode: 'draw', active: true });
          written += 1;
        }
      }
      const warnings = result.warnings.map((warning) => labels.drawWarning.replace('{warning}', warning));
      setDrawOutcome({
        kind: 'done',
        message: [labels.drawDone.replace('{count}', String(written)), ...warnings].join(' '),
      });
    } catch {
      onError(labels.error);
    } finally {
      setDrawBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-5">
      <h2 className="font-display text-xl font-bold">{labels.title}</h2>
      <p className="text-sm text-muted">{labels.subtitle}</p>
      {loading ? <p className="text-sm text-muted">{labels.loading}</p> : null}
      {error ? <p role="alert" className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-danger">{error}</p> : null}

      <section className="rounded-2xl border border-border bg-surface p-4">
        <h3 className="font-semibold">{labels.team}</h3>
        <p className="text-sm text-muted">{labels.impact}</p>
        <form className="mt-3 space-y-3" onSubmit={submitTeam} hidden={!canAdminister}>
          <label className="block text-sm">
            {labels.name}
            <input
              value={teamForm.name}
              onChange={(event) => setTeamForm((form) => ({ ...form, name: event.target.value }))}
              className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
              placeholder={labels.team}
            />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm">{labels.members}</legend>
            {participants.length === 0 ? <p className="text-sm text-muted">{labels.noMembers}</p> : null}
            {participants.map((participant) => (
              <label key={participant.uid} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={teamForm.memberUids.includes(participant.uid)}
                  onChange={(event) => setTeamForm((form) => ({
                    ...form,
                    memberUids: event.target.checked
                      ? [...form.memberUids, participant.uid]
                      : form.memberUids.filter((uid) => uid !== participant.uid),
                  }))}
                />
                {participant.name}
              </label>
            ))}
          </fieldset>
          <label className="block text-sm">
            {labels.spendMode}
            <select
              value={teamForm.spendMode}
              onChange={(event) => setTeamForm((form) => ({ ...form, spendMode: event.target.value as 'even' | 'wallet' }))}
              className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
            >
              <option value="even">{labels.even}</option>
              <option value="wallet">{labels.wallet}</option>
            </select>
          </label>
          <div className="flex gap-2">
            <button type="submit" className="touch-target rounded-xl bg-secondary px-4 font-semibold text-neutral">
              {teamId ? labels.save : labels.createTeam}
            </button>
            {teamId ? (
              <button type="button" onClick={() => { setTeamId(null); setTeamForm(emptyTeam()); }} className="touch-target rounded-xl border border-border px-4">
                {labels.cancel}
              </button>
            ) : null}
          </div>
        </form>
        <ul className="mt-4 space-y-2">
          {teams.map((team) => (
            <li key={team.id} className="rounded-xl border border-border p-3">
              <p className="min-w-0 truncate font-semibold">{team.name}</p>
              <p className="min-w-0 truncate text-sm">{team.memberUids.map((uid) => participantName(uid)).join(', ')}</p>
              <p className="text-sm text-muted">{team.spendMode === 'wallet' ? labels.wallet : labels.even}</p>
              <div className="mt-2 flex gap-2" hidden={!canAdminister}>
                <button
                  type="button"
                  onClick={() => {
                    setTeamId(team.id);
                    setTeamForm({ name: team.name, memberUids: team.memberUids, spendMode: team.spendMode });
                  }}
                >
                  {labels.edit}
                </button>
                <button type="button" onClick={() => onDeleteTeam(team.id)}>{labels.delete}</button>
              </div>
            </li>
          ))}
        </ul>
        {teams.length === 0 ? <p className="mt-3 text-sm text-muted">{labels.empty}</p> : null}
      </section>

      <section className="rounded-2xl border border-border bg-surface p-4">
        <h3 className="font-semibold">{labels.association}</h3>
        <form className="mt-3 space-y-3" onSubmit={submitAssociation} hidden={!canAdminister}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              {labels.from}
              <select
                value={associationForm.fromUnitId}
                onChange={(event) => setAssociationForm((form) => ({ ...form, fromUnitId: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
              >
                <option value="">—</option>
                {participants.map((participant) => (
                  <option key={participant.uid} value={participant.uid}>{participant.name}</option>
                ))}
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              {labels.to}
              <select
                value={associationForm.toUnitId}
                onChange={(event) => setAssociationForm((form) => ({ ...form, toUnitId: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
              >
                <option value="">—</option>
                {participants.map((participant) => (
                  <option key={participant.uid} value={participant.uid}>{participant.name}</option>
                ))}
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-sm">
            {labels.mode}
            <select
              value={associationForm.mode}
              onChange={(event) => setAssociationForm((form) => ({ ...form, mode: event.target.value as Association['mode'] }))}
              className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
            >
              <option value="manual">{labels.manual}</option>
              <option value="draw">{labels.draw}</option>
              <option value="mixed">{labels.mixed}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={associationForm.active}
              onChange={(event) => setAssociationForm((form) => ({ ...form, active: event.target.checked }))}
            />
            {labels.active}
          </label>
          <div className="flex gap-2">
            <button type="submit" className="touch-target rounded-xl bg-secondary px-4 font-semibold text-neutral">
              {associationId ? labels.save : labels.createAssociation}
            </button>
            {associationId ? (
              <button type="button" onClick={() => { setAssociationId(null); setAssociationForm(emptyAssociation()); }} className="touch-target rounded-xl border border-border px-4">
                {labels.cancel}
              </button>
            ) : null}
          </div>
        </form>
        <ul className="mt-4 space-y-2">
          {associations.map((association) => (
            <li key={association.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2">
              <span>
                {unitLabel(association.fromUnitId)} → {unitLabel(association.toUnitId)} · {modeLabel(association.mode)}
                {association.active ? '' : ' · inactive'}
              </span>
              <div className="flex gap-2" hidden={!canAdminister}>
                <button
                  type="button"
                  onClick={() => {
                    setAssociationId(association.id);
                    setAssociationForm({
                      fromUnitId: association.fromUnitId,
                      toUnitId: association.toUnitId,
                      mode: association.mode,
                      active: association.active,
                    });
                  }}
                >
                  {labels.edit}
                </button>
                <button type="button" onClick={() => onDeleteAssociation(association.id)}>{labels.delete}</button>
              </div>
            </li>
          ))}
        </ul>
        {associations.length === 0 ? <p className="mt-3 text-sm text-muted">{labels.empty}</p> : null}
      </section>

      {canAdminister ? (
        <section className="rounded-2xl border border-border bg-surface p-4">
          <h3 className="font-semibold">{labels.drawTitle}</h3>
          <p className="text-sm text-muted">{labels.drawHint}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">
              {labels.drawTargets}
              <input
                type="number"
                min={1}
                max={Math.max(units.length - 1, 1)}
                value={drawTargets}
                onChange={(event) => setDrawTargets(Number(event.target.value))}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
              />
            </label>
            <label className="block text-sm">
              {labels.drawCycles}
              <select
                value={drawCycles}
                onChange={(event) => setDrawCycles(event.target.value as 'closed' | 'open')}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2"
              >
                <option value="closed">{labels.drawClosed}</option>
                <option value="open">{labels.drawOpen}</option>
              </select>
            </label>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void runDraw()}
                disabled={drawBusy}
                className="touch-target w-full rounded-xl bg-secondary px-4 font-semibold text-neutral"
              >
                {labels.drawRun}
              </button>
            </div>
          </div>
          {drawOutcome ? (
            <p
              role="status"
              className={`mt-3 rounded-xl px-4 py-3 text-sm ${
                drawOutcome.kind === 'done' ? 'bg-neutral text-secondary' : 'bg-primary-soft text-danger'
              }`}
            >
              {drawOutcome.message}
            </p>
          ) : null}
          <p className="mt-3 text-xs text-muted">{labels.drawImpact.replace('{count}', String(units.length))}</p>
        </section>
      ) : null}
    </main>
  );
}