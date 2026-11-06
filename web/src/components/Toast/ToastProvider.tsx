import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Info, X } from '@phosphor-icons/react';
import { STATUS_ICON, type Icon } from '../../lib/icons';
import type { Tone } from '../../lib/status';
import styles from './Toast.module.css';

interface Toast {
  id: number;
  tone: Tone;
  title: string;
  message?: string;
}

interface ToastApi {
  show: (toast: Omit<Toast, 'id'>, durationMs?: number) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const ICON: Record<Tone, Icon> = {
  good: STATUS_ICON.ok,
  warning: STATUS_ICON.warning,
  serious: STATUS_ICON.warning,
  critical: STATUS_ICON.critical,
  neutral: Info,
  info: Info,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const show = useCallback(
    (toast: Omit<Toast, 'id'>, durationMs = 5000) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-4), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (title, message) => show({ tone: 'good', title, message }),
      error: (title, message) => show({ tone: 'critical', title, message }, 7000),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.region} role="status" aria-live="polite">
        {toasts.map((t) => {
          const Glyph = ICON[t.tone];
          return (
            <div key={t.id} className={`${styles.toast} ${styles[t.tone]}`}>
              <span className={styles.icon} aria-hidden>
                <Glyph weight="bold" />
              </span>
              <div className={styles.body}>
                <strong>{t.title}</strong>
                {t.message && <span>{t.message}</span>}
              </div>
              <button className={styles.close} onClick={() => dismiss(t.id)} aria-label="關閉通知">
                <X aria-hidden weight="bold" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
