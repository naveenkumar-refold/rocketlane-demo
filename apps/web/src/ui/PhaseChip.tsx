import type { ReactNode } from 'react';
import { cx } from './cx';
import './badges.css';

export type PhaseChipVariant = 'blue' | 'grey' | 'dark' | 'purple' | 'pink' | 'teal';

export function PhaseChip({ children, variant = 'grey', className }: { children: ReactNode; variant?: PhaseChipVariant; className?: string }) {
  return <span className={cx('phase-chip', `phase-chip-${variant}`, className)}>{children}</span>;
}
