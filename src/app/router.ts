import { useEffect, useState } from 'react';

export type GroupTab = 'wishes' | 'draw' | 'members' | 'settings';

export type Route =
  | { name: 'home' }
  | { name: 'login' }
  | { name: 'create' }
  | { name: 'group'; groupId: string; tab: GroupTab };

const TABS: GroupTab[] = ['wishes', 'draw', 'members', 'settings'];

/**
 * Hash routing: GitHub Pages serves static files only, so `#/g/abc/wishes` needs no server
 * rewrite and survives a reload. Query strings stay untouched for invite links.
 */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  const [first, second, third] = path.split('/').filter(Boolean);

  if (first === 'login') return { name: 'login' };
  if (first === 'new') return { name: 'create' };
  if (first === 'g' && second) {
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
