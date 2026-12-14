import { useMemo, useState } from 'react';
import { Dash, Table, type Column, type SortState } from '../../ui/Table';
import { PhaseChip, type PhaseChipVariant } from '../../ui/PhaseChip';
import { StatusIcon } from '../../ui/StatusIcon';
import { formatShortDate } from '../../ui/DateInput';
import { isOverdue, statusKind } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { JiraKeyChip } from '../../integrations/jira/JiraKeyChip';
import { AssigneeChips } from './people';
import { KindIcon } from './TaskCard';

const VARIANTS: PhaseChipVariant[] = ['blue', 'grey', 'dark', 'teal', 'purple', 'pink'];

/** Task table shared by the project List and All tasks screens (screens 06 and 18). */
export function TaskTable({ rows, onOpen, showProject, onAdd, addLabel = 'Add new task', footer }: {
  rows: TaskRow[]; onOpen: (t: TaskRow) => void; showProject?: boolean; onAdd?: (name: string) => void; addLabel?: string; footer?: string;
}) {
  const [sort, setSort] = useState<SortState | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const val = (t: TaskRow): string => {
      switch (sort.key) {
        case 'name': return t.name.toLowerCase();
        case 'status': return t.status.label;
        case 'phase': return t.phase?.name ?? '';
        case 'start': return t.startDate ?? '9999';
        case 'due': return t.dueDate ?? '9999';
        case 'priority': return t.priority?.label ?? '';
        case 'project': return t.project.name;
        default: return '';
      }
    };
    return [...rows].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * (sort.dir === 'asc' ? 1 : -1));
  }, [rows, sort]);

  const cols: Column<TaskRow>[] = [
    { key: 'name', header: 'Task', width: showProject ? 330 : 388, sortable: true, render: (t) => <span className="cell-flex" style={{ gap: 10 }}><StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} /><KindIcon kind={t.kind} /><span className="cell-text">{t.name}</span><JiraKeyChip taskId={t.taskId} projectId={t.project.projectId} type={t.parentId ? 'SUBTASK' : 'TASK'} /></span> },
    ...(showProject ? [{ key: 'project', header: 'Project', width: 220, sortable: true, render: (t: TaskRow) => <PhaseChip variant="purple" className="proj-chip">{t.project.name}</PhaseChip> } as Column<TaskRow>] : []),
    { key: 'status', header: 'Status', width: 156, sortable: true, render: (t) => <span className="cell-flex" style={{ gap: 8 }}><StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} />{t.status.label}</span> },
    { key: 'phase', header: 'Project phase', width: 136, sortable: true, render: (t) => (t.phase ? <PhaseChip variant={VARIANTS[t.phase.index % VARIANTS.length]}>{t.phase.name}</PhaseChip> : <Dash />) },
    { key: 'assignee', header: 'Assignee', width: 164, render: (t) => <AssigneeChips people={t.assignees} /> },
    { key: 'priority', header: 'Priority', width: 136, sortable: true, render: (t) => (t.priority ? t.priority.label : <Dash />) },
    { key: 'start', header: 'Start Date', width: 120, sortable: true, render: (t) => formatShortDate(t.startDate) || <Dash /> },
    { key: 'due', header: 'Due Date', width: 120, sortable: true, render: (t) => (t.dueDate ? <span className={isOverdue(t.dueDate, t.status) ? 'is-overdue-text' : undefined}>{formatShortDate(t.dueDate)}</span> : <Dash />) },
  ];
  return (
    <Table
      columns={cols} rows={sorted} rowKey={(t) => t.taskId} onRowClick={onOpen} highlight={(t) => t.private} gutter={48} rowHeight={39}
      sort={sort} onSortChange={setSort} aria-label="Tasks" footer={footer ?? `${rows.length} tasks`} empty="No tasks match this view"
      addRow={onAdd ? {
        label: addLabel, onClick: () => setAdding(''),
        editor: adding !== null ? <input autoFocus className="inline-add" value={adding} placeholder="Task name" onChange={(e) => setAdding(e.target.value)}
          onBlur={() => { const n = adding.trim(); setAdding(null); if (n) onAdd(n); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setAdding(null); }} /> : undefined,
      } : undefined}
    />
  );
}
