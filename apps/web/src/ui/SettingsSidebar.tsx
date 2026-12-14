import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { cx } from './cx';
import './sidebar.css';

export interface SettingsItem {
  key: string;
  label: string;
  /** Square icon colour (CSS colour or gradient). */
  color: string;
  icon: ReactNode;
  to?: string;
  /** Collapsible group: children render indented when expanded. */
  children?: Array<{ key: string; label: string; to: string }>;
}

export interface SettingsSection { key: string; heading?: string; items: SettingsItem[] }

export interface SettingsSidebarProps {
  title?: string;
  sections: SettingsSection[];
  /** Key of the selected item (pale blue fill + trailing arrow). */
  activeKey?: string;
  footer?: { label: string; to: string; icon?: ReactNode };
  /** Initially expanded group keys. */
  defaultOpen?: string[];
  searchPlaceholder?: string;
  /** Scroll the list to the end on mount (screenshots where the active item is near the bottom). */
  initialScroll?: 'start' | 'end';
  className?: string;
}

export function SettingsSidebar({ title = 'Settings', sections, activeKey, footer = { label: 'Archived projects', to: '/projects?archived=1', icon: <Archive size={16} /> }, defaultOpen = [], searchPlaceholder = 'Search', initialScroll, className }: SettingsSidebarProps) {
  const [q, setQ] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (initialScroll === 'end') el.scrollTop = el.scrollHeight;
    else if (initialScroll === 'start') el.scrollTop = 0;
    else el.querySelector('.is-selected')?.scrollIntoView?.({ block: 'nearest' });
  }, [initialScroll, activeKey]);
  const [open, setOpen] = useState<string[]>(defaultOpen);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return sections;
    return sections
      .map((s) => ({ ...s, items: s.items.filter((i) => i.label.toLowerCase().includes(needle)) }))
      .filter((s) => s.items.length > 0);
  }, [q, sections]);

  return (
    <nav aria-label={title} className={cx('ss', className)}>
      <div className="ss-top">
        <h2>{title}</h2>
        <div className="ss-search">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} aria-label="Search settings" />
        </div>
      </div>
      <div className="ss-scroll" ref={scrollRef}>
        {filtered.map((s, si) => (
          <div key={s.key} className={cx('ss-section', si > 0 && 'has-divider')}>
            {s.heading && <h3>{s.heading}</h3>}
            <ul>
              {s.items.map((it) => {
                const expanded = open.includes(it.key);
                const selected = it.key === activeKey;
                const row = (
                  <>
                    <span className="ss-icon" style={{ background: it.color }} aria-hidden>{it.icon}</span>
                    <span className="ss-label">{it.label}</span>
                    {selected && <ArrowRight size={16} className="ss-arrow" aria-hidden />}
                    {it.children && (expanded ? <ChevronUp size={16} className="ss-chev" /> : <ChevronDown size={16} className="ss-chev" />)}
                  </>
                );
                return (
                  <li key={it.key}>
                    {it.children ? (
                      <button type="button" className={cx('ss-item', selected && 'is-selected')} aria-expanded={expanded} onClick={() => setOpen((o) => (expanded ? o.filter((k) => k !== it.key) : [...o, it.key]))}>{row}</button>
                    ) : it.to ? (
                      <Link to={it.to} className={cx('ss-item', selected && 'is-selected')} aria-current={selected ? 'page' : undefined}>{row}</Link>
                    ) : (
                      <span className={cx('ss-item', selected && 'is-selected')}>{row}</span>
                    )}
                    {it.children && expanded && (
                      <ul className="ss-sub">
                        {it.children.map((c) => <li key={c.key}><Link to={c.to} className={cx('ss-item', c.key === activeKey && 'is-selected')}><span className="ss-label">{c.label}</span></Link></li>)}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {filtered.length === 0 && <p className="ss-none">No matching settings</p>}
      </div>
      {footer && (
        <Link to={footer.to} className="ss-footer">{footer.icon}<span>{footer.label}</span></Link>
      )}
    </nav>
  );
}
