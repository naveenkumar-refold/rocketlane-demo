import { useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ChevronDown, GanttChart, Presentation, Upload, KanbanSquare, SlidersHorizontal, Plus } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { StatusIcon } from '../../ui/StatusIcon';
import { formatShortDate } from '../../ui/DateInput';
import { isOverdue, post, statusKind, useGet, useRun } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { usePaneParam } from '../../layouts/usePaneParam';
import { JiraKeyChip } from '../../integrations/jira/JiraKeyChip';
import { TaskCard, KindIcon } from '../shared/TaskCard';

interface PhaseRow { phaseId: number; name: string; startDate: string; dueDate: string; private: boolean; status: { value: number; label: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE' } }

const PHASE_COLORS = ['#2f6df6', '#26a645', '#d6296e', '#8e4ec6', '#f08a1c', '#12a594'];
const DAY = 86400000;
const toMs = (d: string) => Date.parse(d + 'T00:00:00Z');
const durationDays = (a?: string | null, b?: string | null) => (a && b ? Math.round((toMs(b) - toMs(a)) / DAY) + 1 : null);

/** Screens 04 (board) and 05 (timeline): toggled with the icons top-left, kept in ?view=. */
export function PlanScreen() {
  const { projectId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const view = sp.get('view') === 'timeline' ? 'timeline' : 'board';
  const setView = (v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set('view', v); return n; }, { replace: true });
  const phases = useGet<{ data: PhaseRow[] }>(['phases', projectId], `/app/projects/${projectId}/phases`);
  const tasks = useGet<{ data: TaskRow[] }>(['tasks', 'project', projectId, 'plan'], `/app/tasks?projectId=${projectId}`);
  return (
    <div className="plan">
      <div className="plan-bar">
        <div className="seg-icons">
          <IconButton icon={<KanbanSquare size={16} />} label="Board" active={view === 'board'} onClick={() => setView('board')} />
          <IconButton icon={<GanttChart size={16} />} label="Timeline" active={view === 'timeline'} onClick={() => setView('timeline')} />
        </div>
        <span className="plan-pick">View: <b>All tasks</b></span>
        <span className="plan-pick">Budget: <b>All</b></span>
        <span className="plan-right">
          <span className="plan-pick">Responsible <SlidersHorizontal size={14} /></span>
          <span className="resp-chip is-on"><Avatar name="A" size={18} color="#e5484d" />All</span>
          <span className="resp-chip"><span className="ghost-avatar sm" />refold</span>
          <span className="resp-chip"><Avatar name="A" size={18} color="#1d5de8" />Acme</span>
          <IconButton icon={<Presentation size={16} />} label="Present" />
          <IconButton icon={<Upload size={16} />} label="Export" />
        </span>
      </div>
      {view === 'board' ? <PlanBoard projectId={projectId} phases={phases.data?.data ?? []} tasks={tasks.data?.data ?? []} /> : <Timeline projectId={projectId} phases={phases.data?.data ?? []} tasks={tasks.data?.data ?? []} />}
    </div>
  );
}

function AddTask({ projectId, phaseId, kind }: { projectId: string; phaseId: number; kind: 'button' | 'row' }) {
  const run = useRun();
  const [name, setName] = useState<string | null>(null);
  const create = async () => {
    const n = (name ?? '').trim();
    setName(null);
    if (n) await run(() => post('/app/tasks', { projectId: Number(projectId), phaseId, name: n }));
  };
  if (name !== null) {
    return <input autoFocus className="inline-add" value={name} placeholder="Task name" onChange={(e) => setName(e.target.value)} onBlur={create} onKeyDown={(e) => { if (e.key === 'Enter') create(); if (e.key === 'Escape') setName(null); }} />;
  }
  return kind === 'button'
    ? <div className="add-task-btn"><button type="button" className="add-main" onClick={() => setName('')}>Add task</button><button type="button" className="add-chev" aria-label="More"><ChevronDown size={15} /></button></div>
    : <button type="button" className="tl-add" onClick={() => setName('')}><Plus size={14} /> Add new task</button>;
}

function PlanBoard({ projectId, phases, tasks }: { projectId: string; phases: PhaseRow[]; tasks: TaskRow[] }) {
  const pane = usePaneParam();
  return (
    <div className="plan-board">
      {phases.map((ph) => {
        const mine = tasks.filter((t) => t.phase?.phaseId === ph.phaseId);
        const done = mine.length ? (mine.filter((t) => t.status.category === 'DONE').length / mine.length) * 100 : 0;
        const prog = mine.length ? (mine.filter((t) => t.status.category === 'IN_PROGRESS').length / mine.length) * 100 : 0;
        return (
          <section key={ph.phaseId} className="plan-col">
            <header className="plan-col-head" onClick={() => pane.open('phase', ph.phaseId)}><StatusIcon kind={statusKind(ph.status)} size={20} /><h3>{ph.name}</h3></header>
            <div className="date-bar"><span className="db-done" style={{ width: `${done}%` }} /><span className="db-prog" style={{ width: `${prog}%`, left: `${done}%` }} /><span className="db-l">{formatShortDate(ph.startDate)}</span><span className="db-r">{formatShortDate(ph.dueDate)}</span></div>
            <div className="plan-col-body">
              {mine.map((t) => <TaskCard key={t.taskId} task={t} onOpen={() => pane.open('task', t.taskId)} />)}
              <AddTask projectId={projectId} phaseId={ph.phaseId} kind="button" />
            </div>
          </section>
        );
      })}
      {phases.length === 0 && <p className="muted" style={{ padding: 24 }}>This project has no phases yet.</p>}
    </div>
  );
}

function Timeline({ projectId, phases, tasks }: { projectId: string; phases: PhaseRow[]; tasks: TaskRow[] }) {
  const pane = usePaneParam();
  const dw = 10.4;
  const [from, to] = useMemo(() => {
    const ds = [...phases.flatMap((p) => [p.startDate, p.dueDate]), ...tasks.flatMap((t) => [t.startDate, t.dueDate])].filter(Boolean) as string[];
    if (!ds.length) { const t = new Date().toISOString().slice(0, 10); return [toMs(t), toMs(t) + 30 * DAY]; }
    const min = Math.min(...ds.map(toMs)), max = Math.max(...ds.map(toMs));
    return [min - 2 * DAY, max + 14 * DAY];
  }, [phases, tasks]);
  const days = Math.ceil((to - from) / DAY);
  const x = (d: string) => ((toMs(d) - from) / DAY) * dw;
  // week ticks (Mondays)
  const ticks: Array<{ left: number; label: string; month?: string }> = [];
  let lastMonth = '';
  for (let i = 0; i < days; i++) {
    const dt = new Date(from + i * DAY);
    if (dt.getUTCDay() === 1) {
      const month = dt.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      ticks.push({ left: i * dw, label: String(dt.getUTCDate()).padStart(2, '0'), month: month !== lastMonth ? month : undefined });
      lastMonth = month;
    }
  }
  const people = (t: TaskRow) => (t.assignees.length ? ` · ${t.assignees[0]!.name}${t.assignees.length > 1 ? ` + ${t.assignees.length - 1} other${t.assignees.length > 2 ? 's' : ''}` : ''}` : '');
  return (
    <div className="tl">
      <div className="tl-tools"><Button variant="secondary" size="sm">Baseline</Button><Button variant="secondary" size="sm">Shift dates</Button></div>
      <div className="tl-scroll">
        <div className="tl-inner" style={{ width: 713 + days * dw }}>
          <div className="tl-row tl-head">
            <div className="tl-left"><span className="c-name">Project plan</span><span className="c-status">Status</span><span className="c-date">Start date</span><span className="c-date">Due date</span><span className="c-dur">Duration</span></div>
            <div className="tl-gantt" style={{ width: days * dw }}>{ticks.map((t, i) => <span key={i} className="tl-tick" style={{ left: t.left }}>{t.month && <i>{t.month}</i>}<b>{t.label}</b></span>)}</div>
          </div>
          {phases.map((ph, pi) => {
            const color = PHASE_COLORS[pi % PHASE_COLORS.length]!;
            const mine = tasks.filter((t) => t.phase?.phaseId === ph.phaseId);
            return (
              <div key={ph.phaseId}>
                <div className="tl-row tl-phase" onClick={() => pane.open('phase', ph.phaseId)}>
                  <div className="tl-left"><span className="c-name"><b>▾</b><StatusIcon kind={statusKind(ph.status)} size={20} /><b>{ph.name}:</b></span><span className="c-status"><StatusIcon kind={statusKind(ph.status)} size={18} />{ph.status.label}</span><span className="c-date">{formatShortDate(ph.startDate)}</span><span className="c-date">{formatShortDate(ph.dueDate)}</span><span className="c-dur muted">{durationDays(ph.startDate, ph.dueDate)}d</span></div>
                  <div className="tl-gantt" style={{ width: days * dw }}><span className="gbar phase" style={{ left: x(ph.startDate), width: Math.max(dw, x(ph.dueDate) - x(ph.startDate) + dw), background: color }} /><span className="glabel" style={{ left: x(ph.dueDate) + dw + 12 }}>{ph.name}</span></div>
                </div>
                {mine.map((t) => (
                  <div key={t.taskId} className={t.private ? 'tl-row is-private' : 'tl-row'} onClick={() => pane.open('task', t.taskId)}>
                    <div className="tl-left"><span className="c-name sub"><StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} size={20} /><KindIcon kind={t.kind} />{t.name}<JiraKeyChip taskId={t.taskId} projectId={t.project.projectId} /></span>
                      <span className="c-status"><StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} size={18} />{t.status.label}</span>
                      <span className="c-date">{formatShortDate(t.startDate) || '—'}</span><span className={isOverdue(t.dueDate, t.status) ? 'c-date is-overdue' : 'c-date'}>{formatShortDate(t.dueDate) || '—'}</span><span className="c-dur">{durationDays(t.startDate, t.dueDate) ? `${durationDays(t.startDate, t.dueDate)}d` : '—'}</span></div>
                    <div className="tl-gantt" style={{ width: days * dw }}>
                      {t.startDate && t.dueDate && (t.type === 'MILESTONE'
                        ? <span className="gdiamond" style={{ left: x(t.dueDate) + dw / 2 - 7 }} />
                        : <span className="gbar" style={{ left: x(t.startDate), width: x(t.dueDate) - x(t.startDate) + dw, background: t.status.category === 'DONE' ? '#3fb95a' : color, opacity: t.status.category === 'DONE' ? 1 : 0.75 }} />)}
                      {t.dueDate && <span className="glabel" style={{ left: x(t.dueDate) + dw + 8 }}>{t.name}{people(t)}</span>}
                    </div>
                  </div>
                ))}
                <div className="tl-row tl-addrow"><div className="tl-left"><span className="c-name sub"><AddTask projectId={projectId} phaseId={ph.phaseId} kind="row" /></span></div><div className="tl-gantt" style={{ width: days * dw }} /></div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
