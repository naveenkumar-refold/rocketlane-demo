import { useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { cx } from './cx';
import { useDismiss } from './useDismiss';
import './forms.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "25 Sep" / "25 Sep 2026" from an ISO date (yyyy-mm-dd). */
export function formatShortDate(iso?: string | null, withYear = false): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

export interface DateInputProps {
  /** ISO start date. */
  start?: string | null;
  /** ISO end date; when `range` is set the value reads "25 Sep - 02 Oct". */
  end?: string | null;
  range?: boolean;
  onChange?: (next: { start: string | null; end: string | null }) => void;
  placeholder?: string;
  withYear?: boolean;
  disabled?: boolean;
  /** Icon on the left (pane) or right (forms). */
  iconSide?: 'left' | 'right';
  className?: string;
  'aria-label'?: string;
}

export function DateInput({ start, end, range, onChange, placeholder = 'Select date', withYear, disabled, iconSide = 'left', className, ...aria }: DateInputProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const text = range ? [formatShortDate(start), formatShortDate(end)].filter(Boolean).join(' - ') : formatShortDate(start, withYear);
  const icon = <CalendarDays size={15} className="date-icon" />;
  return (
    <div className={cx('date-input', className)} ref={ref}>
      <button type="button" className="date-trigger" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} {...aria}>
        {iconSide === 'left' && icon}
        <span className={cx('date-text', !text && 'is-placeholder')}>{text || placeholder}</span>
        {iconSide === 'right' && icon}
      </button>
      {open && (
        <div className="popover date-pop" role="dialog" aria-label="Choose date">
          <label>{range ? 'Start' : 'Date'}<input type="date" value={start ?? ''} onChange={(e) => onChange?.({ start: e.target.value || null, end: end ?? null })} /></label>
          {range && <label>Due<input type="date" value={end ?? ''} onChange={(e) => onChange?.({ start: start ?? null, end: e.target.value || null })} /></label>}
        </div>
      )}
    </div>
  );
}
