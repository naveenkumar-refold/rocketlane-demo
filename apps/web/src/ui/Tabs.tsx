import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';
import './tabs.css';

export interface TabItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  /** Red count bubble, e.g. Chat 5. */
  badge?: number;
  /** Render as a router link instead of a button. */
  to?: string;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  activeKey: string;
  onChange?: (key: string) => void;
  /** 'page' = 14px with icons (project tabs); 'compact' = pane tabs; 'plain' = settings integration tabs. */
  variant?: 'page' | 'compact' | 'plain';
  trailing?: ReactNode;
  className?: string;
  'aria-label'?: string;
}

export function Tabs({ items, activeKey, onChange, variant = 'compact', trailing, className, ...aria }: TabsProps) {
  return (
    <div className={cx('tabs', `tabs-${variant}`, className)} role="tablist" {...aria}>
      {items.map((t) => {
        const active = t.key === activeKey;
        const inner = (
          <>
            {t.icon && <span className="tab-icon">{t.icon}</span>}
            <span className="tab-label">{t.label}</span>
            {t.badge != null && t.badge > 0 && <span className="tab-badge">{t.badge}</span>}
          </>
        );
        const cls = cx('tab', active && 'is-active', t.disabled && 'is-disabled');
        return t.to && !t.disabled ? (
          <Link key={t.key} to={t.to} role="tab" aria-selected={active} className={cls}>{inner}</Link>
        ) : (
          <button key={t.key} type="button" role="tab" aria-selected={active} disabled={t.disabled} className={cls} onClick={() => onChange?.(t.key)}>{inner}</button>
        );
      })}
      {trailing}
    </div>
  );
}
