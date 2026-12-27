import { CheckCircle2, RotateCcw, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'default' | 'success' | 'danger';
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs?: number;
}

interface ToastContextValue {
  showToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const timerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (item: Omit<ToastItem, 'id'>) => {
      dismiss();
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      setToast({ ...item, id });
      timerRef.current = window.setTimeout(() => {
        setToast(null);
        timerRef.current = null;
      }, item.durationMs ?? 5000);
    },
    [dismiss],
  );

  useEffect(() => dismiss, [dismiss]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 bottom-24 lg:bottom-6 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md animate-enter"
        >
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-ink text-canvas px-4 py-3 float-surface">
            <div className="flex items-center gap-2.5 min-w-0">
              {toast.tone === 'success' && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              )}
              <span className="text-sm font-medium truncate">{toast.message}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    const action = toast.onAction;
                    dismiss();
                    void action?.();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-accent-contrast hover:opacity-90 min-h-[34px] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={dismiss}
                className="inline-flex items-center justify-center rounded-lg p-1.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
