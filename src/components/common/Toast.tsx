import React from 'react';
import { CheckCircle2, AlertCircle, Info, RotateCw, X } from 'lucide-react';
import { useData } from '@/context/DataContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useData();
  if (!toasts.length) return null;

  return (
    <div
      aria-live="polite"
      className="no-print pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+82px)] left-3 right-3 z-[80] flex flex-col gap-2 sm:bottom-5 sm:left-auto sm:right-5 sm:max-w-sm"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.type === 'success'
            ? CheckCircle2
            : toast.type === 'error'
              ? AlertCircle
              : Info;
        const color =
          toast.type === 'success'
            ? 'border-emerald-200 bg-emerald-50/95 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/95 dark:text-emerald-100'
            : toast.type === 'error'
              ? 'border-red-200 bg-red-50/95 text-red-950 dark:border-red-800 dark:bg-red-950/95 dark:text-red-100'
              : 'border-slate-200 bg-white/95 text-slate-900 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100';

        return (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs sm:text-sm shadow-lg backdrop-blur-sm ${color}`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="leading-snug">{toast.text}</p>
            </div>
            {toast.action ? (
              <button
                type="button"
                onClick={() => {
                  dismissToast(toast.id);
                  toast.action?.onClick();
                }}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg border border-current/30 bg-white/90 px-2.5 text-xs font-extrabold hover:bg-white dark:bg-slate-900/80"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                {toast.action.label}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
