import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';
import { phaseColor } from './colors';
import './badges.css';

export type PhaseChipVariant = 'blue' | 'grey' | 'dark' | 'purple' | 'pink' | 'teal';

/** Tinted chip with a dot. Pass `index` (phase position) to get the stable phase colour; `variant` is kept for older call sites. */
export function PhaseChip({ children, variant, index, className }: { children: ReactNode; variant?: PhaseChipVariant; index?: number; className?: string }) {
  const style = index != null ? ({ '--pc': phaseColor(index) } as CSSProperties) : undefined;
  return <span className={cx('phase-chip', index == null && `phase-chip-${variant ?? 'grey'}`, className)} style={style}>{children}</span>;
}
