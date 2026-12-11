import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './app/App';
import { I18nProvider } from './i18n';
import { AuthProvider } from './auth/AuthProvider';
import { initAppCheck } from './firebase';

async function bootstrap() {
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
