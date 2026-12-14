import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { cx } from '../../ui/cx';
import './work.css';

export interface ViewChip { key: string; label: string; icon?: ReactNode }

/** Saved-view switcher: a row of pills. Every view maps to a server-side filter. */
export function ViewChips({ views, active, onChange }: { views: ViewChip[]; active: string; onChange: (key: string) => void }) {
  return (
    <div className="view-chips" role="tablist" aria-label="Views">
      {views.map((v) => (
        <button key={v.key} type="button" role="tab" aria-selected={v.key === active} className={cx('view-chip', v.key === active && 'is-active')} onClick={() => onChange(v.key)}>{v.icon}{v.label}</button>
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="search-box">
      <Search size={15} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </label>
  );
}
