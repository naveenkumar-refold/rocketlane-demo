import { useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, GanttChart, KanbanSquare, Layers, Plus } from 'lucide-react';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Skeleton } from '../../ui/Skeleton';
import { StatusIcon } from '../../ui/StatusIcon';
import { StatusPill } from '../../ui/StatusPill';
import { formatShortDate } from '../../ui/DateInput';
import { AvatarGroup } from '../../ui/Avatar';
import { phaseColor } from '../../ui/colors';
import { cx } from '../../ui/cx';
import { isOverdue, post, statusKind, todayIso, useGet, useRun } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { JiraKeyChip } from '../../integrations/jira/JiraKeyChip';
import { TaskCard, KindIcon } from '../shared/TaskCard';
import { SearchBox } from '../shared/ViewChips';
import '../shared/work.css';
import './plan.css';

interface PhaseRow { phaseId: number; name: string; startDate: string; dueDate: string; private: boolean; status: { value: number; label: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE' } }

const DAY = 86400000;
const toMs = (d: string) => Date.parse(d + 'T00:00:00Z');
const durationDays = (a?: string | null, b?: string | null) => (a && b ? Math.round((toMs(b) - toMs(a)) / DAY) + 1 : null);
const range = (a: string, b: string) => `${formatShortDate(a)} – ${formatShortDate(b)}`;

/** Project plan: a board of phase columns, or a timeline. The view lives in ?view=. */
export function PlanScreen() {
  const { projectId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const [search, setSearch] = useState('');
  const [hideDone, setHideDone] = useState(false);
  const view = sp.get('view') === 'timeline' ? 'timeline' : 'board';
  const setView = (v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set('view', v); return n; }, { replace: true });
  const phases = useGet<{ data: PhaseRow[] }>(['phases', projectId], `/app/projects/${projectId}/phases`);
  const tasks = useGet<{ data: TaskRow[] }>(['tasks', 'project', projectId, 'plan'], `/app/tasks?projectId=${projectId}`);
  const all = tasks.data?.data ?? [];
  const shown = useMemo(() => all.filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase()) && !(hideDone && t.status.category === 'DONE')), [all, search, hideDone]);
  const loading = phases.isLoading || tasks.isLoading;
  return (
    <div className="plan">
      <div className="plan-bar">
        <SegmentedControl value={view} onChange={setView} aria-label="Plan view" options={[{ value: 'board', label: 'Board', icon: <KanbanSquare size={14} /> }, { value: 'timeline', label: 'Timeline', icon: <GanttChart size={14} /> }]} />
        <span className="grow" />
        <SearchBox value={search} onChange={setSearch} placeholder="Search tasks" />
        <Button variant="secondary" leading={hideDone ? <Eye size={15} /> : <EyeOff size={15} />} onClick={() => setHideDone((h) => !h)} aria-pressed={hideDone}>{hideDone ? 'Show completed' : 'Hide completed'}</Button>
      </div>
      {loading ? <div className="plan-board">{[0, 1, 2].map((i) => <div key={i} className="plan-col"><Skeleton h={92} r={12} /><Skeleton h={80} r={12} /><Skeleton h={80} r={12} /></div>)}</div>
        : view === 'board' ? <PlanBoard projectId={projectId} phases={phases.data?.data ?? []} all={all} tasks={shown} /> : <Timeline projectId={projectId} phases={phases.data?.data ?? []} tasks={shown} />}
    </div>
  );
}

function AddTask({ projectId, phaseId, kind }: { projectId: string; phaseId: number; kind: 'button' | 'row' }) {
  const run = useRun();
  const [name, setName] = useState<string | null>(null);
  const create = async () => {
    const n = (name ?? '').trim();
    setName(null);
    if (n) await run(() => post('/app/tasks', { projectId: Number(projectId), phaseId, name: n }), { success: 'Task added' });
  };
  if (name !== null) {
    return <input autoFocus className="inline-add" value={name} placeholder="Task name, then Enter" aria-label="New task name" onChange={(e) => setName(e.target.value)} onBlur={create} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setName(null); }} />;
  }
  return <button type="button" className={kind === 'button' ? 'add-task-btn' : 'tl-add'} onClick={() => setName('')}><Plus size={14} /> Add task</button>;
}

