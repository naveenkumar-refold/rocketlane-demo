import type { InputHTMLAttributes, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cx } from './cx';
import './forms.css';

export function Checkbox({ label, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label?: ReactNode }) {
  return (
    <label className={cx('choice', className)}>
      <input type="checkbox" {...rest} />
      <span className="choice-box choice-check" aria-hidden><Check size={12} strokeWidth={3} /></span>
      {label && <span>{label}</span>}
    </label>
  );
}
