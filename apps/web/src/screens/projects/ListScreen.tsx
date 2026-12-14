import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CircleUser, Flag, ListChecks, CalendarClock } from 'lucide-react';
import { SkeletonBlock } from '../../ui/Skeleton';
import { post, useGet, useRun } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { TaskTable } from '../shared/TaskTable';
import { SearchBox, ViewChips } from '../shared/ViewChips';
import '../shared/work.css';

const VIEWS = [
  { key: 'all', label: 'Everything', icon: <ListChecks size={14} /> },
  { key: 'mine', label: 'Assigned to me', icon: <CircleUser size={14} /> },
  { key: 'milestones', label: 'Milestones', icon: <Flag size={14} /> },
  { key: 'overdue', label: 'Overdue', icon: <CalendarClock size={14} /> },
];

/** Project List: tasks grouped by phase, switchable views, search and inline add. */
export function ListScreen() {
  const { projectId = '' } = useParams();
  const [view, setView] = useState('all');
  const [search, setSearch] = useState('');
  const q = useGet<{ data: TaskRow[] }>(['tasks', 'project', projectId, 'list', view], `/app/tasks?projectId=${projectId}&view=${view === 'all' ? 'everything' : view}`);
  const phases = useGet<{ data: Array<{ phaseId: number; name: string }> }>(['phases', projectId], `/app/projects/${projectId}/phases`);
  const run = useRun();
  const pane = usePaneParam();
  const rows = useMemo(() => (q.data?.data ?? []).filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase())), [q.data, search]);
  const phaseList = (phases.data?.data ?? []).map((p, i) => ({ ...p, index: i }));
  const add = (name: string, phaseId: number | null) => run(() => post('/app/tasks', { projectId: Number(projectId), name, phaseId: phaseId ?? phaseList.at(-1)?.phaseId }), { success: 'Task added' });
  return (
    <div className="work-page">
      <div className="work-tools">
        <ViewChips views={VIEWS} active={view} onChange={setView} />
        <span className="grow" />
        <SearchBox value={search} onChange={setSearch} placeholder="Search tasks" />
      </div>
      {q.isLoading ? <SkeletonBlock h={320} /> : (
        <TaskTable rows={rows} groupByPhase phases={view === 'all' && !search ? phaseList : undefined} onOpen={(t) => pane.open('task', t.taskId)} onAdd={add} />
      )}
    </div>
  );
}
