import { describe, expect, it } from 'vitest';
import {
  addRevealSurprise,
  canShowReveal,
  computeRevealScores,
  giftOutcome,
  patchRevealGift,
  pickWinnerLoser,
  rankRevealScores,
  revealTurns,
} from './reveal';
import type { CeremonyState, CeremonyTurn } from './ceremony';

function baseState(partial: Partial<CeremonyState> = {}): CeremonyState {
  return {
    active: false,
    mode: 'reyes',
    openerId: 'ana',
    managerId: 'bruno',
    gifts: [],
    aiFinalGuessId: null,
    aiFinalRevealed: false,
    ...partial,
  };
}

function turn(openerId: string, gifts: CeremonyTurn['gifts']): CeremonyTurn {
  return { openerId, gifts };
}

describe('reveal turns', () => {
  it('uses history once the ceremony is closed and adds the live turn while open', () => {
    const closed = baseState({
      history: [turn('ana', [])],
      openerId: 'bruno',
      gifts: [{ id: 'g1', title: 'Taza', opened: true, guessedById: null }],
    });
    expect(revealTurns(closed).map((entry) => entry.openerId)).toEqual(['ana']);

    const open = baseState({
      active: true,
      history: [turn('ana', [])],
      openerId: 'bruno',
      gifts: [{ id: 'g1', title: 'Taza', opened: true, guessedById: null }],
    });
    expect(revealTurns(open).map((entry) => entry.openerId)).toEqual(['ana', 'bruno']);
  });

  it('falls back to the last turn of an old ceremony without history', () => {
    const legacy = baseState({
      openerId: 'ana',
      gifts: [{ id: 'g1', title: 'Taza', opened: true, guessedById: null }],
    });
    expect(revealTurns(legacy)).toHaveLength(1);
    expect(canShowReveal(legacy)).toBe(true);
    expect(canShowReveal(baseState({ active: true, gifts: [{ id: 'g1', opened: true, guessedById: null }] }))).toBe(false);
    expect(canShowReveal(null)).toBe(false);
  });
});

