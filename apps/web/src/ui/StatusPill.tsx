import type { ReactNode } from 'react';
import { StatusIcon, type StatusKind } from './StatusIcon';
import { cx } from './cx';
import './badges.css';

/** Icon + label. `boxed` gives the bordered "Task status" control look used in the task pane. */
export function StatusPill({ kind, label, milestone, boxed, trailing }: { kind: StatusKind; label: ReactNode; milestone?: boolean; boxed?: boolean; trailing?: ReactNode }) {
  return (
    <span className={cx('status-pill', boxed && 'is-boxed')}>
      <StatusIcon kind={kind} milestone={milestone} />
      <span>{label}</span>
      {trailing}
    </span>
  );
}
