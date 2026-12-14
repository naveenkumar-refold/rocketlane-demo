import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ListChecks, X } from 'lucide-react';
import { Conversation, type ConversationProps } from './Conversation';
import { IconButton } from './IconButton';
import './pane.css';

export interface SlideOverPaneProps {
  open?: boolean;
  onClose: () => void;
  /** Breadcrumb node (e.g. <Breadcrumb/>) in the header row. */
  breadcrumb?: ReactNode;
  /** Header icon buttons (sun, history, link, more, columns). */
  headerActions?: ReactNode;
  title: ReactNode;
  /** Fields row and banner below the title (Assign to / Due date / Task status). */
  summary?: ReactNode;
  /** Fixed tabs row (Task Info / Additional Info). */
  tabs?: ReactNode;
  /** Scrollable body. */
  children?: ReactNode;
  /** Icons in the small vertical column on the left; defaults to the task icon. */
  sideIcons?: ReactNode;
  conversation?: ConversationProps;
  /** Replace the whole right column. */
  rightColumn?: ReactNode;
  /** Render in place (gallery demos) instead of a portal over the viewport. */
  inline?: boolean;
}

/** The task / phase pane frame: dimmed page behind, close + icon column, main column, Conversations column. */
export function SlideOverPane({ open = true, onClose, breadcrumb, headerActions, title, summary, tabs, children, sideIcons, conversation, rightColumn, inline }: SlideOverPaneProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // let open menus / selects handle their own Escape first
      if (document.querySelector('[role="menu"], [role="listbox"]')) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const node = (
    <div className="pane-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className="pane">
        <div className="pane-side">
          <IconButton icon={<X size={18} />} label="Close" onClick={onClose} noTooltip />
          <div className="pane-side-icons">{sideIcons ?? <span className="pane-side-icon" aria-hidden><ListChecks size={16} color="#444" /></span>}</div>
        </div>
        <section className="pane-main">
          <div className="pane-main-head">
            <div className="pane-crumb">{breadcrumb}</div>
            <div className="pane-actions">{headerActions}</div>
          </div>
          <div className="pane-title-wrap"><h2 id={id} className="pane-title">{title}</h2></div>
          {summary && <div className="pane-summary">{summary}</div>}
          {tabs}
          <div className="pane-body">{children}</div>
        </section>
        {rightColumn ?? <Conversation {...conversation} />}
      </div>
    </div>
  );
  return inline ? node : createPortal(node, document.body);
}
