import type { ReactNode } from 'react';
import './content.css';

export interface PageHeaderProps {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Small blue link above the title, e.g. "Integrations". */
  back?: ReactNode;
  bordered?: boolean;
}

export function PageHeader({ icon, title, subtitle, actions, back, bordered = true }: PageHeaderProps) {
  return (
    <header className={bordered ? 'page-header is-bordered' : 'page-header'}>
      <div className="page-header-main">
        {back && <div className="page-header-back">{back}</div>}
        <div className="page-header-title">
          {icon && <span className="page-header-icon">{icon}</span>}
          <h1>{title}</h1>
        </div>
        {subtitle && <p className="page-header-sub">{subtitle}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  );
}
