import { useEffect, useRef, useState } from 'react';
import { fetchRoomCount } from '../data/rooms';

/**
 * The count of messages in a secret room, with no read/write of anything else.
 *
 * The badge only answers "did anyone talk here yet": it cannot tell whether a given member has
 * read it, and on purpose. Per-user read state would mean writing on every open (and a rule per
 * reader) or listening to a summary document every time; a count from a metadata-only aggregation
 * query is one read per room per refresh, no writes, and it is exact at that moment.
 */
export function useRoomCount(
  groupId: string,
  recipientUid: string | null,
  enabled: boolean,
): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!recipientUid || !enabled) {
      setCount(null);
      return undefined;
    }
    let cancelled = false;
    fetchRoomCount(groupId, recipientUid)
      .then((value) => {
        if (!cancelled) setCount(value);
      })
      .catch((code: string) => console.warn('[rooms] count failed', code));
    return () => {
      cancelled = true;
    };
  }, [groupId, recipientUid, enabled]);
  return count;
}

/** The same, for a list of recipients: one aggregation query each, no extra reads. */
export function useRoomCounts(
  groupId: string,
  recipientUids: string[],
  enabled: boolean,
): Record<string, number | null> {
  const key = recipientUids.join('\u0000');
  const [refresh, setRefresh] = useState(0);
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const generation = useRef(0);
  // `getCountFromServer` has no realtime listener, so re-count when the board is shown again.
  // Listening to the messages collection would download every message just to count them.
  useEffect(() => {
    const refreshNow = () => {
      if (document.visibilityState === 'visible') setRefresh((value) => value + 1);
    };
    window.addEventListener('focus', refreshNow);
    document.addEventListener('visibilitychange', refreshNow);
    return () => {
      window.removeEventListener('focus', refreshNow);
      document.removeEventListener('visibilitychange', refreshNow);
    };
  }, []);
  useEffect(() => {
    if (!enabled) {
      setCounts({});
      return undefined;
    }
    const mine = ++generation.current;
    setCounts({});
    recipientUids.forEach((uid) => {
      fetchRoomCount(groupId, uid)
        .then((count) => {
          if (mine !== generation.current) return;
          setCounts((previous) => ({ ...previous, [uid]: count }));
        })
        .catch((code: string) => console.warn('[rooms] count failed', code));
    });
    return () => {
      generation.current++;
    };
    // `key` is the array flattened on purpose: the effect re-subscribes when the set changes.
  }, [groupId, enabled, key, refresh]);
  return counts;
}
