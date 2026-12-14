import type { InputHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import './forms.css';

export interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> { label: ReactNode }

export function Radio({ label, className, ...rest }: RadioProps) {
  return (
    <label className={cx('choice', className)}>
      <input type="radio" {...rest} />
      <span className="choice-box choice-radio" aria-hidden />
      <span>{label}</span>
    </label>
  );
}

export interface RadioCardProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'title'> { title: ReactNode; description?: ReactNode; icon?: ReactNode }

/** Bordered selectable card with a radio; the selected card gets a blue border and pale fill. */
export function RadioCard({ title, description, icon, className, ...rest }: RadioCardProps) {
  return (
    <label className={cx('radio-card', rest.checked && 'is-checked', rest.disabled && 'is-disabled', className)}>
      <input type="radio" {...rest} />
      <span className="choice-box choice-radio" aria-hidden />
      {icon}
      <span className="radio-card-text">
        <span className="radio-card-title">{title}</span>
        {description && <span className="radio-card-desc">{description}</span>}
      </span>
    </label>
  );
}
