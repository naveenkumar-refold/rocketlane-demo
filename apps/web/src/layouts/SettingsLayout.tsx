import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { SimpleSidebar } from '../ui/SimpleSidebar';
import { SETTINGS_SECTIONS } from './settingsNav';
import './shell.css';

export const COLLAPSE_KEY = 'rl.settingsNavCollapsed';

/** Active key = the /settings/<key> path segment(s), e.g. "api" or "fields/task". */
export function settingsActiveKey(pathname: string): string {
  const rest = pathname.replace(/^\/settings\/?/, '');
  if (rest.startsWith('integrations')) return 'integrations';
  if (rest.startsWith('fields/')) return rest.split('/').slice(0, 2).join('/');
  return rest.split('/')[0] ?? '';
}

/** Settings sidebar + content column. Each screen renders its own PageHeader. */
export function SettingsLayout() {
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === 'true'; } catch { return false; } });
  const toggle = () => setCollapsed((c) => { const n = !c; try { localStorage.setItem(COLLAPSE_KEY, String(n)); } catch { /* ignore */ } return n; });
  const label = collapsed ? 'Expand settings menu' : 'Collapse settings menu';
  return (
    <div className="split">
      <div className={collapsed ? 'settings-nav is-collapsed' : 'settings-nav'} data-testid="settings-nav">
        <SimpleSidebar variant="full" title="Settings" sections={SETTINGS_SECTIONS} activeKey={settingsActiveKey(pathname)} collapsed={collapsed}
          headerAction={<button type="button" className="sb-toggle-btn" onClick={toggle} aria-label={label} title={label} aria-expanded={!collapsed} data-testid="settings-nav-toggle">{collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}</button>} />
      </div>
      <div className="split-content">
        <Outlet />
      </div>
    </div>
  );
}
