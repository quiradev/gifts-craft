import { describe, expect, it } from 'vitest';
import {
  addExtraGift,
  applyVerdict,
  buildCeremonyGifts,
  buildCeremonyPrivateGifts,
  ceremonyModeFor,
  ceremonyProgress,
  guessVerdict,
  normalizeCeremony,
  setGiftGuess,
  setGiftOpened,
  startCeremonyState,
} from './ceremony';
import type { Wish } from './wishes';

function wish(partial: Partial<Wish> & { id: string; recipientUid: string; title: string }): Wish {
  return {
    createdByUid: 'x',
    description: '',
    category: 'Hogar',
    url: null,
    imageUrl: null,
    storeName: null,
    priority: null,
    createdAt: null,
    audience: 'group',
    ...partial,
    state: partial.state ?? null,
  } as unknown as Wish;
}

describe('ceremony mode', () => {
  it('is amigo invisible for secret santa / one-to-one and reyes otherwise', () => {
    expect(ceremonyModeFor({ mode: 'secret_santa', topology: 'one_to_one' })).toBe('amigo_invisible');
    expect(ceremonyModeFor({ mode: 'custom', topology: 'one_to_one' })).toBe('amigo_invisible');
    expect(ceremonyModeFor({ mode: 'all_to_all', topology: 'all_to_all' })).toBe('reyes');
    expect(ceremonyModeFor({ mode: 'custom', topology: 'directed' })).toBe('reyes');
  });

  it('respects the explicit owner/admin ceremony mode override', () => {
    expect(ceremonyModeFor({ mode: 'secret_santa', topology: 'one_to_one', ceremonyMode: 'reyes' })).toBe('reyes');
    expect(ceremonyModeFor({ mode: 'all_to_all', topology: 'all_to_all', ceremonyMode: 'amigo_invisible' })).toBe('amigo_invisible');
    expect(ceremonyModeFor({ mode: 'all_to_all', topology: 'all_to_all', ceremonyMode: null })).toBe('reyes');
  });
});

describe('ceremony gifts', () => {
  const wishes = [
    wish({ id: 'w1', recipientUid: 'ana', title: 'Cafetera', state: { status: 'bought' } as never }),
    wish({ id: 'w2', recipientUid: 'ana', title: 'Manta', state: { status: 'reserved' } as never }),
    wish({ id: 'w3', recipientUid: 'ana', title: 'Libro', state: { status: 'available' } as never }),
    wish({ id: 'w4', recipientUid: 'bruno', title: 'Taza', state: { status: 'bought' } as never }),
    wish({ id: 'i1', recipientUid: 'ana', title: 'Idea', type: 'idea', state: { status: 'bought' } as never }),
  ];

  it('takes the opener’s bought or reserved wishes', () => {
    const gifts = buildCeremonyGifts(wishes, 'ana', 'reyes');
    expect(gifts.map((gift) => gift.id)).toEqual(['w1', 'w2']);
    expect(gifts[0]?.title).toBe('Cafetera');
    expect(gifts.every((gift) => !gift.opened && gift.guessedById === null)).toBe(true);
  });

  it('never carries titles in amigo invisible', () => {
    const gifts = buildCeremonyGifts(wishes, 'ana', 'amigo_invisible');
    expect(gifts.map((gift) => gift.id)).toEqual(['w1', 'w2']);
    expect(gifts.every((gift) => gift.title === undefined)).toBe(true);
  });

  it('toggles opened and records guesses without mutating the input', () => {
    const gifts = buildCeremonyGifts(wishes, 'ana', 'reyes');
    const opened = setGiftOpened(gifts, 'w1', true);
    expect(opened[0]?.opened).toBe(true);
    expect(gifts[0]?.opened).toBe(false);
    const guessed = setGiftGuess(opened, 'w1', 'pepe');
    expect(guessed[0]?.guessedById).toBe('pepe');
    expect(ceremonyProgress(guessed)).toEqual({ opened: 1, total: 2, allOpened: false });
    const all = setGiftOpened(guessed, 'w2', true);
    expect(ceremonyProgress(all).allOpened).toBe(true);
    const extra = addExtraGift(all, '  Sorpresa  ', 'g-extra');
    expect(extra.at(-1)).toMatchObject({ id: 'g-extra', title: 'Sorpresa', opened: false });
  });
});

