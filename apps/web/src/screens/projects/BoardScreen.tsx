import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Filter, LayoutPanelLeft, Plus } from 'lucide-react';
import { Button } from '../../ui/Button';
import { patch, post, useGet, useLookups, useRun } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { TaskCard } from '../shared/TaskCard';

/** Screen 13: one column per task status; drag a card to another column to change its status. */
export function BoardScreen() {
  const { projectId = '' } = useParams();
  const lk = useLookups();
  const q = useGet<{ data: TaskRow[] }>(['tasks', 'project', projectId, 'board'], `/app/tasks?projectId=${projectId}`);
  const phases = useGet<{ data: Array<{ phaseId: number }> }>(['phases', projectId], `/app/projects/${projectId}/phases`);
  const run = useRun();
  const pane = usePaneParam();
  const [over, setOver] = useState<number | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [name, setName] = useState('');
  const rows = q.data?.data ?? [];
  const statuses = lk.data?.statuses.TASK ?? [];
  const drop = (e: React.DragEvent, value: number) => {
    e.preventDefault(); setOver(null);
    const id = Number(e.dataTransfer.getData('text/plain'));
    const t = rows.find((r) => r.taskId === id);
    if (t && t.status.value !== value) run(() => patch(`/app/tasks/${id}`, { statusValue: value }));
  };
  const create = async (value: number) => {
    const n = name.trim(); setAdding(null); setName('');
    if (n) await run(() => post('/app/tasks', { projectId: Number(projectId), name: n, statusValue: value, phaseId: phases.data?.data[0]?.phaseId }));
  };
  return (
    <div className="board-page">
      <div className="board-tools">
        <Button variant="secondary" leading={<LayoutPanelLeft size={15} />}>Everything</Button>
        <Button variant="secondary" leading={<Filter size={15} fill="currentColor" />}>Filter</Button>
        <span className="board-opts"><span>Rows: <b>None</b></span><span>Col: <b>Status</b></span></span>
      </div>
      <div className="board-sub"><span className="board-none">None</span><span>{rows.length} Tasks</span></div>
      <div className="board-cols">
        {statuses.map((s) => {
          const list = rows.filter((r) => r.status.value === s.value);
          return (
            <section key={s.value} className={over === s.value ? 'bcol is-over' : 'bcol'} onDragOver={(e) => { e.preventDefault(); setOver(s.value); }} onDragLeave={() => setOver((o) => (o === s.value ? null : o))} onDrop={(e) => drop(e, s.value)}>
              <header><span className="bcol-count">{list.length}</span><h3>{s.label}</h3><button type="button" aria-label={`Add task to ${s.label}`} onClick={() => setAdding(s.value)}><Plus size={16} /></button></header>
              <div className="bcol-body">
                {adding === s.value && <input autoFocus className="inline-add" placeholder="Task name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => create(s.value)} onKeyDown={(e) => { if (e.key === 'Enter') create(s.value); if (e.key === 'Escape') { setAdding(null); setName(''); } }} />}
                {list.map((t) => <TaskCard key={t.taskId} task={t} variant="board" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.taskId))} onOpen={() => pane.open('task', t.taskId)} />)}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
