import { Flag } from 'lucide-react';
import { StatusPill } from '../../ui/StatusPill';
import { formatShortDate } from '../../ui/DateInput';
import { cx } from '../../ui/cx';
import { isOverdue, statusKind, todayIso } from '../../data/hooks';
import type { StatusInfo } from '../../data/types';
import './work.css';

/** Whole days from today to an ISO date (negative = past). */
export function daysFromToday(iso: string): number {
  return Math.round((Date.parse(iso.slice(0, 10) + 'T00:00:00Z') - Date.parse(todayIso() + 'T00:00:00Z')) / 86400000);
}

/** "Today", "Tomorrow", "Yesterday" or "14 Dec". */
export function dueLabel(iso: string | null | undefined, withYear = false): string {
  if (!iso) return '';
  const d = daysFromToday(iso);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  return formatShortDate(iso, withYear);
}

/** A due date that turns red when the task is overdue. */
export function DueDate({ date, status, relative }: { date: string | null | undefined; status?: StatusInfo; relative?: boolean }) {
  if (!date) return <span className="tbl-dash">—</span>;
  const late = status ? isOverdue(date, status) : date < todayIso();
  return <span className={cx('due-date', late && 'is-late')}>{relative ? dueLabel(date) : formatShortDate(date)}</span>;
}

export function TaskStatusPill({ status, milestone }: { status: StatusInfo; milestone?: boolean }) {
  return <StatusPill kind={statusKind(status)} label={status.label} milestone={milestone} />;
}

const PRIORITY_COLORS: Record<string, string> = { critical: '#a2191f', high: '#e5484d', medium: '#f59e0b', low: '#16a34a' };

export function PriorityTag({ priority }: { priority: { label: string } | null | undefined }) {
  if (!priority) return <span className="tbl-dash">—</span>;
  const c = PRIORITY_COLORS[priority.label.toLowerCase()] ?? '#64748b';
  return <span className="prio-tag"><Flag size={13} color={c} fill={c} fillOpacity={0.25} />{priority.label}</span>;
}
