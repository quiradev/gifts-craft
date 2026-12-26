import { useEffect, useState } from 'react';
import { normalizeInviteCode } from '../lib/invite';

export type GroupTab = 'wishes' | 'draw' | 'expenses' | 'associations' | 'members' | 'ceremony' | 'reveal' | 'settings';

export type Route =
  | { name: 'home' }
  | { name: 'login' }
  | { name: 'create' }
  | { name: 'join'; code: string }
  | { name: 'group'; groupId: string; tab: GroupTab; memberUid?: string; secretRoom?: boolean; teamId?: string; teamRoom?: boolean };

const TABS: GroupTab[] = ['wishes', 'draw', 'expenses', 'associations', 'members', 'ceremony', 'reveal', 'settings'];

/**
 * Hash routing: GitHub Pages serves static files only, so `#/g/abc/wishes` needs no server
 * rewrite and survives a reload. Query strings stay untouched for invite links.
 */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  const [first, second, third, fourth, fifth] = path.split('/').filter(Boolean);

  if (first === 'login') return { name: 'login' };
  if (first === 'new') return { name: 'create' };
  // `#/join/CODE` is the shareable invite link; it renders before sign-in on purpose.
  if (first === 'join' && second) return { name: 'join', code: normalizeInviteCode(second) };
  if (first === 'g' && second) {
    // `#/g/<id>/m/<uid>` is one member's page: a route of its own so the back button, a reload
    // and a shared link all behave.
    if (third === 'm' && fourth) {
      // `#/g/<id>/m/<uid>/secret` es la sala secreta de esa persona, a pantalla completa.
      return {
        name: 'group',
        groupId: second,
        tab: 'members',
        memberUid: fourth,
        ...(fifth === 'secret' ? { secretRoom: true } : {}),
      };
    }
    if (third === 'team' && fourth) {
      // `#/g/<id>/team/<teamId>/room` es la sala del colectivo (solo sus miembros).
      return {
        name: 'group',
        groupId: second,
        tab: 'wishes',
        teamId: fourth,
        ...(fifth === 'room' ? { teamRoom: true } : {}),
      };
    }
    const tab = TABS.find((candidate) => candidate === third) ?? 'wishes';
    return { name: 'group', groupId: second, tab };
  }
  return { name: 'home' };
}

export function navigate(path: string): void {
  window.location.hash = path.startsWith('#') ? path : `#${path}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));

  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return route;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  return online;
}
