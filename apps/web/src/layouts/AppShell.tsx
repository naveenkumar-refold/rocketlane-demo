import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, Building2, ClipboardCheck, Gift, House, LayoutDashboard, ListChecks, MessageSquareText, Presentation, Search, UserCog, Settings, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { api } from '../api';
import { Avatar } from '../ui/Avatar';
import { Menu } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { RocketlaneMark } from '../ui/BrandIcons';
import { PaneHost } from './PaneHost';
import './shell.css';

interface RailItem { key: string; label: string; to?: string; icon: ReactNode; match: (path: string) => boolean }

const TOP: RailItem[] = [
  { key: 'search', label: 'Search', icon: <Search size={16} />, match: () => false },
  { key: 'notifications', label: 'Notifications', icon: <Bell size={16} />, match: () => false },
  { key: 'home', label: 'Home (H)', to: '/', icon: <House size={16} />, match: (p) => p === '/' || p.startsWith('/settings') || p.startsWith('/__') },
  { key: 'dashboards', label: 'Dashboards', to: '/dashboards', icon: <Presentation size={16} />, match: (p) => p.startsWith('/dashboards') },
  { key: 'customers', label: 'Customers', to: '/customers', icon: <Building2 size={16} />, match: (p) => p.startsWith('/customers') },
  { key: 'projects', label: 'Projects', to: '/projects', icon: <ClipboardCheck size={16} />, match: (p) => p.startsWith('/projects') },
  { key: 'tasks', label: 'Tasks', to: '/tasks', icon: <ListChecks size={16} />, match: (p) => p.startsWith('/tasks') },
  { key: 'people', label: 'People', to: '/people', icon: <UserCog size={16} />, match: (p) => p.startsWith('/people') },
  { key: 'templates', label: 'Templates', to: '/templates', icon: <LayoutDashboard size={16} />, match: (p) => p.startsWith('/templates') },
];

function RailButton({ item, active }: { item: RailItem; active: boolean }) {
  const cls = active ? 'rail-btn is-active' : 'rail-btn';
  return (
    <Tooltip label={item.label} side="right">
      {item.to ? (
        <NavLink to={item.to} end className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{item.icon}</NavLink>
      ) : (
        <button type="button" className={cls} aria-label={item.label}>{item.icon}</button>
      )}
    </Tooltip>
  );
}

/** Left icon rail + #ECECEC stage + white rounded panel. Routes render inside the panel; the task pane overlays it. */
export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ firstName: string; lastName: string }>('/app/me') });
  const name = me.data ? `${me.data.firstName} ${me.data.lastName}` : 'Shrey Jariwala';
  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="rail-logo" aria-hidden><RocketlaneMark size={18} /></div>
        <div className="rail-group">
          {TOP.map((it) => <RailButton key={it.key} item={it} active={it.match(pathname)} />)}
        </div>
        <div className="rail-group rail-bottom">
          <RailButton item={{ key: 'gift', label: "What's new", icon: <Gift size={16} />, match: () => false }} active={false} />
          <RailButton item={{ key: 'chat', label: 'Help and support', icon: <MessageSquareText size={16} />, match: () => false }} active={false} />
          <Menu
            align="left"
            placement="top-right"
            header={name}
            items={[
              { label: 'Settings', icon: <Settings size={16} />, onSelect: () => { navigate('/settings/integrations'); } },
              { label: 'Dev panel', icon: <Wrench size={16} />, onSelect: () => { navigate('/__dev'); } },
            ]}
            trigger={(p) => (
              <Tooltip label={name} side="right">
                <button type="button" className="rail-avatar" aria-label="Account menu" {...p}><Avatar name={name} size={24} color="#f0606d" /></button>
              </Tooltip>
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
