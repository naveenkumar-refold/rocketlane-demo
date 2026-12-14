import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronsLeft, ChevronsRight, ClipboardCheck, House, LayoutDashboard, ListChecks, Plug, Settings, Wrench } from 'lucide-react';
import { avatarColor } from '../ui/colors';
import { Avatar } from '../ui/Avatar';
import { Menu } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { RocketlaneMark } from '../ui/BrandIcons';
import { cx } from '../ui/cx';
import { useGet, useLookups, useMe } from '../data/hooks';
import { PaneHost } from './PaneHost';
import './shell.css';

const COLLAPSE_KEY = 'rl.sidebar.collapsed';
const RECENT_KEY = 'rl.recentProjects';
const ADVANCED_JIRA = '/settings/integrations/advanced-jira';

interface ProjectRow { projectId: number; name: string; logo: { text: string; color: string } }

function readJson<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}

/** The 5 most recently opened projects (tracked in localStorage), padded with the list order. */
function useRecentProjects(pathname: string): ProjectRow[] {
  const q = useGet<{ data: ProjectRow[] }>(['projects'], '/app/projects');
  const [recent, setRecent] = useState<number[]>(() => readJson<number[]>(RECENT_KEY, []));
  const current = /^\/projects\/(\d+)/.exec(pathname)?.[1];
  useEffect(() => {
    if (!current) return;
    const id = Number(current);
    setRecent((r) => {
      const next = [id, ...r.filter((x) => x !== id)].slice(0, 10);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }, [current]);
  return useMemo(() => {
    const all = q.data?.data ?? [];
    const byId = new Map(all.map((p) => [p.projectId, p]));
    const picked: ProjectRow[] = [];
    for (const id of recent) { const p = byId.get(id); if (p && picked.length < 5) picked.push(p); }
    for (const p of all) { if (picked.length >= 5) break; if (!picked.includes(p)) picked.push(p); }
    return picked;
  }, [q.data, recent]);
}

interface NavItemProps { to: string; label: string; icon: ReactNode; active: boolean; collapsed: boolean; testId?: string }

function NavItem({ to, label, icon, active, collapsed, testId }: NavItemProps) {
  const link = (
    <NavLink to={to} end className={cx('nav-item', active && 'is-active')} aria-label={collapsed ? label : undefined} aria-current={active ? 'page' : undefined} data-testid={testId}>
      <span className="nav-icon">{icon}</span>
      {!collapsed && <span className="nav-label">{label}</span>}
    </NavLink>
  );
  return collapsed ? <Tooltip label={label} side="right" className="nav-tip">{link}</Tooltip> : link;
}

/** Collapsible sidebar + soft canvas. Routes render in <main>; the task pane overlays everything. */
export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const me = useMe();
  const lookups = useLookups();
  const [collapsed, setCollapsed] = useState(() => readJson<boolean>(COLLAPSE_KEY, false));
  const recent = useRecentProjects(pathname);
  const toggle = () => setCollapsed((c) => { const n = !c; try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const name = me.data ? `${me.data.firstName} ${me.data.lastName}` : 'Account';
  const workspace = lookups.data?.companies.find((c) => c.isAccountCompany)?.name ?? 'Rocketlane';
  const onJira = pathname.startsWith(ADVANCED_JIRA);
  const onSettings = pathname.startsWith('/settings') && !onJira;
  const projectsActive = pathname === '/projects' || pathname === '/projects/new';
  return (
    <div className="shell">
      <nav className={cx('sidebar', collapsed && 'is-collapsed')} aria-label="Main" data-testid="sidebar">
        <div className="sb-head">
          <Link to="/" className="sb-brand" aria-label={workspace}>
            <RocketlaneMark size={24} />
            {!collapsed && <span className="sb-workspace">{workspace}</span>}
          </Link>
          <button type="button" className="sb-toggle" onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}>
            {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          </button>
        </div>
        <div className="nav-group">
          <NavItem to="/" label="Home" icon={<House size={18} />} active={pathname === '/'} collapsed={collapsed} />
          <NavItem to="/projects" label="Projects" icon={<ClipboardCheck size={18} />} active={projectsActive} collapsed={collapsed} />
          {!collapsed && recent.length > 0 && (
            <div className="nav-sub" aria-label="Recent projects">
              {recent.map((p) => {
                const on = pathname.startsWith(`/projects/${p.projectId}`);
                return (
                  <Link key={p.projectId} to={`/projects/${p.projectId}/overview`} className={cx('nav-subitem', on && 'is-active')} aria-current={on ? 'page' : undefined} title={p.name}>
                    <span className="nav-dot" style={{ background: p.logo?.color ?? avatarColor(p.name) }} />
                    <span className="nav-label">{p.name}</span>
                  </Link>
                );
              })}
            </div>
          )}
          <NavItem to="/tasks" label="Tasks" icon={<ListChecks size={18} />} active={pathname.startsWith('/tasks')} collapsed={collapsed} />
          <NavItem to="/templates" label="Templates" icon={<LayoutDashboard size={18} />} active={pathname.startsWith('/templates')} collapsed={collapsed} />
          <NavItem to={ADVANCED_JIRA} label="Integrations" icon={<Plug size={18} />} active={onJira} collapsed={collapsed} />
        </div>
        <div className="nav-group nav-bottom">
          <NavItem to="/settings/integrations" label="Settings" icon={<Settings size={18} />} active={onSettings} collapsed={collapsed} />
          <NavItem to="/__dev" label="Dev panel" icon={<Wrench size={18} />} active={pathname.startsWith('/__dev')} collapsed={collapsed} />
          <Menu
            align="left"
            placement="top"
            header={me.data?.email ?? name}
            items={[
              { label: 'Settings', icon: <Settings size={16} />, onSelect: () => navigate('/settings/integrations') },
              { label: 'Dev panel', icon: <Wrench size={16} />, onSelect: () => navigate('/__dev') },
              { type: 'separator' },
              { label: collapsed ? 'Expand sidebar' : 'Collapse sidebar', icon: collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />, onSelect: toggle },
            ]}
            trigger={(p) => (
              <button type="button" className="nav-user" aria-label="Account menu" {...p}>
                <Avatar name={name} size={26} />
                {!collapsed && <span className="nav-label">{name}</span>}
              </button>
            )}
          />
        </div>
      </nav>
      <main className="panel">
        <Outlet />
      </main>
      <PaneHost />
    </div>
  );
}
