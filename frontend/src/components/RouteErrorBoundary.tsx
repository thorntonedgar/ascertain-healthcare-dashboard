import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from './ui/button';

interface Props {
  /** Changing this (the current path) clears the error, so navigating away recovers. */
  resetKey: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Catches render errors and failed page-chunk downloads (common right after a deploy,
 * when an open tab asks for a chunk hash that no longer exists) so the sidebar and
 * header stay usable instead of the app going blank.
 */
export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Route render failed', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunkFailed = /dynamically imported module|Loading chunk|Importing a module script/i.test(
      error.message,
    );
    return (
      <div
        role="alert"
        className="mx-auto mt-10 max-w-lg rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
      >
        <div className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-5 w-5" />
          {chunkFailed ? 'A newer version of the app is available' : 'This page hit an error'}
        </div>
        <p className="mt-2">
          {chunkFailed
            ? 'Reload to get the latest version. Nothing you saved is lost.'
            : 'Try reloading the page. If it keeps happening, go back and try a different page.'}
        </p>
        <Button className="mt-4" variant="outline" onClick={() => window.location.reload()}>
          <RefreshCw />
          Reload page
        </Button>
      </div>
    );
  }
}
