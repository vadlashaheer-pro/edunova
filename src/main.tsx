import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = error?.message || 'An unexpected interface error occurred.';
    if (friendly.startsWith('{') && friendly.includes('operationType')) {
      try {
        const parsed = JSON.parse(friendly) as { error?: string; operationType?: string; path?: string };
        friendly = `Cloud sync encountered a permission or network issue while accessing ${parsed.path || 'your workspace'}. Please sign in again or reload.`;
      } catch {
        // keep original message
      }
    }
    return {
      hasError: true,
      message: friendly,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('EduNova runtime render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-primary)] text-[var(--text-primary)]"
        >
          <div className="max-w-md w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4 shadow-lg">
            <h1 className="text-lg font-bold">Something went wrong loading EduNova</h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-lg text-sm font-semibold border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--border-strong)] transition cursor-pointer"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[var(--accent-primary)] hover:opacity-90 transition cursor-pointer"
              >
                Reload Application
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
