import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import './buttons.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline' | 'success' | 'warning' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leading?: ReactNode;
  trailing?: ReactNode;
  loading?: boolean;
}

export function Button({ variant = 'primary', size = 'md', leading, trailing, loading, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx('btn', `btn-${variant}`, `btn-${size}`, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {leading && <span className="btn-icon">{leading}</span>}
      {children}
      {trailing && <span className="btn-icon">{trailing}</span>}
    </button>
  );
}
