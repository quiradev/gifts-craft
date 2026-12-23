import { describe, expect, it } from 'vitest';
import { collectiveContext, directedContext, isCollectiveDraw } from './collectiveMode';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import type { Association, Team } from './associations';

const teams: Team[] = [
  { id: 'team-rojo', name: 'Colectivo Rojo', memberUids: ['ana', 'bruno'], spendMode: 'even' },
  { id: 'team-azul', name: 'Colectivo Azul', memberUids: ['pepe', 'dani'], spendMode: 'even' },
];

describe('collective Secret Santa context', () => {
  it('is only active in a one-to-one group with collectives', () => {
    expect(isCollectiveDraw({ topology: 'one_to_one', allowCollaborations: true, participantUnit: 'subgroup' })).toBe(true);
    expect(isCollectiveDraw({ topology: 'one_to_one', allowCollaborations: false, participantUnit: 'subgroup' })).toBe(false);
    expect(isCollectiveDraw({ topology: 'directed', allowCollaborations: true, participantUnit: 'subgroup' })).toBe(false);
  });

  it('returns nothing outside the collective mode', () => {
    const settings = normalizeSettings(DEFAULT_PRESETS.secret_santa);
    expect(
      collectiveContext({ settings, teams, viewerUid: 'bruno', recipientUids: ['pepe'] }),
    ).toBeNull();
  });

  it('resolves the viewer team, the drawn target team and the gift mode', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      allowCollaborations: true,
      maxCollaboratorsPerGift: null,
      participantUnit: 'subgroup',
    });
    const context = collectiveContext({
      settings,
      teams,
      viewerUid: 'bruno',
      recipientUids: ['pepe', 'dani'],
    });
    expect(context).toMatchObject({
      ownTeam: { id: 'team-rojo' },
      targetTeam: { id: 'team-azul' },
      mode: 'per_member',
    });
    const present = collectiveContext({
      settings: { ...settings, teamGiftMode: 'collective' },
      teams,
      viewerUid: 'bruno',
      recipientUids: ['pepe', 'dani'],
    });
    expect(present?.mode).toBe('collective');
  });

  it('has no target team before the draw', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      allowCollaborations: true,
      maxCollaboratorsPerGift: null,
      participantUnit: 'subgroup',
    });
    const context = collectiveContext({ settings, teams, viewerUid: 'bruno', recipientUids: [] });
    expect(context?.ownTeam?.id).toBe('team-rojo');
    expect(context?.targetTeam).toBeNull();
  });
});

describe('directed giving context', () => {
  const directed = normalizeSettings({
    ...DEFAULT_PRESETS.custom,
    topology: 'directed',
    enableAssociations: true,
  });
  const associations: Association[] = [
    { id: 'a1', fromUnitId: 'team-rojo', toUnitId: 'team-azul', mode: 'draw', active: true },
    { id: 'a2', fromUnitId: 'bruno', toUnitId: 'eva', mode: 'manual', active: true },
    { id: 'a3', fromUnitId: 'team-rojo', toUnitId: 'pepe', mode: 'manual', active: false },
  ];

  it('is only active in a directed group with associations', () => {
    expect(
      directedContext({
        settings: directed,
        teams,
        associations,
        viewerUid: 'bruno',
      }),
    ).not.toBeNull();
    expect(
      directedContext({
        settings: normalizeSettings(DEFAULT_PRESETS.secret_santa),
        teams,
        associations,
        viewerUid: 'bruno',
      }),
    ).toBeNull();
  });

  it('separates what the team gives from what the person gives and ignores inactive edges', () => {
    const context = directedContext({
      settings: directed,
      teams,
      associations,
      viewerUid: 'bruno',
    });
    expect(context?.ownTeam?.id).toBe('team-rojo');
    expect(context?.teamGivesTo).toEqual(['team-azul']);
    expect(context?.selfGivesTo).toEqual(['eva']);
  });

  it('allows a person outside any team to give on their own', () => {
    const context = directedContext({
      settings: directed,
      teams,
      associations,
      viewerUid: 'eva',
    });
    expect(context?.ownTeam).toBeNull();
    expect(context?.teamGivesTo).toEqual([]);
    expect(context?.selfGivesTo).toEqual([]);
  });
});
