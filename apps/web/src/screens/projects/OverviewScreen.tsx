import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Ban, CalendarClock, CheckCheck, Settings2, TriangleAlert } from 'lucide-react';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { DateInput, formatShortDate } from '../../ui/DateInput';
import { ProgressRing } from '../../ui/ProgressBar';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { StatusPill } from '../../ui/StatusPill';
import { TextInput } from '../../ui/TextInput';
import { phaseColor } from '../../ui/colors';
import { minutesLabel, patch, statusKind, useGet, useRun } from '../../data/hooks';
import type { StatusInfo } from '../../data/types';
import { StatusSelect } from '../shared/status';
import './overview.css';

interface Overview {
  status: StatusInfo; startDate?: string; dueDate?: string;
  completion: { done: number; total: number; completedPct: number; inProgressPct: number };
  overdue: number; atRisk: number; completed: number; blocked: number;
  phases: Array<{ phaseId: number; name: string; startDate: string; dueDate: string; status: StatusInfo; completed: number; inProgress: number }>;
  info: { currency: string; arr: number | null; fee: number | null };
  hours: { trackedMinutes: number; budgetedMinutes: number; allocatedMinutes: number; remainingMinutes: number; etcMinutes: number; eacMinutes: number };
  owner: string;
}

function Kpi({ label, value, icon, color, soft }: { label: string; value: number; icon: JSX.Element; color: string; soft: string }) {
  const dim = value === 0;
  return (
    <div className="card ov-kpi" style={{ ['--kc' as string]: color, ['--ks' as string]: soft }}>
      <span className="ov-kpi-icon">{icon}</span>
      <div><div className="ov-kpi-label">{label}</div><div className={dim ? 'ov-kpi-value is-zero' : 'ov-kpi-value'}>{value}</div></div>
    </div>
  );
}

