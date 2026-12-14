import { Fragment, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Plus } from 'lucide-react';
import { AvatarGroup } from '../../ui/Avatar';
import { PhaseChip } from '../../ui/PhaseChip';
import { StatusIcon } from '../../ui/StatusIcon';
import { Avatar } from '../../ui/Avatar';
import { formatShortDate } from '../../ui/DateInput';
import { phaseColor } from '../../ui/colors';
import { cx } from '../../ui/cx';
import { statusKind } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { JiraKeyChip } from '../../integrations/jira/JiraKeyChip';
import { KindIcon } from './TaskCard';
import { DueDate, PriorityTag, TaskStatusPill } from './work';
import '../../ui/table.css';
import './work.css';

interface Col { key: string; header: string; width: number; sortable?: boolean; render: (t: TaskRow) => React.ReactNode }
interface Group { key: string; label: string; color: string; rows: TaskRow[]; phaseId: number | null }

/** Task table shared by the project List and All tasks screens. With `groupByPhase`, tasks sit in collapsible phase sections with an inline add row each. */
export function TaskTable({ rows, onOpen, showProject, groupByPhase, phases, onAdd, footer, empty = 'No tasks match this view' }: {
  rows: TaskRow[]; onOpen: (t: TaskRow) => void; showProject?: boolean; groupByPhase?: boolean; /** Phases to always show as sections (so empty ones can take new tasks). */ phases?: Array<{ phaseId: number; name: string; index: number }>; onAdd?: (name: string, phaseId: number | null) => void; footer?: string; empty?: string;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [closed, setClosed] = useState<string[]>([]);
  const [adding, setAdding] = useState<{ group: string; name: string } | null>(null);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const val = (t: TaskRow): string => {
      switch (sort.key) {
        case 'name': return t.name.toLowerCase();
        case 'status': return t.status.label;
        case 'start': return t.startDate ?? '9999';
        case 'due': return t.dueDate ?? '9999';
        case 'priority': return t.priority?.label ?? '';
        case 'project': return t.project.name;
        default: return '';
      }
    };
    return [...rows].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * (sort.dir === 'asc' ? 1 : -1));
  }, [rows, sort]);

  const groups = useMemo<Group[]>(() => {
    if (!groupByPhase) return [{ key: 'all', label: '', color: '', rows: sorted, phaseId: null }];
    const m = new Map<string, Group>();
    for (const p of phases ?? []) m.set(String(p.phaseId), { key: String(p.phaseId), label: p.name, color: phaseColor(p.index), rows: [], phaseId: p.phaseId });
    for (const t of sorted) {
      const k = t.phase ? String(t.phase.phaseId) : 'none';
      if (!m.has(k)) m.set(k, { key: k, label: t.phase?.name ?? 'No phase', color: t.phase ? phaseColor(t.phase.index) : '#9ca3af', rows: [], phaseId: t.phase?.phaseId ?? null });
      m.get(k)!.rows.push(t);
    }
    const order = (g: Group) => (g.phaseId == null ? 999 : (phases?.find((p) => p.phaseId === g.phaseId)?.index ?? sorted.find((t) => t.phase?.phaseId === g.phaseId)?.phase?.index ?? 0));
    return [...m.values()].sort((a, b) => order(a) - order(b));
  }, [sorted, groupByPhase, phases]);

  const cols: Col[] = [
    { key: 'name', header: 'Task', width: showProject ? 280 : 340, sortable: true, render: (t) => (
      <span className="tt-name"><StatusIcon kind={statusKind(t.status)} milestone={t.type === 'MILESTONE'} /><KindIcon kind={t.kind} /><span className="cell-text tt-title">{t.name}</span><JiraKeyChip taskId={t.taskId} projectId={t.project.projectId} type={t.parentId ? 'SUBTASK' : 'TASK'} /></span>
    ) },
    ...(showProject ? [{ key: 'project', header: 'Project', width: 190, sortable: true, render: (t: TaskRow) => <span className="cell-flex"><Avatar name={t.project.customerName || t.project.name} size={20} square /><span className="cell-text">{t.project.name}</span></span> } as Col] : []),
    { key: 'status', header: 'Status', width: 150, sortable: true, render: (t) => <TaskStatusPill status={t.status} milestone={t.type === 'MILESTONE'} /> },
    ...(groupByPhase ? [] : [{ key: 'phase', header: 'Phase', width: 140, render: (t: TaskRow) => (t.phase ? <PhaseChip index={t.phase.index}>{t.phase.name}</PhaseChip> : <span className="tbl-dash">—</span>) } as Col]),
    { key: 'assignee', header: 'Assignee', width: 160, render: (t) => (t.assignees.length === 0 ? <span className="tbl-dash">—</span> : t.assignees.length === 1 ? <span className="cell-flex"><Avatar name={t.assignees[0]!.name} size={22} /><span className="cell-text">{t.assignees[0]!.name}</span></span> : <AvatarGroup people={t.assignees} max={4} size={24} />) },
    { key: 'priority', header: 'Priority', width: 110, sortable: true, render: (t) => <PriorityTag priority={t.priority} /> },
    { key: 'start', header: 'Start', width: 90, sortable: true, render: (t) => formatShortDate(t.startDate) || <span className="tbl-dash">—</span> },
    { key: 'due', header: 'Due', width: 100, sortable: true, render: (t) => <DueDate date={t.dueDate} status={t.status} /> },
  ];
  const total = cols.reduce((s, c) => s + c.width, 0);

  const commit = () => {
    if (!adding) return;
    const n = adding.name.trim();
    const g = groups.find((x) => x.key === adding.group);
    setAdding(null);
    if (n && onAdd) onAdd(n, g?.phaseId ?? null);
  };
  const addRow = (g: Group) => {
    if (!onAdd) return null;
    return (
      <tr className="tt-add">
        <td colSpan={cols.length}>
          {adding?.group === g.key
            ? <input autoFocus className="inline-add" value={adding.name} placeholder="Task name, then Enter" aria-label="New task name" onChange={(e) => setAdding({ group: g.key, name: e.target.value })} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setAdding(null); }} />
            : <button type="button" className="tbl-add-btn" onClick={() => setAdding({ group: g.key, name: '' })}><Plus size={15} /><span>Add new task</span></button>}
        </td>
      </tr>
    );
  };

  return (
    <div className="ttable">
      <div className={cx('tbl')}>
        <div className="tbl-scroll">
          <table style={{ minWidth: total }} aria-label="Tasks">
            <colgroup>{cols.map((c) => <col key={c.key} style={{ width: c.width }} />)}</colgroup>
            <thead>
              <tr>
                {cols.map((c) => {
                  const dir = sort?.key === c.key ? sort.dir : null;
                  return (
                    <th key={c.key} aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      {c.sortable ? (
                        <button type="button" className="tbl-sort" onClick={() => setSort({ key: c.key, dir: dir === 'asc' ? 'desc' : 'asc' })}>{c.header}{dir === 'asc' && <ArrowUp size={12} />}{dir === 'desc' && <ArrowDown size={12} />}</button>
                      ) : c.header}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {!groupByPhase && addRow(groups[0]!)}
              {groups.map((g) => {
                const isClosed = closed.includes(g.key);
                return (
                  <Fragment key={g.key}>
                    {groupByPhase && (
                      <tr className="tt-group">
                        <td colSpan={cols.length}>
                          <button type="button" className={cx('tt-group-btn', isClosed && 'is-closed')} aria-expanded={!isClosed} onClick={() => setClosed((c) => (isClosed ? c.filter((k) => k !== g.key) : [...c, g.key]))}>
                            <ChevronDown size={15} /><span className="tt-group-bar" style={{ background: g.color }} />{g.label}<span className="tt-group-count">{g.rows.length}</span>
                          </button>
                        </td>
                      </tr>
                    )}
                    {!isClosed && g.rows.map((t) => (
                      <tr key={t.taskId} className={cx('is-clickable', t.private && 'is-highlight', t.status.category === 'DONE' && 'tt-done')} onClick={() => onOpen(t)}>
                        {cols.map((c) => <td key={c.key}>{c.render(t)}</td>)}
                      </tr>
                    ))}
                    {groupByPhase && !isClosed && addRow(g)}
                  </Fragment>
                );
              })}
              {rows.length === 0 && !onAdd && <tr className="tbl-empty"><td colSpan={cols.length}>{empty}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="tbl-footer">{footer ?? `${rows.length} ${rows.length === 1 ? 'task' : 'tasks'}`}</div>
      </div>
    </div>
  );
}
