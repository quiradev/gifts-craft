import { describe, expect, it } from 'vitest';
import { oldestOtherMember, successorAfterLeaving, wouldLeaveGroupUngoverned } from './succession';

const at = (millis: number) => ({ toMillis: () => millis });
const group = { ownerUid: 'owner', adminUids: ['admin'] };

describe('admin succession when somebody leaves', () => {
  it('leaves the seat alone when another admin remains', () => {
    const members = [{ uid: 'owner' }, { uid: 'admin', joinedAt: at(1) }, { uid: 'second', joinedAt: at(2) }];
    expect(successorAfterLeaving(members, { ownerUid: 'owner', adminUids: ['admin', 'second'] }, 'admin')).toBeNull();
  });

  it('hands the seat to the oldest member who is not the owner', () => {
    const members = [
      { uid: 'owner', joinedAt: at(0) },
      { uid: 'admin', joinedAt: at(1) },
      { uid: 'newcomer', joinedAt: at(9) },
      { uid: 'veteran', joinedAt: at(2) },
    ];
    expect(successorAfterLeaving(members, group, 'admin')).toBe('veteran');
  });

  it('does not hand it to the owner: the owner already runs the place', () => {
    const members = [{ uid: 'owner', joinedAt: at(0) }, { uid: 'admin', joinedAt: at(1) }];
    expect(successorAfterLeaving(members, group, 'admin')).toBeNull();
  });

  it('names nobody when a plain member leaves', () => {
    const members = [{ uid: 'owner' }, { uid: 'admin', joinedAt: at(1) }, { uid: 'plain', joinedAt: at(2) }];
    expect(successorAfterLeaving(members, group, 'plain')).toBeNull();
  });

  it('copes with a group whose adminUids is missing', () => {
    expect(successorAfterLeaving([{ uid: 'owner' }, { uid: 'plain' }], { ownerUid: 'owner' }, 'plain')).toBeNull();
  });
});

describe('the creator leaving', () => {
  it('hands the seat to the oldest member when no admin is left behind', () => {
    const members = [
      { uid: 'owner', joinedAt: at(0) },
      { uid: 'veteran', joinedAt: at(2) },
      { uid: 'newcomer', joinedAt: at(9) },
    ];
    expect(successorAfterLeaving(members, { ownerUid: 'owner', adminUids: [] }, 'owner')).toBe('veteran');
  });

  it('names nobody when an admin stays: the seat already has an owner', () => {
    const members = [{ uid: 'owner', joinedAt: at(0) }, { uid: 'admin', joinedAt: at(1) }];
    expect(successorAfterLeaving(members, group, 'owner')).toBeNull();
  });

  it('names nobody when the creator is alone: he cannot leave at all', () => {
    expect(successorAfterLeaving([{ uid: 'owner' }], { ownerUid: 'owner', adminUids: [] }, 'owner')).toBeNull();
    expect(wouldLeaveGroupUngoverned({ ownerUid: 'owner', adminUids: [] }, 'owner', 1)).toBe(true);
  });

  it('a creator leaving with somebody else inside can go', () => {
    expect(wouldLeaveGroupUngoverned({ ownerUid: 'owner', adminUids: [] }, 'owner', 3)).toBe(false);
  });

  it('a creator leaving with another admin inside can go even alone', () => {
    expect(wouldLeaveGroupUngoverned({ ownerUid: 'owner', adminUids: ['other'] }, 'owner', 1)).toBe(false);
  });

  it('a plain member leaving never leaves the group ungoverned', () => {
    expect(wouldLeaveGroupUngoverned({ ownerUid: 'owner', adminUids: ['other'] }, 'plain', 4)).toBe(false);
  });
});

describe('oldestOtherMember', () => {
  it('skips both the leaver and the creator', () => {
    const members = [
      { uid: 'owner', joinedAt: at(0) },
      { uid: 'leaver', joinedAt: at(1) },
      { uid: 'next', joinedAt: at(2) },
    ];
    expect(oldestOtherMember(members, 'leaver', 'owner')).toBe('next');
  });

  it('returns null when nobody is left', () => {
    expect(oldestOtherMember([{ uid: 'owner' }], 'owner', 'owner')).toBeNull();
  });
});
