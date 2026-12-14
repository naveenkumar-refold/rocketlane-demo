import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, Info, Monitor, MoreVertical, PanelLeft } from 'lucide-react';
import { Card, KpiCard } from '../../ui/Card';
import { DateInput, formatShortDate } from '../../ui/DateInput';
import { ProgressBar } from '../../ui/ProgressBar';
import { TextInput } from '../../ui/TextInput';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { minutesLabel, patch, useGet, useRun } from '../../data/hooks';
import type { StatusInfo } from '../../data/types';
import { StatusSelect } from '../shared/status';

interface Overview {
  status: StatusInfo; startDate?: string; dueDate?: string;
  completion: { done: number; total: number; completedPct: number; inProgressPct: number };
  overdue: number; atRisk: number; completed: number; blocked: number;
  phases: Array<{ phaseId: number; name: string; startDate: string; dueDate: string; status: StatusInfo; completed: number; inProgress: number }>;
  info: { currency: string; arr: number | null; fee: number | null };
  hours: { trackedMinutes: number; budgetedMinutes: number; allocatedMinutes: number; remainingMinutes: number; etcMinutes: number; eacMinutes: number };
  owner: string;
}

const GOALS = [
  { title: 'Improve process efficiency by 70%', items: ['Automate workflows', 'Share best practice'] },
  { title: 'Reduce onboarding time to under 2 weeks', items: ['Standardise the kick-off', 'Template the data import'] },
];

