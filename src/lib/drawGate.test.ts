import { describe, expect, it } from 'vitest';
import { canViewMemberList, canViewWishList, drawGatesLists, listableMembers, wishListGate } from './drawGate';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';

const secretSanta = normalizeSettings(DEFAULT_PRESETS.secret_santa);
const allToAll = normalizeSettings(DEFAULT_PRESETS.all_to_all);
const birthdayPot = normalizeSettings(DEFAULT_PRESETS.birthday_pot);
const blindBag = normalizeSettings(DEFAULT_PRESETS.blind_bag);
const oneToOneCustom = normalizeSettings({ ...DEFAULT_PRESETS.custom, topology: 'one_to_one' });
const members = [{ uid: 'ana' }, { uid: 'bruno' }, { uid: 'carla' }];
const assignments = { ana: ['bruno'], bruno: ['carla'], carla: ['ana'] };

describe('wish list gate in draw groups', () => {
  it('only gates groups whose pairing comes from a draw', () => {
    expect(drawGatesLists(secretSanta)).toBe(true);
    expect(drawGatesLists(oneToOneCustom)).toBe(true);
    expect(drawGatesLists(allToAll)).toBe(false);
    expect(drawGatesLists(birthdayPot)).toBe(false);
    expect(drawGatesLists(blindBag)).toBe(false);
    expect(drawGatesLists(null)).toBe(false);
  });

  it('locks the other lists while the draw has not named a recipient', () => {
    const gate = wishListGate({ settings: secretSanta, viewerUid: 'ana', assignments: {} });
    expect(gate).toEqual({ kind: 'locked' });
    expect(canViewMemberList(gate, 'ana', 'ana')).toBe(true);
    expect(canViewMemberList(gate, 'ana', 'bruno')).toBe(false);
    expect(listableMembers(gate, members, 'ana')).toEqual([]);
    expect(canViewWishList(gate, 'ana', 'bruno')).toBe(false);
  });

  it('treats an emptied draw as locked even if a drawnAt timestamp survives', () => {
    // A member leaving clears `assignments` without touching `assignmentsDrawnAt`.
    const gate = wishListGate({ settings: secretSanta, viewerUid: 'ana', assignments: null });
    expect(gate).toEqual({ kind: 'locked' });
  });

  it('after the draw, opens only the assigned recipient and the viewer’s own list', () => {
    const gate = wishListGate({ settings: secretSanta, viewerUid: 'ana', assignments });
    expect(gate).toEqual({ kind: 'assigned', recipientUid: 'bruno', recipientUids: ['bruno'] });
    expect(canViewMemberList(gate, 'ana', 'ana')).toBe(true);
    expect(canViewMemberList(gate, 'ana', 'bruno')).toBe(true);
    expect(canViewMemberList(gate, 'ana', 'carla')).toBe(false);
    expect(listableMembers(gate, members, 'ana')).toEqual([{ uid: 'bruno' }]);
    expect(canViewWishList(gate, 'ana', 'carla')).toBe(false);
  });

  it('leaves non-draw groups open to every member', () => {
    const gate = wishListGate({ settings: allToAll, viewerUid: 'ana', assignments: {} });
    expect(gate).toEqual({ kind: 'open' });
    expect(listableMembers(gate, members, 'ana')).toEqual([{ uid: 'bruno' }, { uid: 'carla' }]);
    expect(canViewWishList(gate, 'ana', 'carla')).toBe(true);
  });
});
