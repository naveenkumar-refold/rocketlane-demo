import { CalendarDays, FileText, ListChecks, Table2, TriangleAlert } from 'lucide-react';
import { StatusIcon } from '../../ui/StatusIcon';
import { AvatarGroup } from '../../ui/Avatar';
import { cx } from '../../ui/cx';
import { isOverdue, statusKind } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { JiraKeyChip } from '../../integrations/jira/JiraKeyChip';
import { dueLabel, PriorityTag } from './work';
import './work.css';

export function KindIcon({ kind }: { kind: string | null }) {
  if (kind === 'form' || kind === 'document') return <FileText size={14} className="kind-icon" />;
  if (kind === 'sheet') return <Table2 size={14} className="kind-icon" />;
  return null;
}

/** Cover for form / sheet tasks: the task's own image when set, otherwise a generated tile. */
export function Cover({ task }: { task: TaskRow }) {
  if (task.coverImage) return <div className="card-cover" style={{ backgroundImage: `url(${task.coverImage})` }} />;
  if (task.kind === 'sheet') return <div className="card-cover cover-sheet" />;
  if (task.kind === 'form') return <div className="card-cover cover-form" />;
  return null;
}

/** Card used by the Project plan board, the status Board and the All tasks card layout. */
export function TaskCard({ task, onOpen, showProject, draggable, onDragStart }: {
  task: TaskRow; onOpen: () => void; /** Kept for older call sites; both variants now look the same. */ variant?: 'plan' | 'board'; showProject?: boolean; draggable?: boolean; onDragStart?: (e: React.DragEvent) => void;
}) {
  const late = isOverdue(task.dueDate, task.status);
  const done = task.status.category === 'DONE';
  return (
    <div className={cx('tcard', task.private && 'is-private', done && 'is-done')} role="button" tabIndex={0} draggable={draggable} onDragStart={onDragStart} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} data-testid="task-card">
      <Cover task={task} />
      <div className="tcard-top">
        <StatusIcon kind={statusKind(task.status)} milestone={task.type === 'MILESTONE'} size={18} />
        <span className="tcard-name"><KindIcon kind={task.kind} /> {task.name}</span>
        <JiraKeyChip taskId={task.taskId} projectId={task.project.projectId} type={task.parentId ? 'SUBTASK' : 'TASK'} />
      </div>
      {showProject && <div className="tcard-proj">{task.project.name}</div>}
      {(task.dueDate || task.priority || task.atRisk) && (
        <div className="tcard-meta">
          {task.dueDate && <span className={cx('tcard-chip', late && 'is-late')}><CalendarDays size={12} />{dueLabel(task.dueDate)}</span>}
          {task.atRisk && <span className="tcard-chip is-risk"><TriangleAlert size={12} />At risk</span>}
          {task.priority && !done && <PriorityTag priority={task.priority} />}
        </div>
      )}
      <div className="tcard-foot">
        {task.assignees.length ? <AvatarGroup people={task.assignees} max={3} size={22} /> : <span className="tcard-unassigned">Unassigned</span>}
        {task.subtaskCount > 0 && <span className="tcard-sub"><ListChecks size={13} />{task.subtaskCount}</span>}
      </div>
    </div>
  );
}
