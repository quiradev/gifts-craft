import { useAuth } from '../auth/AuthProvider';
import { useRoute } from './router';
import { Shell } from '../components/Shell';
import { Login } from '../views/Login';
import { Dashboard } from '../views/Dashboard';
import { CreateGroup } from '../views/CreateGroup';
import { GroupView } from '../views/GroupView';
import { useI18n } from '../i18n';

export function App() {
  const { user, loading } = useAuth();
  const route = useRoute();
  const { t } = useI18n();

  if (loading) {
    return (
      <Shell>
        <p className="text-muted">{t('state.loading')}</p>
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
