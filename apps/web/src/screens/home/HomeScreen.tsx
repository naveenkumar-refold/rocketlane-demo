import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardCheck, ListChecks, Moon, Plus, Sun, Sunrise } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { EmptyState } from '../../ui/EmptyState';
import { ProgressRing } from '../../ui/ProgressBar';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Skeleton } from '../../ui/Skeleton';
import { StatusIcon } from '../../ui/StatusIcon';
import { cx } from '../../ui/cx';
import { isOverdue, statusKind, useGet, useMe } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { IntegrationHealthCard } from '../../integrations/jira/IntegrationHealthCard';
import { JiraKeyChip } from '../../integrations/jira/JiraKeyChip';
import { usePaneParam } from '../../layouts/usePaneParam';
import { NewTaskModal } from '../shared/NewTaskModal';
import { dueLabel, TaskStatusPill, daysFromToday } from '../shared/work';
import { isoWeekday } from './dates';
import { ProjectAvatar, type ProjectRow } from '../projects/projectBits';
import '../shared/work.css';
import './home.css';

type GroupKey = 'overdue' | 'week' | 'later' | 'nodate' | 'done';
const GROUPS: Array<{ key: GroupKey; label: string; color: string }> = [
  { key: 'overdue', label: 'Overdue', color: 'var(--st-overdue)' },
  { key: 'week', label: 'Due this week', color: 'var(--st-progress)' },
  { key: 'later', label: 'Later', color: 'var(--st-todo)' },
  { key: 'nodate', label: 'No due date', color: '#cbd5e1' },
  { key: 'done', label: 'Completed', color: 'var(--st-done)' },
];

function groupOf(t: TaskRow): GroupKey {
  if (t.status.category === 'DONE') return 'done';
  if (!t.dueDate) return 'nodate';
  const d = daysFromToday(t.dueDate);
  return d < 0 ? 'overdue' : d <= 7 ? 'week' : 'later';
}

/** Home: greeting, my tasks grouped by urgency, projects at a glance and the integration health card. */
export function HomeScreen() {
  const me = useMe();
  const nav = useNavigate();
  const pane = usePaneParam();
  const [view, setView] = useState<'open' | 'all'>('open');
  const [newOpen, setNewOpen] = useState(false);
  const tasks = useGet<{ data: TaskRow[] }>(['tasks', 'home', view], `/app/tasks?view=mine&${view === 'open' ? 'incomplete=1' : ''}`);
  const projects = useGet<{ data: ProjectRow[] }>(['projects'], '/app/projects');
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const GIcon = hour < 12 ? Sunrise : hour < 17 ? Sun : Moon;
  const rows = tasks.data?.data ?? [];

  const groups = useMemo(() => {
    const m = new Map<GroupKey, TaskRow[]>();
    for (const t of rows) (m.get(groupOf(t)) ?? m.set(groupOf(t), []).get(groupOf(t))!).push(t);
    for (const l of m.values()) l.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
    return GROUPS.filter((g) => m.has(g.key)).map((g) => ({ ...g, rows: m.get(g.key)! }));
  }, [rows]);
  const overdue = rows.filter((t) => groupOf(t) === 'overdue').length;
  const week = rows.filter((t) => groupOf(t) === 'week').length;
  const firstName = me.data?.firstName ?? '';

  return (
    <div className="scroll home-page">
      <header className="home-head">
        <span className="home-head-icon"><GIcon size={22} /></span>
        <div className="home-head-text">
          <h1>{greeting}{firstName ? `, ${firstName}` : ''}</h1>
          <p>{tasks.isLoading ? <Skeleton w={260} h={12} /> : rows.length === 0 ? 'You have nothing assigned to you right now.' : <>{overdue > 0 && <b className="is-late">{overdue} overdue</b>}{overdue > 0 && ' · '}{week} due this week · {isoWeekday()}</>}</p>
        </div>
        <Button leading={<Plus size={15} />} onClick={() => setNewOpen(true)}>New task</Button>
      </header>
      <div className="home-body">
        <Card className="home-tasks" title="My tasks" titleSub={view === 'open' ? 'Open tasks assigned to you' : 'All tasks assigned to you'}
          actions={<SegmentedControl value={view} onChange={setView} aria-label="Task filter" options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />}>
          {tasks.isLoading ? <div className="home-skel">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={36} r={8} />)}</div>
            : rows.length === 0 ? <div className="home-empty"><EmptyState icon={<ClipboardCheck />} title="You're all caught up" text="Tasks assigned to you show up here, grouped by when they are due." action={<Button leading={<Plus size={15} />} onClick={() => setNewOpen(true)}>New task</Button>} /></div>
            : groups.map((g) => (
              <section key={g.key} className="home-group">
                <h3 style={{ ['--gc' as string]: g.color }}><i />{g.label}<span>{g.rows.length}</span></h3>
                {g.rows.map((t) => (
                  <button key={t.taskId} type="button" className="home-row" onClick={() => pane.open('task', t.taskId)}>
                    <StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} />
                    <span className="home-row-name"><span className="cell-text">{t.name}</span><JiraKeyChip taskId={t.taskId} projectId={t.project.projectId} type={t.parentId ? 'SUBTASK' : 'TASK'} /></span>
                    <span className="home-row-project"><Avatar name={t.project.customerName || t.project.name} size={18} square /><span className="cell-text">{t.project.name}</span></span>
                    <TaskStatusPill status={t.status} milestone={t.type === 'MILESTONE'} />
                    <span className={cx('home-row-due', isOverdue(t.dueDate, t.status) && 'is-late')}>{dueLabel(t.dueDate) || '—'}</span>
                  </button>
                ))}
              </section>
            ))}
        </Card>
        <aside className="home-side">
          <IntegrationHealthCard />
          <Card title="Projects at a glance" actions={<Link to="/projects" className="home-link">All projects</Link>}>
            {projects.isLoading ? <div className="home-skel">{[0, 1, 2].map((i) => <Skeleton key={i} h={40} r={8} />)}</div>
              : (projects.data?.data ?? []).length === 0 ? <EmptyState icon={<ListChecks />} title="No projects yet" action={<Button onClick={() => nav('/projects/new')}>New project</Button>} />
              : (
                <ul className="glance">
                  {(projects.data?.data ?? []).slice(0, 6).map((p) => (
                    <li key={p.projectId}>
                      <button type="button" onClick={() => nav(`/projects/${p.projectId}/overview`)}>
                        <ProjectAvatar p={p} size={30} />
                        <span className="glance-text"><b>{p.name}</b><small>{p.currentPhases[0]?.name ?? p.status.label}</small></span>
                        <ProgressRing value={p.progress.completed} size={34} stroke={3.5} label={`${p.name} completion`} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </Card>
        </aside>
      </div>
      <NewTaskModal open={newOpen} onClose={() => setNewOpen(false)} assignToId={me.data?.userId} />
    </div>
  );
}
