import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { useI18n } from '../i18n';
import { isStaleChunkError } from '../lib/pwa';

type Props = { children: ReactNode };
type State = { error: unknown };

/**
 * A render that throws must not leave a white page. This catches what React can catch —
 * a component that throws, an import that resolved to a module whose code then failed —
 * and offers a reload. The case React *cannot* catch (a dynamic import that never
 * resolves because the chunk is gone) is handled by `installStaleChunkGuard`, which
 * listens on `window`; this boundary is the second half of the same answer.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Unhandled render error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <ReloadPanel stale={isStaleChunkError(this.state.error)} />;
  }
}

function ReloadPanel({ stale }: { stale: boolean }) {
  const { t } = useI18n();
  return (
    <div className="grid min-h-dvh place-items-center bg-neutral p-6">
      <div className="w-full max-w-sm rounded-3xl border border-border bg-surface p-6 shadow-sm">
        <h1 className="text-lg font-semibold">{t(stale ? 'error.stale.title' : 'error.app.title')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {t(stale ? 'error.stale.body' : 'error.app.body')}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="touch-target mt-5 w-full rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover"
        >
          {t('pwa.update.action')}
        </button>
      </div>
    </div>
  );
}