/** Screen 12. */
export function OverviewScreen() {
  const { projectId = '' } = useParams();
  const nav = useNavigate();
  const q = useGet<Overview>(['overview', projectId], `/app/projects/${projectId}/overview`);
  const run = useRun();
  const [goal, setGoal] = useState(0);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [arr, setArr] = useState<string | null>(null);
  const [fee, setFee] = useState<string | null>(null);
  const d = q.data;
  if (!d) return <div className="scroll page-pad muted">Loading…</div>;
  const save = (body: unknown) => run(() => patch(`/app/projects/${projectId}`, body));
  const sinceMin = d.hours;
  const pct = sinceMin.budgetedMinutes ? Math.min(100, (sinceMin.trackedMinutes / sinceMin.budgetedMinutes) * 100) : 0;
  const goalNow = GOALS[goal]!;
  return (
    <div className="scroll ov-wrap">
      <div className="ov-grid">
        <div className="ov-main">
          <div className="ov-row ov-row-3">
            <div className="card kpi ov-top"><div className="kpi-label">Status</div><div className={`kpi-value ov-status tone-${d.status.category === 'DONE' || d.status.category === 'IN_PROGRESS' ? 'good' : 'muted'}`}>{d.status.label}</div></div>
            <div className="card kpi ov-top"><div className="kpi-label">Project dates</div><div className="kpi-value">{formatShortDate(d.startDate)} - {formatShortDate(d.dueDate)}</div></div>
            <div className="card kpi ov-top">
              <div className="kpi-label">Completion <Info size={14} /><span className="kpi-extra">{d.completion.done}/{d.completion.total} tasks</span></div>
              <div className="ov-completion"><span className="kpi-value">{d.completion.completedPct}%</span><ProgressBar completed={d.completion.completedPct} inProgress={d.completion.inProgressPct} height={24} /></div>
            </div>
          </div>
          <div className="ov-row ov-row-4">
            <KpiCard label="Overdue tasks" value={d.overdue} tone={d.overdue ? 'bad' : 'muted'} />
            <KpiCard label="At risk tasks" value={d.atRisk} tone={d.atRisk ? 'bad' : 'muted'} />
            <KpiCard label="Completed tasks" value={d.completed} tone={d.completed ? 'good' : 'muted'} />
            <KpiCard label="Blocked tasks" value={d.blocked} tone={d.blocked ? 'bad' : 'muted'} />
          </div>
          <div className="ov-row ov-row-2">
            <div className="card ov-card">
              <header className="ov-card-head"><h3>All phases</h3><Button variant="link" onClick={() => nav(`/projects/${projectId}/plan`)}>View project plan</Button></header>
              <div className="ov-phases">
                {d.phases.map((p) => (
                  <div key={p.phaseId}>
                    <div className="ov-phase-name">{p.name}</div>
                    <div className="phase-bar">
                      <span className="phase-bar-done" style={{ width: `${p.completed}%` }} /><span className="phase-bar-prog" style={{ width: `${p.inProgress}%` }} />
                      <span className="phase-bar-l">{formatShortDate(p.startDate)}</span><span className="phase-bar-r">{formatShortDate(p.dueDate)}</span>
                    </div>
                  </div>
                ))}
                {d.phases.length === 0 && <p className="muted">No phases yet.</p>}
              </div>
            </div>
            <div className="card ov-card ov-goals">
              <header className="ov-card-head"><h3>Business goals</h3><Button variant="link">Add new goal</Button></header>
              <div className="goal">
                <div className="goal-top"><span className="goal-circle" /><Button variant="link" className="goal-edit">Edit</Button></div>
                <h4>{goalNow.title}</h4>
                {goalNow.items.map((it) => <Checkbox key={it} label={it} checked={!!checked[goal + it]} onChange={(e) => setChecked((c) => ({ ...c, [goal + it]: e.target.checked }))} />)}
              </div>
              <footer className="goal-pager"><span>{goal + 1} of {GOALS.length}</span><button type="button" aria-label="Previous goal" onClick={() => setGoal((g) => Math.max(0, g - 1))}><ArrowLeft size={16} /></button><button type="button" aria-label="Next goal" onClick={() => setGoal((g) => Math.min(GOALS.length - 1, g + 1))}><ArrowRight size={16} /></button></footer>
            </div>
          </div>
        </div>
        <div className="ov-side">
          <section className="card side-card">
            <header className="side-head"><b>Project Info</b><span>Only visible to refold</span></header>
            <div className="side-body">
              <div className="info-row"><label>Status</label><StatusSelect type="PROJECT" value={d.status.value} onChange={(v) => save({ statusValue: v })} /></div>
              <div className="info-row"><label>Start Date</label><DateInput start={d.startDate} withYear iconSide="right" onChange={(v) => save({ startDate: v.start })} aria-label="Start date" /></div>
              <div className="info-row"><label>Due Date</label><DateInput start={d.dueDate} withYear iconSide="right" onChange={(v) => save({ dueDate: v.start })} aria-label="Due date" /></div>
              <div className="info-row"><label>ARR</label><span className="money"><span>{d.info.currency}</span><TextInput className="plain-input" type="number" value={arr ?? String(d.info.arr ?? '')} onChange={(e) => setArr(e.target.value)} onBlur={() => { if (arr !== null) { save({ annualizedRecurringRevenue: arr === '' ? null : Number(arr) }); setArr(null); } }} aria-label="ARR" /></span></div>
              <div className="info-row"><label>Project Fee</label><span className="money"><span>{d.info.currency}</span><TextInput className="plain-input" type="number" value={fee ?? String(d.info.fee ?? '')} onChange={(e) => setFee(e.target.value)} onBlur={() => { if (fee !== null) { save({ projectFee: fee === '' ? null : Number(fee) }); setFee(null); } }} aria-label="Project fee" /></span></div>
              <Button variant="link" leading={<PanelLeft size={15} />} onClick={() => nav(`/projects/${projectId}/settings/general`)}>See more fields...</Button>
            </div>
          </section>
          <section className="card side-card">
            <header className="side-head"><b>Customer portal</b></header>
            <div className="side-body portal"><Monitor size={18} /><div><div>Default portal</div><div className="muted">Set by {d.owner} on {formatShortDate(d.startDate, true)}</div></div><Button variant="link" className="portal-change">Change</Button></div>
          </section>
          <section className="card side-card">
            <header className="side-head"><div><b>Project hours</b><span>Only visible to refold</span></div><MoreVertical size={16} /></header>
            <div className="side-body">
              <div className="hours-bar"><span style={{ width: `${pct}%` }} /><i style={{ left: '50%' }} /><i style={{ left: '80%' }} /></div>
              <div className="hours-ticks"><span style={{ left: '50%' }}>50%</span><span style={{ left: '80%' }}>80%</span></div>
              <div className="hours-grid">
                <div><label>Tracked</label><b>{minutesLabel(sinceMin.trackedMinutes)}</b></div>
                <div><label>Remaining</label><b>{sinceMin.remainingMinutes ? minutesLabel(sinceMin.remainingMinutes) : '0m'}</b></div>
                <div><label>Budgeted</label><b>{sinceMin.budgetedMinutes ? minutesLabel(sinceMin.budgetedMinutes) : '0m'}</b></div>
                <div><label>Allocated</label><b>{sinceMin.allocatedMinutes ? minutesLabel(sinceMin.allocatedMinutes) : '-'}</b></div>
                <div><label>ETC <Info size={12} /></label><b>{sinceMin.etcMinutes ? minutesLabel(sinceMin.etcMinutes) : '0m'}</b></div>
                <div><label>EAC <Info size={12} /></label><b className="is-bad">{minutesLabel(sinceMin.eacMinutes)} <AlertTriangle size={14} /></b></div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
void Card;
