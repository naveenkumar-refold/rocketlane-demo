import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from './Button';
import { IconButton } from './IconButton';
import './overlay.css';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  width?: number;
  onSave?: () => void;
  saveLabel?: string;
  saveIcon?: ReactNode;
  saving?: boolean;
  saveDisabled?: boolean;
  cancelLabel?: string;
  /** Replace the default Cancel + Save footer. */
  footer?: ReactNode;
  /** Render inline (no portal / fixed positioning relative to the viewport); used by the gallery demos. */
  inline?: boolean;
}

/** Right-hand drawer sliding over the white panel; footer has Cancel + black Save. */
export function Drawer({ open, onClose, title, subtitle, children, width = 660, onSave, saveLabel = 'Save', saveIcon, saving, saveDisabled, cancelLabel = 'Cancel', footer, inline }: DrawerProps) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  const node = (
    <aside ref={ref} role="dialog" aria-labelledby={id} tabIndex={-1} className="drawer" style={{ width }} data-inline={inline || undefined}>
      <header className="drawer-head">
        <div>
          <h2 id={id}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <IconButton className="drawer-close" icon={<X size={16} />} label="Close" onClick={onClose} noTooltip />
      </header>
      <div className="drawer-body">{children}</div>
      <footer className="drawer-foot">
        {footer ?? (
          <>
            <Button variant="secondary" onClick={onClose}>{cancelLabel}</Button>
            <Button onClick={onSave} loading={saving} disabled={saveDisabled} leading={saveIcon}>{saveLabel}</Button>
          </>
        )}
      </footer>
    </aside>
  );
  return inline ? node : createPortal(node, document.body);
}
