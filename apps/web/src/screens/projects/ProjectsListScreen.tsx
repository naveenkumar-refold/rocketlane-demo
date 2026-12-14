import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, FolderKanban, LayoutGrid, Plus, Rows3 } from 'lucide-react';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { EmptyState } from '../../ui/EmptyState';
import { PageHeader } from '../../ui/PageHeader';
import { PhaseChip } from '../../ui/PhaseChip';
import { ProgressBar, ProgressRing } from '../../ui/ProgressBar';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { SkeletonBlock } from '../../ui/Skeleton';
import { StatusPill } from '../../ui/StatusPill';
import { Table, type Column } from '../../ui/Table';
import { formatShortDate } from '../../ui/DateInput';
import { isOverdue, statusKind, useGet, useLookups } from '../../data/hooks';
import { SearchBox, ViewChips } from '../shared/ViewChips';
import { ProjectAvatar, ProjectJiraKey, ProjectTeam, PhaseSteps, type ProjectRow } from './projectBits';
import '../shared/work.css';
import './projects.css';

const dueText = (r: ProjectRow) => (r.dueDate ? formatShortDate(r.dueDate, r.dueDate.slice(0, 4) !== String(new Date().getFullYear())) : '—');

/** Projects: searchable, filterable table or card grid. */
export function ProjectsListScreen() {
  const nav = useNavigate();
  const q = useGet<{ data: ProjectRow[] }>(['projects'], '/app/projects');
  const lk = useLookups();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [layout, setLayout] = useState<'table' | 'cards'>('table');
  const all = q.data?.data ?? [];
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return all.filter((r) => (status === 'all' || String(r.status.value) === status) && (!s || `${r.name} ${r.customer?.name ?? ''}`.toLowerCase().includes(s)));
  }, [all, search, status]);
  const open = (r: ProjectRow) => nav(`/projects/${r.projectId}/overview`);
  const counts = (v: string) => all.filter((r) => String(r.status.value) === v).length;
  const chips = [{ key: 'all', label: `All ${all.length}` }, ...(lk.data?.statuses.PROJECT ?? []).filter((s) => counts(String(s.value)) > 0).map((s) => ({ key: String(s.value), label: `${s.label} ${counts(String(s.value))}` }))];

  const cols: Column<ProjectRow>[] = [
    { key: 'name', header: 'Project', width: 220, render: (r) => (
      <span className="pj-name"><ProjectAvatar p={r} size={34} /><span className="pj-name-text"><b>{r.name}</b><small>{r.customer?.name ?? 'No customer'}</small></span></span>
    ) },
    { key: 'status', header: 'Status', width: 125, render: (r) => <StatusPill kind={statusKind(r.status, true)} label={r.status.label} dot /> },
    { key: 'phase', header: 'Current phase', width: 170, render: (r) => (r.currentPhases[0] ? <span className="cell-flex pj-phase"><PhaseChip className="pj-phase-chip" index={r.currentPhases[0].index}>{r.currentPhases[0].name}</PhaseChip>{r.currentPhases.length > 1 && <span className="muted">+{r.currentPhases.length - 1}</span>}</span> : <span className="tbl-dash">—</span>) },
    { key: 'progress', header: 'Progress', width: 120, render: (r) => <span className="pj-prog"><ProgressBar completed={r.progress.completed} inProgress={r.progress.inProgress} height={6} /><span>{Math.round(r.progress.completed)}%</span></span> },
    { key: 'phases', header: 'Phases', width: 90, render: (r) => <PhaseSteps states={r.phaseStates} /> },
    { key: 'due', header: 'Due', width: 110, render: (r) => <span className={isOverdue(r.dueDate, r.status) ? 'due-date is-late' : 'due-date'}>{dueText(r)}</span> },
    { key: 'team', header: 'Team', width: 100, render: (r) => <ProjectTeam projectId={r.projectId} /> },
    { key: 'jira', header: 'Jira', width: 130, render: (r) => <ProjectJiraKey projectId={r.projectId} /> },
  ];

  return (
    <div className="stack">
      <PageHeader icon={<FolderKanban size={18} />} title="Projects" subtitle="Every customer project and where it stands." actions={<Button leading={<Plus size={15} />} onClick={() => nav('/projects/new')}>New project</Button>} />
      <div className="work-page at-top">
        <div className="work-tools">
          <ViewChips views={chips} active={status} onChange={setStatus} />
          <span className="grow" />
          <SearchBox value={search} onChange={setSearch} placeholder="Search projects" />
          <SegmentedControl value={layout} onChange={setLayout} aria-label="Layout" options={[{ value: 'table', label: 'Table', icon: <Rows3 size={14} /> }, { value: 'cards', label: 'Cards', icon: <LayoutGrid size={14} /> }]} />
        </div>
        {q.isLoading ? <SkeletonBlock h={320} />
          : rows.length === 0 ? <div className="page-empty"><EmptyState icon={<Briefcase />} title={all.length ? 'No projects match' : 'No projects yet'} text={all.length ? 'Try another status or clear the search.' : 'Create your first project to start planning work.'} action={all.length ? undefined : <Button leading={<Plus size={15} />} onClick={() => nav('/projects/new')}>New project</Button>} /></div>
          : layout === 'table' ? <Table columns={cols} rows={rows} rowKey={(r) => r.projectId} rowHeight={56} aria-label="Projects" onRowClick={open} footer={`${rows.length} ${rows.length === 1 ? 'project' : 'projects'}`} />
          : (
            <div className="pj-grid">
              {rows.map((r) => (
                <div key={r.projectId} className="card card-interactive pj-card" role="button" tabIndex={0} onClick={() => open(r)} onKeyDown={(e) => { if (e.key === 'Enter') open(r); }}>
                  <div className="pj-card-top"><ProjectAvatar p={r} size={40} /><div className="pj-name-text"><b>{r.name}</b><small>{r.customer?.name ?? 'No customer'}</small></div><ProgressRing value={r.progress.completed} size={40} label={`${r.name} completion`} /></div>
                  <div className="pj-card-mid"><StatusPill kind={statusKind(r.status, true)} label={r.status.label} dot />{r.currentPhases[0] && <PhaseChip className="pj-phase-chip" index={r.currentPhases[0].index}>{r.currentPhases[0].name}</PhaseChip>}<ProjectJiraKey projectId={r.projectId} /></div>
                  <PhaseSteps states={r.phaseStates} />
                  <div className="pj-card-foot"><span className={isOverdue(r.dueDate, r.status) ? 'due-date is-late' : 'due-date'}>Due {dueText(r)}</span><ProjectTeam projectId={r.projectId} /></div>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  );
}
void Card;
