import { describe, expect, it } from 'vitest';
import { successorAfterLeaving } from './succession';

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
