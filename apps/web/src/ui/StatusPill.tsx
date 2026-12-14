import type { ReactNode } from 'react';
import { StatusIcon, type StatusKind } from './StatusIcon';
import { cx } from './cx';
import './badges.css';

/**
 * Soft tinted pill coloured by status category (todo, progress, blocked, done, overdue, neutral).
 * `boxed` gives the bordered control look used for the pane's status field. `dot` swaps the glyph for a small dot.
 */
export function StatusPill({ kind, label, milestone, boxed, trailing, dot }: { kind: StatusKind; label: ReactNode; milestone?: boolean; boxed?: boolean; trailing?: ReactNode; dot?: boolean }) {
  return (
    <span className={cx('status-pill', `is-${kind}`, boxed && 'is-boxed')}>
      {dot && !boxed ? <span className="status-dot" aria-hidden /> : <StatusIcon kind={kind} milestone={milestone} size={boxed ? 18 : 14} />}
      <span>{label}</span>
      {trailing}
    </span>
  );
}
