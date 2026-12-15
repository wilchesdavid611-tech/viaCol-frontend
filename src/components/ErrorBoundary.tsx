import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Error inesperado de renderizado en la vista actual.',
    };
  }

  componentDidCatch(error: Error): void {
    // Keep console diagnostic clean for debugging without crashing root tree
    console.error('[ViaCol ErrorBoundary]', error);
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="viacol-error-boundary"
          className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] p-6"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                Protección de Vista ViaCol
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Ocurrió un fallo temporal mientras se cargaban los datos en tiempo real. Tu sesión sigue protegida.
              </p>
              {this.state.errorMessage && (
                <p className="mt-2 text-xs font-mono-tabular text-slate-500 bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2 break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleRecover}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--role-primary,#1D4ED8)] text-white text-sm font-bold min-h-[44px]"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                Reintentar vista
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-bold min-h-[44px]"
              >
                Recargar app
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
