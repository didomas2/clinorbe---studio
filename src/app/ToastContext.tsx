import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { generateUuid } from '@/src/lib/uuid';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastContextValue {
  showToast: {
    (toast: Omit<ToastItem, 'id'>): void;
    (variant: ToastVariant, title: string, description?: string): void;
  };
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (
      toastOrVariant: Omit<ToastItem, 'id'> | ToastVariant,
      title?: string,
      description?: string
    ) => {
      const id = generateUuid();
      const normalized: Omit<ToastItem, 'id'> =
        typeof toastOrVariant === 'string'
          ? { variant: toastOrVariant, title: title ?? '', description }
          : toastOrVariant;
      setToasts((prev) => [...prev, { ...normalized, id }]);
      setTimeout(() => {
        dismiss(id);
      }, 4500);
    },
    [dismiss]
  ) as ToastContextValue['showToast'];

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((toast) => {
          const icon =
            toast.variant === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : toast.variant === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
            );

          const borderClass =
            toast.variant === 'success'
              ? 'border-emerald-200 bg-white'
              : toast.variant === 'error'
                ? 'border-red-200 bg-white'
                : 'border-slate-200 bg-white';

          return (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg border shadow-md text-[#172B3A] ${borderClass}`}
            >
              {icon}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium leading-5">{toast.title}</p>
                {toast.description && (
                  <p className="text-xs text-[#64748B] mt-0.5 leading-4">{toast.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Fechar notificação"
                className="p-1 text-[#64748B] hover:text-[#172B3A] rounded focus-visible:outline-2 focus-visible:outline-[#24677D]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast deve ser usado dentro de ToastProvider.');
  }
  return ctx;
}
