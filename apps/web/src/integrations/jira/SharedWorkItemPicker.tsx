import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import type { JiraWorkItemSearch } from '@rl/shared';
import { api } from '../../api';
import { TextInput } from '../../ui/TextInput';

/**
 * Picks one Jira work item of a work type with the Refold "Search Jira Work Items" workflow (GET /app/refold/jira/work-items), which
 * searches the saved Jira space. Typing is debounced (300 ms); the item's id is what gets saved, its label is what is shown.
 */
export function SharedWorkItemPicker({ workTypeId, typeName, value, onChange, disabled, emptyText }: {
  workTypeId: string; typeName: string; value: string; onChange: (id: string) => void; disabled?: boolean;
  /** Shown while nothing is chosen. */ emptyText?: string;
}) {
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const res = useQuery({
    queryKey: ['refold', 'jira-work-items', workTypeId, dq], retry: false, staleTime: 30_000, enabled: !disabled,
    queryFn: () => api<JiraWorkItemSearch>(`/app/refold/jira/work-items?${new URLSearchParams({ work_type_id: workTypeId, ...(dq ? { query: dq } : {}) })}`),
  });
  // The label of the chosen item, once a search has shown it (the saved value is only an id).
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    if (res.data?.items.length) setLabels((l) => ({ ...l, ...Object.fromEntries(res.data.items.map((i) => [i.id, i.label])) }));
  }, [res.data]);
  const items = res.data?.items ?? [];

  return (
    <div className="jr-picker jr-shared-picker" data-testid="jira-shared-item-picker">
      <p className="jr-shared-chosen" data-testid="jira-shared-item-chosen">
        {value ? <>Chosen: <b>{labels[value] ?? `Work item ${value}`}</b></> : <span className="jr-err">{emptyText ?? `Choose the ${typeName} all projects share.`}</span>}
      </p>
      <TextInput value={q} onChange={(e) => setQ(e.target.value)} leading={<Search size={14} />} disabled={disabled}
        placeholder={`Search ${typeName} by key or summary`} aria-label={`Search ${typeName} work items`} />
      <div className="jr-pick-list" role="listbox" aria-label={`${typeName} work items`}>
        {res.isLoading && <div className="jr-muted jr-pad">Searching…</div>}
        {res.isError && <div className="jr-err jr-pad">Could not search Jira. {(res.error as Error).message}</div>}
        {res.isSuccess && items.length === 0 && <div className="jr-muted jr-pad">No {typeName} found{dq ? ` for “${dq}”` : ''}.</div>}
        {items.map((it) => (
          <button type="button" role="option" aria-selected={value === it.id} key={it.id} disabled={disabled}
            className={`jr-pick${value === it.id ? ' is-on' : ''}`} onClick={() => onChange(it.id)}>
            <span className={`jr-radio${value === it.id ? ' is-on' : ''}`} />
            <span><b>{it.key}</b> · {it.summary}{it.work_type && <span className="jr-sub">{it.work_type}</span>}</span>
          </button>
        ))}
        {res.data?.has_more && <div className="jr-muted jr-pad" data-testid="jira-shared-item-more">Showing the 50 most recently updated. Refine the search to find others.</div>}
      </div>
    </div>
  );
}