describe('gift outcome and scoring', () => {
  const turns: CeremonyTurn[] = [
    turn('ana', [
      { id: 'a1', title: 'Cafetera', opened: true, guessedById: 'bruno', correct: true, giverId: 'bruno' },
      { id: 'a2', title: 'Manta', opened: true, guessedById: 'pepe', correct: false, giverId: 'dani' },
    ]),
    turn('pepe', [
      { id: 'p1', title: 'Libro', opened: true, guessedById: 'ana', giverId: 'bruno' },
      { id: 'p2', title: 'Taza', opened: true, guessedById: null },
    ]),
  ];

  it('derives a verdict from the guess when no explicit correct flag exists', () => {
    expect(giftOutcome(turns[1]!.gifts[0]!)).toBe('miss');
    expect(giftOutcome(turns[1]!.gifts[1]!)).toBe('pending');
    expect(giftOutcome({ id: 'x', opened: true, guessedById: 'ana', giverId: 'ana' })).toBe('hit');
    expect(giftOutcome({ id: 'x', opened: true, guessedById: 'ana', giverUids: ['ana', 'bruno'] })).toBe('hit');
  });

  it('scores by accuracy rather than raw count, so one gift with no miss beats two with one', () => {
    const rows = computeRevealScores(turns, {
      mode: 'reyes',
      memberUids: ['ana', 'pepe', 'bruno'],
    });
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
    expect(byKey['uid:ana']).toMatchObject({ attempts: 2, hits: 1, misses: 1 });
    expect(byKey['uid:ana']!.accuracy).toBeCloseTo(0.5);
    expect(byKey['uid:pepe']).toMatchObject({ attempts: 1, hits: 0, misses: 1 });

    const oneHit = computeRevealScores(
      [turn('pepe', [{ id: 'p', title: 'X', opened: true, guessedById: 'ana', correct: true, giverId: 'ana' }])],
      { mode: 'reyes', memberUids: ['ana', 'pepe', 'bruno'] },
    );
    const ranked = rankRevealScores(oneHit, (row) => row.key);
    expect(ranked[0]!.key).toBe('uid:pepe');
    expect(ranked[0]!.accuracy).toBe(1);
  });

  it('aggregates by team when asked', () => {
    const rows = computeRevealScores(turns, {
      mode: 'reyes',
      memberUids: ['ana', 'pepe', 'bruno'],
      byTeams: true,
      teams: [
        { id: 'rojo', name: 'Rojo', memberUids: ['ana', 'bruno'] },
        { id: 'azul', name: 'Azul', memberUids: ['pepe'] },
      ],
    });
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
    expect(byKey['team:rojo']).toMatchObject({ attempts: 2, hits: 1, misses: 1 });
    expect(byKey['team:azul']).toMatchObject({ attempts: 1, hits: 0, misses: 1 });
  });

  it('scores amigo invisible from the final guess verdict', () => {
    const rows = computeRevealScores(
      [
        { openerId: 'ana', gifts: [], aiFinalGuessId: 'bruno', aiFinalCorrect: true },
        { openerId: 'pepe', gifts: [], aiFinalGuessId: 'dani', aiFinalCorrect: false },
        { openerId: 'bruno', gifts: [], aiFinalGuessId: 'ana', aiFinalCorrect: null },
        {
          openerId: 'dani',
          gifts: [
            {
              id: 's1',
              title: 'Chocolates',
              opened: true,
              guessedById: null,
              giverUids: ['ana'],
              surprise: true,
              correct: true,
            },
          ],
        },
      ],
      { mode: 'amigo_invisible', memberUids: ['ana', 'pepe', 'bruno', 'dani'] },
    );
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
    expect(byKey['uid:ana']).toMatchObject({ attempts: 1, hits: 1, misses: 0 });
    expect(byKey['uid:pepe']).toMatchObject({ attempts: 1, hits: 0, misses: 1 });
    expect(byKey['uid:bruno']).toMatchObject({ attempts: 0, hits: 0, misses: 0 });
    expect(byKey['uid:dani']).toMatchObject({ attempts: 1, hits: 1, misses: 0 });
  });

  it('picks winner and loser only among rows with attempts', () => {
    const rows = computeRevealScores(turns, {
      mode: 'reyes',
      memberUids: ['ana', 'pepe', 'bruno'],
    });
    const ranked = rankRevealScores(rows, (row) => row.key);
    const { winner, loser } = pickWinnerLoser(ranked);
    expect(winner?.key).toBe('uid:ana');
    expect(loser?.key).toBe('uid:pepe');
  });
});

describe('reveal editing', () => {
  it('patches a gift and recomputes the verdict when givers change', () => {
    const turns: CeremonyTurn[] = [
      turn('ana', [{ id: 'a1', title: 'Cafetera', opened: true, guessedById: 'bruno' }]),
    ];
    const patched = patchRevealGift(turns, 0, 'a1', { giverUids: ['bruno', 'pepe'] });
    expect(patched[0]!.gifts[0]).toMatchObject({ giverUids: ['bruno', 'pepe'], correct: true });
    const changed = patchRevealGift(patched, 0, 'a1', { giverUids: ['dani'] });
    expect(changed[0]!.gifts[0]!.correct).toBe(false);
  });

  it('adds a surprise gift, creating the recipient turn if needed', () => {
    const turns = addRevealSurprise([], {
      id: 's1',
      recipientUid: 'pepe',
      title: '  Bombones  ',
      giverUids: ['ana', 'bruno'],
      outcome: 'hit',
    });
    expect(turns).toHaveLength(1);
    expect(turns[0]!.gifts[0]).toMatchObject({
      id: 's1',
      title: 'Bombones',
      surprise: true,
      opened: true,
      giverUids: ['ana', 'bruno'],
      giverId: 'ana',
      correct: true,
    });
    const again = addRevealSurprise(turns, {
      id: 's2',
      recipientUid: 'pepe',
      title: 'Vela',
      giverUids: ['ana'],
    });
    expect(again).toHaveLength(1);
    expect(again[0]!.gifts).toHaveLength(2);
  });
});
