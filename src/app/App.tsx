import { useEffect } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { navigate, useRoute } from './router';
import { Shell } from '../components/Shell';
import { BrandMark } from '../components/BrandMark';
import { Login } from '../views/Login';
import { Dashboard } from '../views/Dashboard';
import { CreateGroup } from '../views/CreateGroup';
import { GroupView } from '../views/GroupView';
import { JoinInvite } from '../views/JoinInvite';
import { hasLocalLocalePreference, isKnownLocale, useI18n } from '../i18n';
import { readLocalePreference } from '../data/users';
import { readPendingInvite } from '../lib/invite';

export function App() {
  const { user, loading } = useAuth();
  const route = useRoute();
  const { t, setLocale } = useI18n();

  // An invitation opened before sign-in is remembered across the OAuth round-trip; send the
  // user back to it instead of dropping them on the dashboard.
  useEffect(() => {
    if (!user || route.name !== 'home') return;
    const pending = readPendingInvite();
    if (pending) navigate(`/join/${pending}`);
  }, [user, route]);

  // The language stored in the profile is adopted on a device that has never chosen one.
  // A choice made here always wins, so switching on one device cannot fight another.
  useEffect(() => {
    if (!user || hasLocalLocalePreference()) return;
    let cancelled = false;
    void readLocalePreference(user.uid).then((stored) => {
      if (!cancelled && stored && isKnownLocale(stored)) setLocale(stored);
    });
    return () => {
      cancelled = true;
    };
  }, [user, setLocale]);

  if (loading) {
    return (
      <Shell>
        <div
          role="status"
          className="flex min-h-[55vh] flex-col items-center justify-center gap-4"
        >
          {/* The pre-animation state of the mark; the loading animation will swap it for the gift. */}
          <BrandMark variant="gift" size={96} className="size-24 brand-float" />
          <p className="text-muted">{t('state.loading')}</p>
        </div>
      </Shell>
    );
  }

  // The invitation card is the one screen that must render before a session exists.
  if (route.name === 'join') {
    return (
      <Shell>
        <div className="screen-fade">
          <JoinInvite code={route.code} />
        </div>
      </Shell>
    );
  }

  // Nothing about a group is rendered before the session resolves.
  if (!user) {
    return (
      <Shell>
        <div className="screen-fade">
          <Login />
        </div>
      </Shell>
    );
  }

  const routeKey = route.name === 'group' ? `group:${route.groupId}` : route.name;
  return (
    <Shell>
      <div key={routeKey} className="screen-fade">
        {route.name === 'create' ? (
          <CreateGroup />
        ) : route.name === 'group' ? (
          <GroupView
            groupId={route.groupId}
            tab={route.tab}
            memberUid={route.memberUid}
            secretRoom={route.secretRoom}
            teamId={route.teamId}
            teamRoom={route.teamRoom}
          />
        ) : (
          <Dashboard />
        )}
      </div>
    </Shell>
  );
}
