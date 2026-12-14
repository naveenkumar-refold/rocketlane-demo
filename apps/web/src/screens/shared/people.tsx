import { useRef, useState, type ReactNode } from 'react';
import { Check, Search } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { UserChip } from '../../ui/UserChip';
import { useDismiss } from '../../ui/useDismiss';
import { useLookups } from '../../data/hooks';
import type { Assignee } from '../../data/types';

/** Assignee chips as in the list table: pale green pills; first names only in tight spaces. */
export function AssigneeChips({ people, max = 2 }: { people: Assignee[]; max?: number }) {
  if (people.length === 0) return <span className="tbl-dash">—</span>;
  const shown = people.slice(0, max);
  return (
    <span className="chip-row">
      {shown.map((p, i) => <UserChip key={i} name={p.name} />)}
      {people.length > max && <span className="chip-more">+{people.length - max}</span>}
    </span>
  );
}

export function AvatarStack({ people, size = 22, max = 2 }: { people: Assignee[]; size?: number; max?: number }) {
  if (people.length === 0) return null;
  return (
    <span className="avatar-stack">
      {people.slice(0, max).map((p, i) => <Avatar key={i} name={p.name} size={size} />)}
      {people.length > max && <span className="avatar avatar-more" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>+{people.length - max}</span>}
    </span>
  );
}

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
