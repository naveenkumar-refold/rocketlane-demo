import type { ReactNode } from 'react';
import './content.css';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  text?: ReactNode;
  /** Usually a Button variant="link" or a primary Button. */
  action?: ReactNode;
  align?: 'center' | 'left';
}

export function EmptyState({ icon, title, text, action, align = 'center' }: EmptyStateProps) {
  return (
    <div className={`empty empty-${align}`}>
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}