describe('private gifts and guess verdict', () => {
  const wishes = [
    wish({
      id: 'w1',
      recipientUid: 'ana',
      title: 'Cafetera',
      state: { status: 'bought', buyerUids: ['pepe'] } as never,
    }),
  ];

  it('stores author and title privately only in Reyes', () => {
    expect(buildCeremonyPrivateGifts(wishes, 'ana', 'reyes')).toEqual([
      { giftId: 'w1', fromId: 'pepe', title: 'Cafetera' },
    ]);
    expect(buildCeremonyPrivateGifts(wishes, 'ana', 'amigo_invisible')).toEqual([]);
  });

  it('produces a verdict and clears it if the guess changes', () => {
    const gifts = buildCeremonyGifts(wishes, 'ana', 'reyes');
    const guessed = setGiftGuess(gifts, 'w1', 'pepe');
    expect(guessVerdict('pepe', 'pepe')).toEqual({ correct: true, giverId: 'pepe' });
    expect(guessVerdict('bruno', 'pepe')).toEqual({ correct: false, giverId: 'pepe' });
    expect(guessVerdict(null, 'pepe')).toBeNull();
    const decided = applyVerdict(guessed, 'w1', { correct: true, giverId: 'pepe' });
    expect(decided[0]).toMatchObject({ correct: true, giverId: 'pepe' });
    const changed = setGiftGuess(decided, 'w1', 'bruno');
    expect(changed[0]).toMatchObject({ guessedById: 'bruno', correct: null, giverId: null });
  });
});

describe('ceremony document normalisation', () => {
  it('drops an absent or malformed document', () => {
    expect(normalizeCeremony(null)).toBeNull();
    expect(normalizeCeremony({ mode: 'otro', managerId: 'a', openerId: 'b' })).toBeNull();
    expect(normalizeCeremony({ mode: 'reyes', managerId: 'a' })).toBeNull();
  });

  it('reads a valid state and never leaks a title in amigo invisible', () => {
    const state = startCeremonyState({
      mode: 'amigo_invisible',
      managerId: 'bruno',
      openerId: 'ana',
      gifts: buildCeremonyGifts(
        [wish({ id: 'w1', recipientUid: 'ana', title: 'Cafetera', state: { status: 'bought' } as never })],
        'ana',
        'amigo_invisible',
      ),
    });
    const parsed = normalizeCeremony({ ...state, gifts: [{ ...state.gifts[0], title: 'Cafetera' }] });
    expect(parsed?.openerId).toBe('ana');
    expect(parsed?.gifts[0]?.title).toBeUndefined();
    expect(parsed?.active).toBe(true);
  });

  it('reads the prize mode and podium prizes, defaulting unknown modes to winner', () => {
    const state = startCeremonyState({
      mode: 'reyes',
      managerId: 'bruno',
      openerId: 'ana',
      gifts: [],
    });
    const parsed = normalizeCeremony({
      ...state,
      prizeMode: 'podium',
      prizes: { winner: '1º', loser: 'castigo', second: '2º', third: '3º' },
    });
    expect(parsed?.prizeMode).toBe('podium');
    expect(parsed?.prizes).toEqual({ winner: '1º', loser: 'castigo', second: '2º', third: '3º' });
    expect(normalizeCeremony({ ...state, prizeMode: 'otro' })?.prizeMode).toBe('winner');
    expect(normalizeCeremony({ ...state, prizes: { winner: 'x' } })?.prizes).toEqual({
      winner: 'x',
      loser: '',
      second: '',
      third: '',
    });
  });
});
