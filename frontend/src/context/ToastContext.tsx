import { createContext, type ReactNode, useCallback, useContext, useMemo } from 'react';
import { toast } from 'sonner';

import { Toaster } from '../components/ui/sonner';

export type ToastVariant = 'success' | 'error' | 'info';

interface ToastContextValue {
  pushToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

/**
 * Keeps the app's `pushToast(message, variant)` API and renders through shadcn's
 * Sonner toaster, which handles stacking, focus, swipe-to-dismiss and the live region.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const pushToast = useCallback((message: string, variant: ToastVariant = 'info') => {
    if (variant === 'success') toast.success(message);
    else if (variant === 'error') toast.error(message);
    else toast.info(message);
  }, []);
  const value = useMemo(() => ({ pushToast }), [pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toaster position="bottom-right" closeButton duration={4200} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
