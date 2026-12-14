import { cx } from './cx';
import './forms.css';

export interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  id?: string;
  'aria-describedby'?: string;
}

/** Switch. Off = grey track, knob left; on = blue track. */
export function Toggle({ checked, onChange, label, disabled, size = 'md', ...rest }: ToggleProps) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={cx('toggle', `toggle-${size}`, checked && 'is-on')} onClick={() => onChange(!checked)} {...rest}>
      <span className="toggle-knob" />
    </button>
  );
}
