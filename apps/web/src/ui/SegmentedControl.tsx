import type { ReactNode } from 'react';
import { cx } from './cx';
import './forms.css';

export interface SegmentedOption<T extends string = string> { value: T; label: ReactNode; icon?: ReactNode; ariaLabel?: string }

/** Grey track with a white active pill (Structure / Field mapping / Sync rules). */
export function SegmentedControl<T extends string>({ value, onChange, options, 'aria-label': ariaLabel }: { value: T; onChange: (v: T) => void; options: SegmentedOption<T>[]; 'aria-label'?: string }) {
  return (
    <div className="segmented" role="tablist" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} aria-label={o.ariaLabel} className={cx('segmented-item', o.value === value && 'is-active')} onClick={() => onChange(o.value)}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