/** Project overview: KPIs, phase progress, editable project info and hours. */
export function OverviewScreen() {
  const { projectId = '' } = useParams();
  const nav = useNavigate();
  const q = useGet<Overview>(['overview', projectId], `/app/projects/${projectId}/overview`);
  const run = useRun();
  const [arr, setArr] = useState<string | null>(null);
  const [fee, setFee] = useState<string | null>(null);
  const d = q.data;
  if (!d) {
    return (
      <div className="scroll ov-wrap">
        <div className="ov-kpis">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={72} r={12} />)}</div>
        <div className="ov-grid"><SkeletonBlock h={320} /><SkeletonBlock h={320} /></div>
      </div>
    );
  }
  const save = (body: unknown) => run(() => patch(`/app/projects/${projectId}`, body), { success: 'Project updated' });
  const h = d.hours;
  const pct = h.budgetedMinutes ? Math.min(100, (h.trackedMinutes / h.budgetedMinutes) * 100) : 0;
  const over = h.budgetedMinutes > 0 && h.eacMinutes > h.budgetedMinutes;
  return (
    <div className="scroll ov-wrap">
      <div className="ov-kpis">
        <div className="card ov-kpi ov-kpi-main">
          <ProgressRing value={d.completion.completedPct} size={52} stroke={5} label="Completion" />
          <div><div className="ov-kpi-label">Completion</div><div className="ov-kpi-sub"><b>{d.completion.done}</b> of {d.completion.total} tasks done</div></div>
        </div>
        <Kpi label="Overdue" value={d.overdue} icon={<CalendarClock size={18} />} color="var(--st-overdue)" soft="var(--st-overdue-soft)" />
        <Kpi label="At risk" value={d.atRisk} icon={<TriangleAlert size={18} />} color="var(--st-blocked)" soft="var(--st-blocked-soft)" />
        <Kpi label="Blocked" value={d.blocked} icon={<Ban size={18} />} color="#8b5cf6" soft="#f1ecfe" />
        <Kpi label="Completed" value={d.completed} icon={<CheckCheck size={18} />} color="var(--st-done)" soft="var(--st-done-soft)" />
      </div>
      <div className="ov-grid">
        <div className="ov-main">
          <Card title="Phase progress" titleSub={`${d.phases.length} phases`} actions={<Button variant="link" onClick={() => nav(`/projects/${projectId}/plan`)}>View project plan</Button>}>
            <div className="ov-phases">
              {d.phases.map((p, i) => (
                <div key={p.phaseId} className="ov-phase" style={{ ['--pc' as string]: phaseColor(i) }}>
                  <div className="ov-phase-top">
                    <span className="ov-phase-name"><i />{p.name}</span>
                    <StatusPill kind={statusKind(p.status)} label={p.status.label} dot />
                    <span className="ov-phase-pct">{Math.round(p.completed)}%</span>
                  </div>
                  <div className="ov-phase-bar"><span className="is-done" style={{ width: `${p.completed}%` }} /><span className="is-prog" style={{ width: `${p.inProgress}%` }} /></div>
                  <div className="ov-phase-dates">{formatShortDate(p.startDate)} – {formatShortDate(p.dueDate)}</div>
                </div>
              ))}
              {d.phases.length === 0 && <p className="muted">No phases yet.</p>}
            </div>
          </Card>
        </div>
        <div className="ov-side">
          <Card title="Project info" titleSub={`Owner: ${d.owner}`} actions={<Button variant="ghost" size="sm" leading={<Settings2 size={14} />} onClick={() => nav(`/projects/${projectId}/settings/general`)}>Settings</Button>}>
            <div className="ov-info">
              <label>Status</label><StatusSelect type="PROJECT" value={d.status.value} onChange={(v) => save({ statusValue: v })} />
              <label>Start date</label><DateInput start={d.startDate} withYear iconSide="right" onChange={(v) => save({ startDate: v.start })} aria-label="Start date" />
              <label>Due date</label><DateInput start={d.dueDate} withYear iconSide="right" onChange={(v) => save({ dueDate: v.start })} aria-label="Due date" />
              <label>ARR ({d.info.currency})</label><TextInput type="number" min={0} value={arr ?? String(d.info.arr ?? '')} onChange={(e) => setArr(e.target.value)} onBlur={() => { if (arr !== null) { save({ annualizedRecurringRevenue: arr === '' ? null : Number(arr) }); setArr(null); } }} aria-label="ARR" />
              <label>Project fee ({d.info.currency})</label><TextInput type="number" min={0} value={fee ?? String(d.info.fee ?? '')} onChange={(e) => setFee(e.target.value)} onBlur={() => { if (fee !== null) { save({ projectFee: fee === '' ? null : Number(fee) }); setFee(null); } }} aria-label="Project fee" />
            </div>
          </Card>
          <Card title="Project hours" titleSub="Tracked against budget">
            <div className="hours-top"><b>{minutesLabel(h.trackedMinutes)}</b><span>of {h.budgetedMinutes ? minutesLabel(h.budgetedMinutes) : '0m'} budgeted</span></div>
            <div className="hours-bar"><span style={{ width: `${pct}%` }} className={pct >= 100 ? 'is-over' : undefined} /><i style={{ left: '50%' }} /><i style={{ left: '80%' }} /></div>
            <div className="hours-ticks"><span style={{ left: '50%' }}>50%</span><span style={{ left: '80%' }}>80%</span></div>
            <div className="hours-grid">
              <div><label>Remaining</label><b>{minutesLabel(h.remainingMinutes)}</b></div>
              <div><label>Allocated</label><b>{h.allocatedMinutes ? minutesLabel(h.allocatedMinutes) : '–'}</b></div>
              <div><label>ETC</label><b>{minutesLabel(h.etcMinutes)}</b></div>
              <div><label>EAC</label><b className={over ? 'is-bad' : undefined}>{minutesLabel(h.eacMinutes)}{over && <TriangleAlert size={13} />}</b></div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
