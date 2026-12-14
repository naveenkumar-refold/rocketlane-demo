import { ClipboardCheck, Columns3, Filter, Search, Upload, PanelsTopLeft } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { PageHeader } from '../../ui/PageHeader';
import { PhaseChevrons, type ChevronState } from '../../ui/PhaseChevrons';
import { PhaseChip, type PhaseChipVariant } from '../../ui/PhaseChip';
import { ProgressBar } from '../../ui/ProgressBar';
import { StatusIcon, type StatusKind } from '../../ui/StatusIcon';
import { Table, type Column } from '../../ui/Table';
import { Plus } from 'lucide-react';

interface Row { id: number; name: string; color: string; logo?: string; status: 'Proposed' | 'In progress'; phases: Array<[string, PhaseChipVariant]>; done: number; prog: number; chevrons: ChevronState[]; due: string }

const ROWS: Row[] = [
  { id: 1, name: 'Sally Supervisor Opportunity', color: '#f0606d', logo: 'SS', status: 'Proposed', phases: [], done: 0, prog: 0, chevrons: ['todo', 'todo', 'todo', 'todo'], due: '27 Jan 27' },
  { id: 2, name: 'Test Project For Acme 2', color: '#f0606d', logo: 'AC', status: 'Proposed', phases: [], done: 0, prog: 0, chevrons: [], due: '24 Dec' },
  { id: 3, name: 'Test Opportunity', color: '#f0606d', logo: 'AC', status: 'Proposed', phases: [], done: 0, prog: 0, chevrons: [], due: '—' },
  { id: 4, name: '[Sample] Modert 5 week onboarding', color: '#e5253a', logo: 'K', status: 'In progress', phases: [['Implementation & Setup', 'dark'], ['Scoping', 'teal']], done: 28, prog: 12, chevrons: ['done', 'done', 'done', 'done', 'todo', 'todo'], due: '19 Oct' },
  { id: 5, name: '[Sample] Acme 2 week onboarding', color: '#1d5de8', logo: 'A', status: 'In progress', phases: [['Setup and Launch', 'grey'], ['Kickoff', 'blue']], done: 33, prog: 14, chevrons: ['done', 'done', 'done', 'todo'], due: '16 Nov' },
];

const cols: Column<Row>[] = [
  { key: 'name', header: 'Project Name (5)', width: 350, render: (r) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Avatar name={r.logo ?? r.name} size={24} color={r.color} />{r.name}</span> },
  { key: 'status', header: 'Status', width: 194, render: (r) => { const k: StatusKind = r.status === 'Proposed' ? 'neutral' : 'progress'; return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 13 }}><StatusIcon kind={k} size={19} />{r.status}</span>; } },
  { key: 'phases', header: 'Current phases', width: 195, render: (r) => <span style={{ display: 'inline-flex', gap: 4 }}>{r.phases.map(([l, v]) => <PhaseChip key={l} variant={v}>{l}</PhaseChip>)}</span> },
  { key: 'progress', header: 'Progress', width: 194, render: (r) => <ProgressBar completed={r.done} inProgress={r.prog} height={15} /> },
  { key: 'chevrons', header: 'Phases', width: 194, render: (r) => <PhaseChevrons phases={r.chevrons} /> },
  { key: 'due', header: 'Due Date', width: 145, render: (r) => r.due },
];

/** Static reproduction of screenshot 02 (projects list). Stage 3b wires this to live data. */
export function Demo02Projects() {
  return (
    <div className="stack">
      <PageHeader icon={<ClipboardCheck size={18} />} title="Projects" />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 16px 0', height: 48 }}>
        <Button variant="secondary" leading={<PanelsTopLeft size={15} />}>All projects</Button>
        <Button variant="secondary" leading={<Filter size={15} fill="currentColor" />}>Filter</Button>
        <span style={{ marginLeft: 6, fontSize: 14, color: '#444' }}>Group by:&nbsp; <b style={{ color: '#111' }}>None</b></span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconButton icon={<Search size={16} />} label="Search" />
          <IconButton icon={<Columns3 size={16} />} label="Columns" />
          <IconButton icon={<Upload size={16} />} label="Export" />
          <Button trailing={<Plus size={15} />}>New project</Button>
        </span>
      </div>
      <div style={{ padding: '0 16px', display: 'flex', flex: 1, minHeight: 0 }}>
        <Table columns={cols} rows={ROWS} rowKey={(r) => r.id} gutter={38} rowHeight={46.5} aria-label="Projects" />
      </div>
    </div>
  );
}
