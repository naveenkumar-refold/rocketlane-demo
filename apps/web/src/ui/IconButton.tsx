import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { Tooltip } from './Tooltip';
import './buttons.css';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: ReactNode;
  /** Accessible name and tooltip text, e.g. "More actions". */
  label: string;
  tooltipSide?: 'bottom' | 'right' | 'top';
  active?: boolean;
  size?: 'sm' | 'md';
  noTooltip?: boolean;
}

export function IconButton({ icon, label, tooltipSide = 'bottom', active, size = 'md', noTooltip, className, type = 'button', ...rest }: IconButtonProps) {
  const btn = (
    <button type={type} aria-label={label} className={cx('icon-btn', `icon-btn-${size}`, active && 'is-active', className)} {...rest}>
      {icon}
    </button>
  );
  return noTooltip ? btn : <Tooltip label={label} side={tooltipSide}>{btn}</Tooltip>;
}
