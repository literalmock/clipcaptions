import { createContext, useContext } from 'react';

export const ToastContext = createContext(null);

/** `toast({ tone, title, description, action })` from anywhere under <ToastProvider>. */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast needs a <ToastProvider> above it');
  return ctx;
}
