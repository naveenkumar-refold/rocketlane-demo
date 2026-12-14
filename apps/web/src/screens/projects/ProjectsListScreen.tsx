import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, Columns3, Filter, PanelsTopLeft, Plus, Search, Upload } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { PageHeader } from '../../ui/PageHeader';
import { PhaseChevrons, type ChevronState } from '../../ui/PhaseChevrons';
import { PhaseChip, type PhaseChipVariant } from '../../ui/PhaseChip';
import { ProgressBar } from '../../ui/ProgressBar';
import { StatusIcon } from '../../ui/StatusIcon';
import { Table, type Column } from '../../ui/Table';
import { TextInput } from '../../ui/TextInput';
import { formatShortDate } from '../../ui/DateInput';
import { statusKind, useGet } from '../../data/hooks';
import type { StatusInfo } from '../../data/types';

interface Row {
  projectId: number; name: string; status: StatusInfo; customer: { companyId: number; name: string } | null; logo: { text: string; color: string };
  currentPhases: Array<{ phaseId: number; name: string; index: number }>; progress: { completed: number; inProgress: number; total: number };
  phaseStates: ChevronState[]; startDate?: string; dueDate?: string;
}
const VARIANTS: PhaseChipVariant[] = ['blue', 'grey', 'dark', 'teal', 'purple', 'pink'];

/** Screen 02. */
export function ProjectsListScreen() {
  const nav = useNavigate();
  const q = useGet<{ data: Row[] }>(['projects'], '/app/projects');
  const [search, setSearch] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active'>('all');
  const rows = useMemo(() => (q.data?.data ?? []).filter((r) => (search ? r.name.toLowerCase().includes(search.toLowerCase()) : true)).filter((r) => (statusFilter === 'all' ? true : r.status.category === 'IN_PROGRESS')), [q.data, search, statusFilter]);
  const cols: Column<Row>[] = [
    { key: 'name', header: `Project Name (${rows.length})`, width: 350, render: (r) => <span className="cell-flex"><Avatar name={r.logo.text} size={24} color={r.logo.color} />{r.name}</span> },
    { key: 'status', header: 'Status', width: 194, render: (r) => <span className="cell-flex" style={{ gap: 13 }}><StatusIcon kind={statusKind(r.status, true)} size={19} />{r.status.label}</span> },
    { key: 'phases', header: 'Current phases', width: 195, render: (r) => <span className="cell-flex" style={{ gap: 4 }}>{r.currentPhases.slice(0, 2).map((p) => <PhaseChip key={p.phaseId} variant={VARIANTS[p.index % VARIANTS.length]}>{p.name}</PhaseChip>)}</span> },
    { key: 'progress', header: 'Progress', width: 194, render: (r) => <ProgressBar completed={r.progress.completed} inProgress={r.progress.inProgress} height={15} /> },
    { key: 'chevrons', header: 'Phases', width: 194, render: (r) => <PhaseChevrons phases={r.phaseStates} /> },
    { key: 'due', header: 'Due Date', width: 145, render: (r) => formatShortDate(r.dueDate, !!r.dueDate && r.dueDate.slice(0, 4) !== String(new Date().getFullYear())) || '—' },
  ];
  return (
    <div className="stack">
      <PageHeader icon={<ClipboardCheck size={18} />} title="Projects" />
      <div className="list-toolbar">
        <Button variant="secondary" leading={<PanelsTopLeft size={15} />} onClick={() => setStatusFilter((s) => (s === 'all' ? 'active' : 'all'))}>{statusFilter === 'all' ? 'All projects' : 'Active projects'}</Button>
        <Button variant="secondary" leading={<Filter size={15} fill="currentColor" />}>Filter</Button>
        <span className="toolbar-text">Group by:&nbsp; <b>None</b></span>
        <span className="toolbar-right">
          {search !== null ? <TextInput autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => !search && setSearch(null)} placeholder="Search projects" aria-label="Search projects" /> : <IconButton icon={<Search size={16} />} label="Search" onClick={() => setSearch('')} />}
          <IconButton icon={<Columns3 size={16} />} label="Columns" />
          <IconButton icon={<Upload size={16} />} label="Export" />
          <Button trailing={<Plus size={15} />} onClick={() => nav('/projects/new')}>New project</Button>
        </span>
      </div>
      <div className="list-body">
        <Table columns={cols} rows={rows} rowKey={(r) => r.projectId} gutter={38} rowHeight={46.5} aria-label="Projects" onRowClick={(r) => nav(`/projects/${r.projectId}/overview`)} empty={q.isLoading ? 'Loading…' : 'No projects found'} />
      </div>
    </div>
  );
}
