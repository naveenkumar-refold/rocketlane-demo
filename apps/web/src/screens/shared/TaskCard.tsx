import { FileText, Table2, UserCircle2 } from 'lucide-react';
import { StatusIcon } from '../../ui/StatusIcon';
import { formatShortDate } from '../../ui/DateInput';
import { isOverdue, statusKind } from '../../data/hooks';
import type { TaskRow } from '../../data/types';
import { JiraKeyChip } from '../../integrations/jira/JiraKeyChip';
import { AvatarStack } from './people';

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

/** Card used by the Project plan board and the status Board. */
export function TaskCard({ task, onOpen, variant = 'plan', draggable, onDragStart }: {
  task: TaskRow; onOpen: () => void; variant?: 'plan' | 'board'; draggable?: boolean; onDragStart?: (e: React.DragEvent) => void;
}) {
  const overdue = isOverdue(task.dueDate, task.status);
  const compact = variant === 'plan' && task.status.category === 'DONE' && !task.kind && task.assignees.length === 0 || (variant === 'plan' && task.status.category === 'DONE' && !task.coverImage && !task.kind);
  const due = <span className={overdue ? 'card-due is-overdue' : 'card-due'}>{formatShortDate(task.dueDate)}</span>;
  if (variant === 'board') {
    return (
      <div className={task.private ? 'tcard is-private board' : 'tcard board'} role="button" tabIndex={0} draggable={draggable} onDragStart={onDragStart} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}>
        <StatusIcon kind={statusKind(task.status)} milestone={task.type === 'MILESTONE'} />
        <div className="tcard-text"><div className="tcard-name"><KindIcon kind={task.kind} />{task.name}<JiraKeyChip taskId={task.taskId} projectId={task.project.projectId} /></div><div className="tcard-proj">{task.project.name}</div>
          <div className="tcard-foot"><AvatarStack people={task.assignees} size={20} />{due}<span className="tcard-cust"><span className="avatar" style={{ width: 20, height: 20, fontSize: 9, background: '#1d5de8' }}>{task.project.customerName.slice(0, 1)}</span></span></div></div>
      </div>
    );
  }
  return (
    <div className={task.private ? 'tcard is-private' : 'tcard'} role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}>
      <Cover task={task} />
      <div className={compact ? 'tcard-row compact' : 'tcard-row'}>
        <StatusIcon kind={statusKind(task.status)} milestone={task.type === 'MILESTONE'} />
        <span className="tcard-name"><KindIcon kind={task.kind} />{task.name}<JiraKeyChip taskId={task.taskId} projectId={task.project.projectId} /></span>
      </div>
      {!compact && (
        <>
          <div className="tcard-due-row">{due}</div>
          <div className="tcard-foot">
            {task.assignees.length ? <AvatarStack people={task.assignees} size={22} /> : <UserCircle2 size={20} color="#2a6df4" strokeWidth={1.5} />}
            <span className="tcard-cust"><span className="avatar" style={{ width: 20, height: 20, fontSize: 9, background: '#1d5de8' }}>{task.project.customerName.slice(0, 1)}</span></span>
          </div>
          {task.kind === 'form' && <div className="tcard-resp">No responses</div>}
        </>
      )}
    </div>
  );
}
