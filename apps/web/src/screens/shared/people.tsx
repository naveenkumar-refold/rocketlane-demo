import { useRef, useState, type ReactNode } from 'react';
import { Check, Search } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { useDismiss } from '../../ui/useDismiss';
import { useLookups } from '../../data/hooks';
import type { Assignee } from '../../data/types';

/** Popover multi-select of workspace users. `trigger` renders the closed control. */
export function UserPicker({ selected, onChange, trigger, types = ['TEAM_MEMBER', 'PARTNER', 'CUSTOMER'], single }: {
  selected: number[]; onChange: (ids: number[]) => void; trigger: (open: boolean) => ReactNode; types?: string[]; single?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const lk = useLookups();
  const users = (lk.data?.users ?? []).filter((u) => types.includes(u.type) && u.name.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id: number) => {
    if (single) { onChange(selected.includes(id) ? [] : [id]); setOpen(false); return; }
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };
  return (
    <div className="picker" ref={ref}>
      <div role="button" tabIndex={0} className="picker-trigger" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen((o) => !o); }}>{trigger(open)}</div>
      {open && (
        <div className="popover picker-pop">
          <div className="select-search"><Search size={14} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" /></div>
          <ul role="listbox" className="select-list">
            {users.map((u) => (
              <li key={u.userId} role="option" aria-selected={selected.includes(u.userId)} className="select-opt" onClick={() => toggle(u.userId)}>
                <Avatar name={u.name} size={20} />
                <span className="select-opt-text"><span>{u.name}</span><span className="select-opt-desc">{u.email}</span></span>
                {selected.includes(u.userId) && <Check size={14} />}
              </li>
            ))}
            {users.length === 0 && <li className="select-empty">No people found</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
