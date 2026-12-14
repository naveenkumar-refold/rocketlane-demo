import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Archive, CalendarDays, Home, LayoutGrid, MoreHorizontal, Plane, Settings, Table2 } from 'lucide-react';
import { api } from '../api';
import { isOverdue, post, useGet, useRun, statusKind } from '../data/hooks';
import type { ProjectDetail } from '../data/types';
import { ProjectJiraChip } from '../integrations/jira/ProjectJiraChip';
import { Avatar, AvatarGroup } from '../ui/Avatar';
import { IconButton } from '../ui/IconButton';
import { Menu } from '../ui/Menu';
import { ProgressRing } from '../ui/ProgressBar';
import { Skeleton } from '../ui/Skeleton';
import { StatusPill } from '../ui/StatusPill';
import { Tabs, type TabItem } from '../ui/Tabs';
import { formatShortDate } from '../ui/DateInput';
import { cx } from '../ui/cx';
import './shell.css';

export const PROJECT_TABS: Array<{ key: string; label: string; icon: JSX.Element }> = [
  { key: 'overview', label: 'Overview', icon: <Home size={16} /> },
  { key: 'plan', label: 'Plan', icon: <Plane size={16} /> },
  { key: 'list', label: 'List', icon: <Table2 size={16} /> },
  { key: 'board', label: 'Board', icon: <LayoutGrid size={16} /> },
];

interface ProgressRow { projectId: number; progress: { completed: number; inProgress: number; total: number } }

/** Project header (avatar, name, customer, status, progress ring, due date, team, actions) + tabs; the active tab renders below via <Outlet/>. */
export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const run = useRun();
  const q = useQuery({ queryKey: ['project', projectId], queryFn: () => api<ProjectDetail>(`/app/projects/${projectId}`), enabled: Boolean(projectId) });
  const list = useGet<{ data: ProgressRow[] }>(['projects'], '/app/projects');
  const d = q.data;
  const progress = list.data?.data.find((p) => String(p.projectId) === projectId)?.progress;
  const active = pathname.split('/')[3] ?? 'overview';
  const people = d ? [...d.team.internal, ...d.team.customers].map((p) => ({ name: p.name })) : [];
  const base = `/projects/${projectId}`;
  const items: TabItem[] = PROJECT_TABS.map((t) => ({ key: t.key, label: t.label, icon: t.icon, to: `${base}/${t.key}` }));
  const overdue = d ? isOverdue(d.dueDate, d.statusInfo) : false;
  const archive = async () => { if (await run(() => post(`/app/projects/${projectId}/archive`), { success: 'Project archived' })) nav('/projects'); };
  return (
    <div className="stack">
      <header className="proj-head">
        <div className="proj-top">
          <div className="proj-id">
            {d ? <Avatar name={d.customerName || d.name} text={d.logo.text} color={d.logo.color} size={44} square /> : <Skeleton w={44} h={44} r={8} />}
            <div className="proj-names">
              <div className="proj-title-row">
                <h1 className="proj-name">{d?.name ?? <Skeleton w={220} h={22} />}</h1>
                {d && <StatusPill kind={statusKind(d.statusInfo, true)} label={d.statusInfo.label} dot />}
                <ProjectJiraChip projectId={Number(projectId)} />
              </div>
              <div className="proj-meta">
                {d ? <span>{d.customerName}</span> : <Skeleton w={120} h={12} />}
                {d?.dueDate && (
                  <>
                    <span className="dot-sep" />
                    <span className={cx('proj-due', overdue && 'is-overdue')}><CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Due {formatShortDate(d.dueDate, true)}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="proj-right">
            {progress && <ProgressRing value={progress.completed} size={38} label="Project completion" />}
            {people.length > 0 && <AvatarGroup people={people} max={4} size={28} />}
            <Link to={`${base}/settings/general`} className="btn btn-secondary btn-sm"><Settings size={14} />Settings</Link>
            <Menu header="Project" items={[{ label: 'Archive project', icon: <Archive size={16} />, danger: true, onSelect: archive }]} trigger={(p) => <IconButton icon={<MoreHorizontal size={16} />} label="More" {...p} />} />
          </div>
        </div>
        <div className="proj-tabs-row">
          <Tabs variant="page" items={items} activeKey={active} aria-label="Project sections" />
        </div>
      </header>
      <div className="stack">
        <Outlet context={{ projectId }} />
      </div>
    </div>
  );
}