function PlanBoard({ projectId, phases, all, tasks }: { projectId: string; phases: PhaseRow[]; all: TaskRow[]; tasks: TaskRow[] }) {
  const pane = usePaneParam();
  if (phases.length === 0) return <div className="page-empty"><EmptyState icon={<Layers />} title="This project has no phases yet" text="Phases group the tasks of a project. Apply a template when creating a project to get them." /></div>;
  return (
    <div className="plan-board">
      {phases.map((ph, pi) => {
        const color = phaseColor(pi);
        const everyTask = all.filter((t) => t.phase?.phaseId === ph.phaseId);
        const mine = tasks.filter((t) => t.phase?.phaseId === ph.phaseId);
        const done = everyTask.filter((t) => t.status.category === 'DONE').length;
        const pct = everyTask.length ? Math.round((done / everyTask.length) * 100) : 0;
        return (
          <section key={ph.phaseId} className="plan-col" style={{ ['--pc' as string]: color }} aria-label={ph.name}>
            <header className="plan-col-head" role="button" tabIndex={0} onClick={() => pane.open('phase', ph.phaseId)} onKeyDown={(e) => { if (e.key === 'Enter') pane.open('phase', ph.phaseId); }}>
              <div className="plan-col-title"><h3>{ph.name}</h3><StatusPill kind={statusKind(ph.status)} label={ph.status.label} dot /></div>
              <div className="plan-col-dates">{range(ph.startDate, ph.dueDate)}</div>
              <div className="plan-col-prog"><span className="plan-prog-track"><span style={{ width: `${pct}%` }} /></span><span className="plan-prog-num">{done}/{everyTask.length}</span></div>
            </header>
            <div className="plan-col-body">
              {mine.map((t) => <TaskCard key={t.taskId} task={t} onOpen={() => pane.open('task', t.taskId)} />)}
              <AddTask projectId={projectId} phaseId={ph.phaseId} kind="button" />
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Timeline({ projectId, phases, tasks }: { projectId: string; phases: PhaseRow[]; tasks: TaskRow[] }) {
  const pane = usePaneParam();
  const dw = 12;
  const today = todayIso();
  const [from, to] = useMemo(() => {
    const ds = [...phases.flatMap((p) => [p.startDate, p.dueDate]), ...tasks.flatMap((t) => [t.startDate, t.dueDate])].filter(Boolean) as string[];
    if (!ds.length) return [toMs(today), toMs(today) + 30 * DAY];
    const min = Math.min(...ds.map(toMs)), max = Math.max(...ds.map(toMs));
    return [min - 2 * DAY, max + 10 * DAY];
  }, [phases, tasks, today]);
  const days = Math.ceil((to - from) / DAY);
  const x = (d: string) => ((toMs(d) - from) / DAY) * dw;
  const ticks: Array<{ left: number; label: string; month?: string }> = [];
  let lastMonth = '';
  let firstMon = -1;
  for (let i = 0; i < days; i++) {
    const dt = new Date(from + i * DAY);
    if (dt.getUTCDay() === 1) {
      if (firstMon < 0) firstMon = i;
      const month = dt.toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
      ticks.push({ left: i * dw, label: String(dt.getUTCDate()).padStart(2, '0'), month: month !== lastMonth ? month : undefined });
      lastMonth = month;
    }
  }
  const LEFT = 580;
  const todayX = toMs(today) >= from && toMs(today) <= to ? x(today) + dw / 2 : null;
  const gridStyle = { width: days * dw, backgroundSize: `${7 * dw}px 100%`, backgroundPosition: `${Math.max(firstMon, 0) * dw}px 0` };
  if (phases.length === 0) return <div className="page-empty"><EmptyState icon={<Layers />} title="This project has no phases yet" /></div>;
  return (
    <div className="tl">
      <div className="tl-scroll">
        <div className="tl-inner" style={{ width: LEFT + days * dw }}>
          {todayX != null && <div className="tl-today" style={{ left: LEFT + todayX }} aria-label="Today"><span>Today</span></div>}
          <div className="tl-row tl-head">
            <div className="tl-left"><span className="c-name">Project plan</span><span className="c-status">Status</span><span className="c-date">Start</span><span className="c-date">Due</span></div>
            <div className="tl-gantt" style={gridStyle}>{ticks.map((t, i) => <span key={i} className="tl-tick" style={{ left: t.left }}>{t.month && <i>{t.month}</i>}<b>{t.label}</b></span>)}</div>
          </div>
          {phases.map((ph, pi) => {
            const color = phaseColor(pi);
            const mine = tasks.filter((t) => t.phase?.phaseId === ph.phaseId);
            const dur = durationDays(ph.startDate, ph.dueDate);
            return (
              <div key={ph.phaseId} style={{ ['--pc' as string]: color }}>
                <div className="tl-row tl-phase" onClick={() => pane.open('phase', ph.phaseId)}>
                  <div className="tl-left"><span className="c-name"><i className="tl-swatch" /><b>{ph.name}</b>{dur && <small>{dur}d</small>}</span><span className="c-status"><StatusPill kind={statusKind(ph.status)} label={ph.status.label} dot /></span><span className="c-date">{formatShortDate(ph.startDate)}</span><span className="c-date">{formatShortDate(ph.dueDate)}</span></div>
                  <div className="tl-gantt" style={gridStyle}><span className="gbar phase" style={{ left: x(ph.startDate), width: Math.max(dw, x(ph.dueDate) - x(ph.startDate) + dw) }} /></div>
                </div>
                {mine.map((t) => {
                  const done = t.status.category === 'DONE';
                  return (
                    <div key={t.taskId} className={cx('tl-row', t.private && 'is-private')} onClick={() => pane.open('task', t.taskId)}>
                      <div className="tl-left">
                        <span className="c-name sub"><StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} size={16} /><KindIcon kind={t.kind} /><span className="cell-text">{t.name}</span><JiraKeyChip taskId={t.taskId} projectId={t.project.projectId} type={t.parentId ? 'SUBTASK' : 'TASK'} /></span>
                        <span className="c-status"><StatusPill kind={statusKind(t.status)} label={t.status.label} dot /></span>
                        <span className="c-date">{formatShortDate(t.startDate) || '—'}</span>
                        <span className={cx('c-date', isOverdue(t.dueDate, t.status) && 'is-late')}>{formatShortDate(t.dueDate) || '—'}</span>
                      </div>
                      <div className="tl-gantt" style={gridStyle}>
                        {t.startDate && t.dueDate && (t.type === 'MILESTONE'
                          ? <span className="gdiamond" style={{ left: x(t.dueDate) + dw / 2 - 7 }} />
                          : <span className={cx('gbar', done && 'is-done')} style={{ left: x(t.startDate), width: x(t.dueDate) - x(t.startDate) + dw }} />)}
                        {t.dueDate && <span className="glabel" style={{ left: x(t.dueDate) + dw + 8 }}>{t.assignees.length > 0 && <AvatarGroup people={t.assignees} max={2} size={18} />}</span>}
                      </div>
                    </div>
                  );
                })}
                <div className="tl-row tl-addrow"><div className="tl-left"><span className="c-name sub"><AddTask projectId={projectId} phaseId={ph.phaseId} kind="row" /></span></div><div className="tl-gantt" style={gridStyle} /></div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
