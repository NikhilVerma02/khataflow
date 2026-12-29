import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Wallet } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected display error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('KhataFlow render error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-dvh aurora-canvas flex items-center justify-center p-6 text-ink">
        <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-6 space-y-4 text-center shadow-xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
            <Wallet className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold">Something went wrong</h1>
            <p className="text-xs text-ink-muted leading-relaxed">
              Your saved data is safe. Reload to recover, or share the message below if it happens again.
            </p>
          </div>
          {this.state.message && (
            <p className="rounded-xl bg-surface-subtle border border-line px-3 py-2 text-[11px] font-mono text-danger break-words">
              {this.state.message}
            </p>
          )}
          <button
            type="button"
            onClick={this.handleReload}
            className="w-full min-h-[44px] rounded-xl bg-accent text-accent-contrast text-sm font-semibold hover:bg-accent-hover cursor-pointer"
          >
            Reload KhataFlow
          </button>
        </div>
      </div>
    );
  }
}
