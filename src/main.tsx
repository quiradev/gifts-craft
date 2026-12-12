import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './app/App';
import { I18nProvider } from './i18n';
import { AuthProvider } from './auth/AuthProvider';
import { initAppCheck } from './firebase';
import { legacyInviteCode } from './lib/invite';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { UpdatePrompt } from './components/UpdatePrompt';
import { installStaleChunkGuard } from './lib/pwa';

async function bootstrap() {
  // Old shares carried `?invite=CODE`; canonicalise it before the first render so the
  // router only ever sees the hash form.
  const legacyInvite = legacyInviteCode(window.location.hash ? '' : window.location.search);
  if (legacyInvite) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
    window.location.hash = `#/join/${legacyInvite}`;
  }

  // App Check must be attached before the first Firestore/Auth call.
  await initAppCheck().catch(() => undefined);

  // Before the first render: a tab opened before a deploy asks for a chunk of the
  // previous build, and that failure happens outside React. See src/lib/pwa.ts.
  installStaleChunkGuard();

  const container = document.getElementById('root');
  if (!container) throw new Error('#root is missing from index.html');

  createRoot(container).render(
    <StrictMode>
      <I18nProvider>
        <AuthProvider>
          <AppErrorBoundary>
            <App />
          </AppErrorBoundary>
        </AuthProvider>
        <UpdatePrompt />
      </I18nProvider>
    </StrictMode>,
  );
}

void bootstrap();
