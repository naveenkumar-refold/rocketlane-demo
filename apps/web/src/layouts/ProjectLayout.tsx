import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ChartNoAxesColumn, Eye, FileText, FolderOpen, Home, LayoutGrid, Megaphone, MessageSquare, MoreVertical, Plane, Settings, SlidersHorizontal, Table2, Users, Layers } from 'lucide-react';
import { api } from '../api';
import { post, useRun } from '../data/hooks';
import type { ProjectDetail } from '../data/types';
import { AvatarGroup } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Menu } from '../ui/Menu';
import { Tabs, type TabItem } from '../ui/Tabs';
import './shell.css';

export const PROJECT_TABS: Array<{ key: string; label: string; icon: JSX.Element }> = [
  { key: 'overview', label: 'Overview', icon: <Home size={15} /> },
  { key: 'financials', label: 'Financials', icon: <ChartNoAxesColumn size={15} /> },
  { key: 'plan', label: 'Project plan', icon: <Plane size={15} /> },
  { key: 'spaces', label: 'Spaces', icon: <FolderOpen size={15} /> },
  { key: 'chat', label: 'Chat', icon: <MessageSquare size={15} /> },
  { key: 'list', label: 'List', icon: <Table2 size={15} /> },
  { key: 'board', label: 'Board', icon: <LayoutGrid size={15} /> },
  { key: 'updates', label: 'Project updates', icon: <Megaphone size={15} /> },
  { key: 'forms', label: 'Form responses', icon: <FileText size={15} /> },
  { key: 'files', label: 'All files', icon: <Layers size={15} /> },
  { key: 'sheets', label: 'Sheets', icon: <Table2 size={15} /> },
];

export interface ProjectHeaderProps {
  projectId: string;
  name: string;
  customer: string;
  logoText?: string;
  logoColor?: string;
  activeTab: string;
  chatCount?: number;
  /** Team avatars shown top right. */
  people?: Array<{ name: string }>;
  onArchive?: () => void;
  /** Router base for tab links; pass null for a static (non-routing) header. */
  basePath?: string | null;
}

/** Presentational project header (logo tile, customer link, name, tabs, right-side controls). Also used by gallery demos. */
export function ProjectHeader({ projectId, name, customer, logoText, logoColor = '#0f62fe', activeTab, chatCount = 0, basePath, people, onArchive }: ProjectHeaderProps) {
  const base = basePath === undefined ? `/projects/${projectId}` : basePath;
  const items: TabItem[] = PROJECT_TABS.map((t) => ({ key: t.key, label: t.label, icon: t.icon, to: base ? `${base}/${t.key}` : undefined, badge: t.key === 'chat' ? chatCount : undefined }));
  return (
    <header className="proj-head">
      <div className="proj-top">
        <div className="proj-id">
          <div className="proj-logo" style={{ background: logoColor }} aria-hidden>{logoText ?? customer.slice(0, 1).toUpperCase()}</div>
          <div className="proj-names">
            <Link to="/customers" className="proj-customer">{customer}</Link>
            <h1 className="proj-name">{name}</h1>
          </div>
        </div>
        <div className="proj-right">
          <AvatarGroup people={people ?? [{ name: 'Karthik Ramaiah' }, { name: 'Rachel' }, { name: 'Paul' }]} size={20} />
          <IconButton icon={<Eye size={16} />} label="Visibility" />
          {base ? (
            <Link to={`${base}/settings/general`} aria-label="Project settings" className="icon-btn"><Settings size={16} /></Link>
          ) : <IconButton icon={<Settings size={16} />} label="Project settings" />}
          <Button leading={undefined} trailing={<Users size={16} />}>Invite</Button>
        </div>
      </div>
      <div className="proj-tabs-row">
        <Tabs variant="page" items={items} activeKey={activeTab} aria-label="Project sections"
          trailing={
            <Menu header="More" items={[{ label: 'Export project' }, { label: 'Archive project', onSelect: onArchive }]} trigger={(p) => <IconButton icon={<MoreVertical size={15} />} label="More" {...p} />} />
          } />
        <IconButton icon={<SlidersHorizontal size={16} />} label="Customize tabs" />
      </div>
    </header>
  );
}

/** Project header + tabs, with the active tab section rendered below via <Outlet/>. */
export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const run = useRun();
  const q = useQuery({ queryKey: ['project', projectId], queryFn: () => api<ProjectDetail>(`/app/projects/${projectId}`), enabled: Boolean(projectId) });
  const d = q.data;
  const active = pathname.split('/')[3] ?? 'overview';
  const people = d ? [...d.team.internal, ...d.team.customers].map((p) => ({ name: p.name })) : undefined;
  return (
    <div className="stack">
      <ProjectHeader projectId={projectId} name={d?.name ?? `Project ${projectId}`} customer={d?.customerName ?? 'Customer'} logoText={d?.logo.text} logoColor={d?.logo.color}
        activeTab={active} people={people} onArchive={async () => { if (await run(() => post(`/app/projects/${projectId}/archive`), { success: 'Project archived' })) nav('/projects'); }} />
      <div className="stack">
        <Outlet context={{ projectId }} />
      </div>
    </div>
  );
}
