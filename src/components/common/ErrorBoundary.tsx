import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { getLastAppliedBrandName } from '@/context/BrandingContext';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected screen error',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F7F9F8] p-4 text-[#15231D] dark:bg-slate-950 dark:text-slate-100">
          <div className="pb-card max-w-md w-full p-6 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-[#B45309] dark:bg-amber-950 dark:text-amber-300">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-bold">Something went wrong</h1>
            <p className="text-sm text-[#52645B] dark:text-slate-400">
              Your saved data is safe. Reload this screen to continue.
            </p>
            <p className="rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-400">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="pb-btn-primary w-full"
            >
              <RotateCw className="h-4 w-4" />
              Reload {getLastAppliedBrandName()}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
