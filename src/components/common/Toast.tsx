import React from 'react';
import { CheckCircle2, AlertCircle, Info, RotateCw, X } from 'lucide-react';
import { useData } from '@/context/DataContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useData();
  if (!toasts.length) return null;

  return (
    <div
      aria-live="polite"
      className="no-print fixed bottom-20 left-4 right-4 z-50 flex flex-col gap-2 sm:left-auto sm:right-4 sm:max-w-sm md:bottom-5"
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
            ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
            : toast.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950 dark:text-red-100'
              : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

        return (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg ${color}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1 space-y-2">
              <p>{toast.text}</p>
              {toast.action ? (
                <button
                  type="button"
                  onClick={() => {
                    dismissToast(toast.id);
                    toast.action?.onClick();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-current/25 bg-white/90 px-3.5 py-2 text-xs font-bold hover:bg-white dark:bg-slate-900/80"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  {toast.action.label}
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="flex h-11 w-11 items-center justify-center rounded-lg opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
