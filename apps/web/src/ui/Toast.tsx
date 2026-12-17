import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import './overlay.css';

type ToastKind = 'success' | 'error' | 'info';
interface ToastItem { id: number; kind: ToastKind; message: ReactNode }
interface ToastApi { show: (message: ReactNode, kind?: ToastKind) => void }

const Ctx = createContext<ToastApi>({ show: () => {} });
export const useToast = () => useContext(Ctx);

/** `notify`, when given, takes plain-text toasts instead (e.g. the host app's own notifications); other toasts render here. */
export function ToastProvider({ children, notify }: { children: ReactNode; notify?: (kind: ToastKind, message: string) => void }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback((message: ReactNode, kind: ToastKind = 'info') => {
    if (notify && typeof message === 'string') { try { notify(kind, message); return; } catch { /* fall back to the in-page toast */ } }
    const id = Date.now() + Math.random();
    setItems((l) => [...l, { id, kind, message }]);
    setTimeout(() => dismiss(id), 4000);
  }, [dismiss, notify]);
  const api = useMemo(() => ({ show }), [show]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {items.map((t) => <ToastView key={t.id} kind={t.kind} onClose={() => dismiss(t.id)}>{t.message}</ToastView>)}
      </div>
    </Ctx.Provider>
  );
}

/** Presentational toast. */
export function ToastView({ kind = 'info', children, onClose }: { kind?: ToastKind; children: ReactNode; onClose?: () => void }) {
  return (
    <div className={`toast toast-${kind}`}>
      {kind === 'success' && <CheckCircle2 size={16} color="#4ade80" />}
      {kind === 'error' && <AlertCircle size={16} color="#f87171" />}
      <span>{children}</span>
      {onClose && <button type="button" aria-label="Dismiss" className="toast-x" onClick={onClose}><X size={14} /></button>}
    </div>
  );
}
