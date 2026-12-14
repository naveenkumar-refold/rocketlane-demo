import { useState } from 'react';
import { AlertTriangle, Ban, CalendarDays, CircleUser, Columns2, Filter, Flag, LayoutGrid, ListChecks, ListTodo, PanelLeft, Plus, Search, Upload, User, UserPlus, Users } from 'lucide-react';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { PageHeader } from '../../ui/PageHeader';
import { SimpleSidebar } from '../../ui/SimpleSidebar';
import { useGet, useMe } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { NewTaskModal } from '../shared/NewTaskModal';
import { TaskCard } from '../shared/TaskCard';
import { TaskTable } from '../shared/TaskTable';

export const TASK_VIEWS = [
  { key: 'all', label: 'Everything', icon: <ListChecks size={16} /> },
  { key: 'mine', label: 'Assigned to me', icon: <CircleUser size={16} /> },
  { key: 'created', label: 'Created by me', icon: <Search size={16} /> },
  { key: 'overdue', label: 'Overdue', icon: <CalendarDays size={16} /> },
  { key: 'unassigned', label: 'Unassigned', icon: <UserPlus size={16} /> },
  { key: 'nodue', label: 'No due date', icon: <CalendarDays size={16} /> },
  { key: 'atrisk', label: 'At risk', icon: <AlertTriangle size={16} /> },
  { key: 'blocked', label: 'Blocked', icon: <Ban size={16} /> },
  { key: 'milestones', label: 'Milestones', icon: <Flag size={16} /> },
];

/** Screen 18: saved views sidebar + cross-project task table. */
export function AllTasksScreen() {
  const [view, setView] = useState('all');
  const [sidebar, setSidebar] = useState(true);
  const [newOpen, setNewOpen] = useState(false);
  const [layout, setLayout] = useState<'list' | 'cards'>('list');
  const me = useMe();
  const q = useGet<{ data: TaskRow[] }>(['tasks', 'all', view], `/app/tasks?view=${view === 'all' ? 'everything' : view}`);
  const pane = usePaneParam();
  return (
    <div className="stack">
      <PageHeader icon={<ListTodo size={18} />} title="All tasks" bordered />
      <div className="split list-split">
        {sidebar && (
          <SimpleSidebar activeKey={view} sections={[
            { key: 'v', items: TASK_VIEWS.map((v) => ({ key: v.key, label: v.label, icon: v.icon, onClick: () => setView(v.key) })) },
            { key: 'my', heading: 'My saved views', collapsible: { icon: <User size={16} />, emptyText: 'No saved views' } },
            { key: 'sh', heading: 'Shared views', collapsible: { icon: <Users size={16} />, emptyText: 'No shared views' } },
          ]} />
        )}
        <div className="list-main">
          <div className="list-tools">
            <IconButton icon={<PanelLeft size={16} />} label="Toggle sidebar" onClick={() => setSidebar((s) => !s)} className="tool-box" />
            <Button variant="secondary" leading={<Filter size={15} fill="currentColor" />}>Filter</Button>
            <span className="seg-icons list-seg"><IconButton icon={<ListChecks size={16} />} label="List" active={layout === 'list'} onClick={() => setLayout('list')} /><IconButton icon={<LayoutGrid size={16} />} label="Board" active={layout === 'cards'} onClick={() => setLayout('cards')} /></span>
            <span className="toolbar-right"><IconButton icon={<Columns2 size={16} />} label="Columns" /><IconButton icon={<Upload size={16} />} label="Export" /><Button trailing={<Plus size={15} />} onClick={() => setNewOpen(true)}>New task</Button></span>
          </div>
          {layout === 'list'
            ? <TaskTable rows={q.data?.data ?? []} showProject onOpen={(t) => pane.open('task', t.taskId)} />
            : <div className="card-grid">{(q.data?.data ?? []).map((t) => <TaskCard key={t.taskId} task={t} variant="board" onOpen={() => pane.open('task', t.taskId)} />)}</div>}
        </div>
      </div>
      <NewTaskModal open={newOpen} onClose={() => setNewOpen(false)} assignToId={me.data?.userId} />
    </div>
  );
}
