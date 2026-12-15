import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { cx } from './cx';
import './sidebar.css';

export interface SimpleItem {
  key: string;
  label: string;
  icon?: ReactNode;
  to?: string;
  onClick?: () => void;
  /** Trailing arrow on the selected row (project settings / templates). */
  arrow?: boolean;
}

export interface SimpleSection {
  key: string;
  heading?: string;
  items?: SimpleItem[];
  /** Collapsible saved-view group: icon heading with filter + chevron controls. */
  collapsible?: { icon: ReactNode; emptyText: string };
  divider?: boolean;
}

export interface SimpleSidebarProps {
  /** Blue link above the title (project name / "Templates"). */
  backLink?: { label: string; to: string };
  title?: string;
  sections: SimpleSection[];
  activeKey?: string;
  /** 'inset' = card in a page (lists with saved views); 'full' = full-height sidebar with border (settings). */
  variant?: 'inset' | 'full';
  className?: string;
  /** Icon-only rail: labels and headings hide, each item keeps its name as title and aria-label. */
  collapsed?: boolean;
  /** Rendered next to the title (e.g. a collapse toggle). */
  headerAction?: ReactNode;
}

function Item({ it, active, arrow, collapsed }: { it: SimpleItem; active: boolean; arrow: boolean; collapsed?: boolean }) {
  const inner = (<>{it.icon && <span className="sb-icon">{it.icon}</span>}<span className="sb-label">{it.label}</span>{active && arrow && <ArrowRight size={16} className="sb-arrow" />}</>);
  const cls = cx('sb-item', active && 'is-selected');
  const tip = collapsed ? { title: it.label, 'aria-label': it.label } : {};
  if (it.to) return <Link to={it.to} className={cls} aria-current={active ? 'page' : undefined} {...tip}>{inner}</Link>;
  return <button type="button" className={cls} onClick={it.onClick} aria-current={active ? 'page' : undefined} {...tip}>{inner}</button>;
}

export function SimpleSidebar({ backLink, title, sections, activeKey, variant = 'inset', className, collapsed, headerAction }: SimpleSidebarProps) {
  const [closed, setClosed] = useState<string[]>([]);
  return (
    <nav aria-label={title ?? 'Sidebar'} className={cx('sb', `sb-${variant}`, collapsed && 'is-collapsed', className)}>
      {(backLink || title || headerAction) && (
        <div className="sb-top">
          {backLink && !collapsed && <Link to={backLink.to} className="sb-back">{backLink.label}</Link>}
          {(title || headerAction) && <div className="sb-title-row">{title && !collapsed && <h2>{title}</h2>}{headerAction}</div>}
        </div>
      )}
      {sections.map((s) => {
        const isCollapsed = closed.includes(s.key);
        return (
          <div key={s.key} className={cx('sb-section', s.divider && 'has-divider')}>
            {s.heading && !s.collapsible && !collapsed && <h3>{s.heading}</h3>}
            {s.collapsible && (
              <div className="sb-group-head">
                <span className="sb-icon">{s.collapsible.icon}</span>
                <span className="sb-group-title">{s.heading}</span>
                <button type="button" className="sb-mini" aria-label={`Manage ${s.heading}`}><SlidersHorizontal size={14} /></button>
                <button type="button" className="sb-mini" aria-label={isCollapsed ? 'Expand' : 'Collapse'} aria-expanded={!isCollapsed} onClick={() => setClosed((c) => (isCollapsed ? c.filter((k) => k !== s.key) : [...c, s.key]))}>
                  {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </button>
              </div>
            )}
            {s.collapsible && !isCollapsed && <p className="sb-empty">{s.collapsible.emptyText}</p>}
            {s.items?.map((it) => <Item key={it.key} it={it} active={it.key === activeKey} arrow={Boolean(it.arrow)} collapsed={collapsed} />)}
          </div>
        );
      })}
    </nav>
  );
}
