import { useMemo, useState } from 'react';
import { AlertTriangle, Ban, CalendarClock, CalendarX2, CircleUser, Flag, LayoutGrid, ListChecks, ListTodo, Plus, UserPlus } from 'lucide-react';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { SkeletonBlock } from '../../ui/Skeleton';
import { EmptyState } from '../../ui/EmptyState';
import { useGet, useMe } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { NewTaskModal } from '../shared/NewTaskModal';
import { TaskCard } from '../shared/TaskCard';
import { TaskTable } from '../shared/TaskTable';
import { SearchBox, ViewChips } from '../shared/ViewChips';
import '../shared/work.css';
import './tasks.css';

export const TASK_VIEWS = [
  { key: 'all', label: 'Everything', icon: <ListChecks size={14} /> },
  { key: 'mine', label: 'Assigned to me', icon: <CircleUser size={14} /> },
  { key: 'overdue', label: 'Overdue', icon: <CalendarClock size={14} /> },
  { key: 'unassigned', label: 'Unassigned', icon: <UserPlus size={14} /> },
  { key: 'nodue', label: 'No due date', icon: <CalendarX2 size={14} /> },
  { key: 'atrisk', label: 'At risk', icon: <AlertTriangle size={14} /> },
  { key: 'blocked', label: 'Blocked', icon: <Ban size={14} /> },
  { key: 'milestones', label: 'Milestones', icon: <Flag size={14} /> },
];

/** All tasks across projects: saved views, search, list or card layout. */
export function AllTasksScreen() {
  const [view, setView] = useState('all');
  const [search, setSearch] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [layout, setLayout] = useState<'list' | 'cards'>('list');
  const me = useMe();
  const q = useGet<{ data: TaskRow[] }>(['tasks', 'all', view], `/app/tasks?view=${view === 'all' ? 'everything' : view}`);
  const pane = usePaneParam();
  const rows = useMemo(() => (q.data?.data ?? []).filter((t) => (t.name + ' ' + t.project.name).toLowerCase().includes(search.trim().toLowerCase())), [q.data, search]);
  return (
    <div className="stack">
      <PageHeader icon={<ListTodo size={18} />} title="All tasks" subtitle="Every task across your projects." actions={<Button leading={<Plus size={15} />} onClick={() => setNewOpen(true)}>New task</Button>} />
      <div className="work-page at-page">
        <div className="work-tools">
          <ViewChips views={TASK_VIEWS} active={view} onChange={setView} />
        </div>
        <div className="work-tools">
          <SearchBox value={search} onChange={setSearch} placeholder="Search tasks or projects" />
          <span className="grow" />
          <SegmentedControl value={layout} onChange={setLayout} aria-label="Layout" options={[{ value: 'list', label: 'List', icon: <ListChecks size={14} /> }, { value: 'cards', label: 'Cards', icon: <LayoutGrid size={14} /> }]} />
        </div>
        {q.isLoading ? <SkeletonBlock h={320} /> : layout === 'list'
          ? <TaskTable rows={rows} showProject onOpen={(t) => pane.open('task', t.taskId)} />
          : rows.length === 0 ? <div className="page-empty"><EmptyState icon={<ListChecks />} title="No tasks match this view" text="Try another view or clear the search." /></div>
          : <div className="card-grid">{rows.map((t) => <TaskCard key={t.taskId} task={t} showProject onOpen={() => pane.open('task', t.taskId)} />)}</div>}
      </div>
      <NewTaskModal open={newOpen} onClose={() => setNewOpen(false)} assignToId={me.data?.userId} />
    </div>
  );
}
