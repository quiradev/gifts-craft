import type { Association, Team } from './associations';
import type { GroupSettings } from './settings';

/**
 * What the wish screen needs to explain the exchange in the two collective modes:
 *
 * - Amigo invisible por colectivos (`one_to_one` + `participantUnit: 'subgroup'`): teams are
 *   the draw units, so every member of a team gives **as a block** to every member of the
 *   team it drew. The wish list shows the target team's lists; without naming the teams the
 *   screen reads as if one person were giving to a handful of unrelated people.
 * - Personalizado dirigido (`directed` + `enableAssociations`): associations name who gives
 *   to whom, and a unit may be a team or a single person, so the screen has to separate what
 *   the viewer's team gives from what the viewer gives on their own.
 */

export type CollectiveGiftMode = 'per_member' | 'collective';

/** Amigo invisible por colectivos: a one-to-one draw whose units are teams, not people. */
export function isCollectiveDraw(
  settings: Pick<GroupSettings, 'topology' | 'allowCollaborations' | 'participantUnit'>,
): boolean {
  return (
    settings.topology === 'one_to_one' &&
    settings.allowCollaborations &&
    settings.participantUnit === 'subgroup'
  );
}

export type CollectiveContext = {
  ownTeam: Team | null;
  targetTeam: Team | null;
  mode: CollectiveGiftMode;
};

export function collectiveContext(input: {
  settings: Pick<
    GroupSettings,
    'topology' | 'allowCollaborations' | 'participantUnit' | 'teamGiftMode'
  >;
  teams: readonly Team[];
  viewerUid: string;
  recipientUids: readonly string[];
}): CollectiveContext | null {
  if (!isCollectiveDraw(input.settings)) return null;
  const ownTeam = input.teams.find((team) => team.memberUids.includes(input.viewerUid)) ?? null;
  const targetUid = input.recipientUids[0];
  const targetTeam = targetUid
    ? input.teams.find((team) => team.memberUids.includes(targetUid)) ?? null
    : null;
  return {
    ownTeam,
    targetTeam,
    mode: input.settings.teamGiftMode === 'collective' ? 'collective' : 'per_member',
  };
}

export type DirectedContext = {
  ownTeam: Team | null;
  /** Units the viewer's team gives to (team ids or member uids), from active associations. */
  teamGivesTo: string[];
  /** Units the viewer gives to on their own, from active associations. */
  selfGivesTo: string[];
};

export function directedContext(input: {
  settings: Pick<GroupSettings, 'topology' | 'enableAssociations'>;
  teams: readonly Team[];
  associations: readonly Association[];
  viewerUid: string;
}): DirectedContext | null {
  if (input.settings.topology !== 'directed' || !input.settings.enableAssociations) return null;
  const ownTeam = input.teams.find((team) => team.memberUids.includes(input.viewerUid)) ?? null;
  const active = input.associations.filter((association) => association.active);
  const targetsFrom = (unitId: string) => [
    ...new Set(
      active
        .filter((association) => association.fromUnitId === unitId)
        .map((association) => association.toUnitId),
    ),
  ];
  return {
    ownTeam,
    teamGivesTo: ownTeam ? targetsFrom(ownTeam.id) : [],
    selfGivesTo: targetsFrom(input.viewerUid),
  };
}
