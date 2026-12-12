import { useEffect } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { navigate, useRoute } from './router';
import { Shell } from '../components/Shell';
import { Login } from '../views/Login';
import { Dashboard } from '../views/Dashboard';
import { CreateGroup } from '../views/CreateGroup';
import { GroupView } from '../views/GroupView';
import { JoinInvite } from '../views/JoinInvite';
import { useI18n } from '../i18n';
import { readPendingInvite } from '../lib/invite';

export function App() {
  const { user, loading } = useAuth();
  const route = useRoute();
  const { t } = useI18n();

  // An invitation opened before sign-in is remembered across the OAuth round-trip; send the
  // user back to it instead of dropping them on the dashboard.
  useEffect(() => {
    if (!user || route.name !== 'home') return;
    const pending = readPendingInvite();
    if (pending) navigate(`/join/${pending}`);
  }, [user, route]);

  if (loading) {
    return (
      <Shell>
        <p className="text-muted">{t('state.loading')}</p>
      </Shell>
    );
  }

  // The invitation card is the one screen that must render before a session exists.
  if (route.name === 'join') {
    return (
      <Shell>
        <JoinInvite code={route.code} />
      </Shell>
    );
  }

  // Nothing about a group is rendered before the session resolves.
  if (!user) {
    return (
      <Shell>
        <Login />
      </Shell>
    );
  }

  return (
    <Shell>
      {route.name === 'create' ? (
        <CreateGroup />
      ) : route.name === 'group' ? (
        <GroupView groupId={route.groupId} tab={route.tab} />
      ) : (
        <Dashboard />
      )}
    </Shell>
  );
}
