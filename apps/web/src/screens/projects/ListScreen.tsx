import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { CircleUser, Columns2, Filter, Flag, ListChecks, PanelLeft, Upload, User, Users } from 'lucide-react';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { SimpleSidebar } from '../../ui/SimpleSidebar';
import { post, useGet, useRun } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { TaskTable } from '../shared/TaskTable';

/** Screen 06: saved-view sidebar + task table. */
export function ListScreen() {
  const { projectId = '' } = useParams();
  const [view, setView] = useState('all');
  const [sidebar, setSidebar] = useState(true);
  const q = useGet<{ data: TaskRow[] }>(['tasks', 'project', projectId, 'list', view], `/app/tasks?projectId=${projectId}&view=${view === 'all' ? 'everything' : view}`);
  const phases = useGet<{ data: Array<{ phaseId: number }> }>(['phases', projectId], `/app/projects/${projectId}/phases`);
  const run = useRun();
  const pane = usePaneParam();
  const rows = q.data?.data ?? [];
  const add = (name: string) => run(() => post('/app/tasks', { projectId: Number(projectId), name, phaseId: phases.data?.data.at(-1)?.phaseId }));
  const sec = (key: string, label: string, icon: JSX.Element) => ({ key, label, icon, onClick: () => setView(key) });
  return (
    <div className="split list-split">
      {sidebar && (
        <SimpleSidebar activeKey={view} sections={[
          { key: 'v', items: [sec('all', 'Everything', <ListChecks size={16} />), sec('mine', 'Assigned to me', <CircleUser size={16} />), sec('milestones', 'Milestones', <Flag size={16} />)] },
          { key: 'my', heading: 'My saved views', collapsible: { icon: <User size={16} />, emptyText: 'No saved views' } },
          { key: 'sh', heading: 'Shared views', collapsible: { icon: <Users size={16} />, emptyText: 'No shared views' } },
        ]} />
      )}
      <div className="list-main">
        <div className="list-tools">
          <IconButton icon={<PanelLeft size={16} />} label="Toggle sidebar" onClick={() => setSidebar((s) => !s)} className="tool-box" />
          <Button variant="secondary" leading={<Filter size={15} fill="currentColor" />}>Filter</Button>
          <span style={{ marginLeft: 'auto' }} className="toolbar-right"><IconButton icon={<Columns2 size={16} />} label="Columns" /><IconButton icon={<Upload size={16} />} label="Export" /></span>
        </div>
        <TaskTable rows={rows} onOpen={(t) => pane.open('task', t.taskId)} onAdd={add} />
      </div>
    </div>
  );
}
