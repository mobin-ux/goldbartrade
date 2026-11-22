import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { CheckIcon, CloseIcon } from '../icons.js';
import { cx } from '../utils.js';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastOptions {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** Auto-dismiss delay in ms. Pass 0 to keep until dismissed. Default 4000. */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

export interface ToastApi {
  show: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}

export interface ToastProviderProps {
  children: ReactNode;
  dismissLabel?: string;
}

export function ToastProvider({ children, dismissLabel = 'Dismiss' }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      const id = nextId.current++;
      setToasts((current) => [...current, { ...options, id }]);
      const duration = options.duration ?? 4000;
      if (duration > 0) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), duration),
        );
      }
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach((timer) => clearTimeout(timer));
      active.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="sg-toast-viewport" aria-live="polite" aria-relevant="additions">
        {toasts.map((toast) => {
          const tone = toast.tone ?? 'info';
          return (
            <div
              key={toast.id}
              role={tone === 'danger' ? 'alert' : 'status'}
              className={cx('sg-toast', `sg-toast--${tone}`)}
            >
              <span className="sg-toast__icon">
                {tone === 'success' ? <CheckIcon size={20} strokeWidth={2.25} /> : <ToastDot />}
              </span>
              <div className="sg-toast__body">
                <div className="sg-t-body-strong">{toast.title}</div>
                {toast.description ? (
                  <div className="sg-toast__desc sg-t-caption">{toast.description}</div>
                ) : null}
              </div>
              <AriaButton
                className="sg-toast__close sg-focusable"
                aria-label={dismissLabel}
                onPress={() => dismiss(toast.id)}
              >
                <CloseIcon size={18} />
              </AriaButton>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
ToastProvider.displayName = 'ToastProvider';

function ToastDot() {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
      className="sg-icon"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}
