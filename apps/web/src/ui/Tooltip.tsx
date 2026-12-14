import type { ReactNode } from 'react';
import { cx } from './cx';
import './buttons.css';

/** CSS-driven tooltip: appears on hover and keyboard focus of the wrapped control. */
export function Tooltip({ label, side = 'bottom', children, className }: { label: ReactNode; side?: 'bottom' | 'right' | 'top'; children: ReactNode; className?: string }) {
  return (
    <span className={cx('tt-wrap', className)}>
      {children}
      <span role="tooltip" className={cx('tt', `tt-${side}`)}>{label}</span>
    </span>
  );
}
