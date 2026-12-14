import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { JiraWorkItemSummary } from '@rl/shared';
import { TextInput } from '../../ui/TextInput';
import { useJira } from './rpc';

/** Search a Jira space by key or summary and pick one work item (fixed Epic, link existing Epic, link existing work item). */
export function WorkItemPicker({ spaceKey, types, value, onChange, placeholder, isDisabled }: {
  spaceKey: string;
  /** Only these work types can be picked; others are listed greyed out with a reason. */
  types?: string[];
  value: string | null;
  onChange: (key: string, item: JiraWorkItemSummary) => void;
  placeholder?: string;
  isDisabled?: (item: JiraWorkItemSummary) => string | null;
}) {
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  useEffect(() => { const t = setTimeout(() => setDq(q), 200); return () => clearTimeout(t); }, [q]);
  const res = useJira('searchWorkItems', [spaceKey, dq, undefined], { enabled: Boolean(spaceKey) });
  const items = (res.data ?? []).slice(0, 12);
  return (
    <div className="jr-picker">
      <TextInput value={q} onChange={(e) => setQ(e.target.value)} leading={<Search size={14} />} placeholder={placeholder ?? `Search ${spaceKey} by key or summary`} aria-label="Search work items" />
      <div className="jr-pick-list" role="listbox">
        {res.isLoading && <div className="jr-muted jr-pad">Searching…</div>}
        {res.isSuccess && items.length === 0 && <div className="jr-muted jr-pad">No work items found in {spaceKey}.</div>}
        {items.map((it) => {
          const off = types && !types.includes(it.type) ? `only ${types.join(' / ')} can be picked here (your mapping)` : isDisabled?.(it) ?? null;
          return (
            <button type="button" role="option" aria-selected={value === it.key} key={it.key} disabled={!!off}
              className={`jr-pick${value === it.key ? ' is-on' : ''}${off ? ' is-off' : ''}`} onClick={() => onChange(it.key, it)}>
              <span className={`jr-radio${value === it.key ? ' is-on' : ''}`} />
              <span><b>{it.key}</b> · {it.summary}<span className="jr-sub">{it.type}{it.status ? ` · ${it.status}` : ''}{off ? ` · ${off}` : ''}</span></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
