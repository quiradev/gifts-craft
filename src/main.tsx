import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './app/App';
import { I18nProvider } from './i18n';
import { AuthProvider } from './auth/AuthProvider';
import { initAppCheck } from './firebase';
import { legacyInviteCode } from './lib/invite';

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

  const container = document.getElementById('root');
  if (!container) throw new Error('#root is missing from index.html');

  createRoot(container).render(
    <StrictMode>
      <I18nProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </I18nProvider>
    </StrictMode>,
  );
}

void bootstrap();
