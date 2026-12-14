import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Skeleton } from '../../ui/Skeleton';
import { statusTone } from '../../ui/colors';
import { cx } from '../../ui/cx';
import { patch, post, statusKind, useGet, useLookups, useRun } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { TaskCard } from '../shared/TaskCard';
import { SearchBox } from '../shared/ViewChips';
import '../shared/work.css';
import './board.css';

/** Board: one column per task status; drag a card to another column to change its status. */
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
  const [search, setSearch] = useState('');
  const rows = useMemo(() => (q.data?.data ?? []).filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase())), [q.data, search]);
  const statuses = lk.data?.statuses.TASK ?? [];
  const drop = (e: React.DragEvent, value: number, label: string) => {
    e.preventDefault(); setOver(null);
    const id = Number(e.dataTransfer.getData('text/plain'));
    const t = (q.data?.data ?? []).find((r) => r.taskId === id);
    if (t && t.status.value !== value) run(() => patch(`/app/tasks/${id}`, { statusValue: value }), { success: `Task moved to ${label}` });
  };
  const create = async (value: number) => {
    const n = name.trim(); setAdding(null); setName('');
    if (n) await run(() => post('/app/tasks', { projectId: Number(projectId), name: n, statusValue: value, phaseId: phases.data?.data[0]?.phaseId }), { success: 'Task added' });
  };
  return (
    <div className="board-page">
      <div className="board-tools">
        <span className="board-count">{rows.length} {rows.length === 1 ? 'task' : 'tasks'}</span>
        <span className="grow" />
        <SearchBox value={search} onChange={setSearch} placeholder="Search tasks" />
      </div>
      <div className="board-cols">
        {(q.isLoading || lk.isLoading) && [0, 1, 2, 3].map((i) => <div key={i} className="bcol"><Skeleton h={44} r={10} /><Skeleton h={90} r={12} /><Skeleton h={90} r={12} /></div>)}
        {statuses.map((s) => {
          const list = rows.filter((r) => r.status.value === s.value);
          const tone = statusTone(statusKind(s));
          return (
            <section key={s.value} className={cx('bcol', over === s.value && 'is-over')} style={{ ['--sc' as string]: tone.base, ['--sc-soft' as string]: tone.soft, ['--sc-ink' as string]: tone.ink }} aria-label={s.label} onDragOver={(e) => { e.preventDefault(); setOver(s.value); }} onDragLeave={() => setOver((o) => (o === s.value ? null : o))} onDrop={(e) => drop(e, s.value, s.label)}>
              <header>
                <span className="bcol-dot" /><h3>{s.label}</h3><span className="bcol-count">{list.length}</span>
                <button type="button" aria-label={`Add task to ${s.label}`} onClick={() => setAdding(s.value)}><Plus size={16} /></button>
              </header>
              <div className="bcol-body">
                {adding === s.value && <input autoFocus className="inline-add" placeholder="Task name, then Enter" aria-label="New task name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => create(s.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setAdding(null); setName(''); } }} />}
                {list.map((t) => <TaskCard key={t.taskId} task={t} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.taskId))} onOpen={() => pane.open('task', t.taskId)} />)}
                {list.length === 0 && adding !== s.value && <div className="bcol-empty">Drop tasks here</div>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
