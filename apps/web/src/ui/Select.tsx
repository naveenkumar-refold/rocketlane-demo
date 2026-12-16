import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cx } from './cx';
import { useDismiss } from './useDismiss';
import './forms.css';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** Shown as the secondary line of a disabled option, e.g. "Already mapped". */
  disabledReason?: string;
  /** Options sharing a group are listed under a non-selectable header with this name (keep a group's options together). */
  group?: string;
  /** A small tag after the label, e.g. "Required". */
  badge?: string;
}

export interface SelectProps<T extends string = string> {
  value: T | null | undefined;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  invalid?: boolean;
  className?: string;
}

export function Select<T extends string = string>({ value, onChange, options, placeholder = 'Select…', searchable, disabled, invalid, className, ...aria }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const shown = open;
  useDismiss(ref, open, () => setOpen(false));

  const filtered = useMemo(() => options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())), [options, q]);
  const selected = options.find((o) => o.value === value);

  useEffect(() => { if (!shown) setQ(''); }, [shown]);
  useEffect(() => { setActive(0); }, [q]);

  const choose = (o: SelectOption<T>) => {
    if (o.disabled) return;
    onChange(o.value);
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!shown) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(filtered.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const o = filtered[active]; if (o) choose(o); }
  };

  return (
    <div className={cx('select', className)} ref={ref} onKeyDown={onKey}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={shown}
        aria-controls={listId}
        disabled={disabled}
        className={cx('select-trigger', invalid && 'is-invalid')}
        onClick={() => setOpen((o) => !o)}
        {...aria}
      >
        <span className={cx('select-value', !selected && 'is-placeholder')}>
          {selected?.icon}
          {selected ? selected.label : placeholder}
        </span>
        <span className="select-chev"><ChevronDown size={16} /></span>
      </button>
      {shown && (
        <div className="popover select-pop">
          {searchable && (
            <div className="select-search">
              <Search size={14} />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search options" />
            </div>
          )}
          <ul id={listId} role="listbox" className="select-list">
            {filtered.length === 0 && <li className="select-empty">No results</li>}
            {filtered.map((o, i) => [
              o.group && o.group !== filtered[i - 1]?.group && <li key={`group:${o.group}`} role="presentation" className="select-group">{o.group}</li>,
              <li
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                className={cx('select-opt', i === active && 'is-active', o.disabled && 'is-disabled')}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
              >
                {o.icon}
                <span className="select-opt-text">
                  <span>{o.label}{o.badge && <span className="select-opt-badge">{o.badge}</span>}</span>
                  {(o.description || (o.disabled && o.disabledReason)) && <span className="select-opt-desc">{o.disabled && o.disabledReason ? o.disabledReason : o.description}</span>}
                </span>
                {o.value === value && <Check size={14} />}
              </li>,
            ])}
          </ul>
        </div>
      )}
    </div>
  );
}
