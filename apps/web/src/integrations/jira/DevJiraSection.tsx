import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/Button';
import { JiraMark } from '../../ui/BrandIcons';
import { Field } from '../../ui/Field';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { useToast } from '../../ui/Toast';
import { api } from '../../api';
import { JiraChip } from './common';
import { ADMIN_HEADERS, useJira } from './rpc';

interface Item { key: string; summary: string; type: string; status: string; assigneeEmail: string | null; parentKey: string | null; dueDate: string | null; labels: string[]; spaceKey: string }
const admin = <T,>(path: string, json?: unknown, method = 'POST') => api<T>(`/__admin/jira${path}`, { method, headers: ADMIN_HEADERS, ...(json !== undefined ? { json } : {}) });

/** Dev panel: drive the fake Jira (simulate Jira-side changes, break things, force a token error, sync now). */
export function DevJiraSection() {
  const toast = useToast();
  const qc = useQueryClient();
  const [space, setSpace] = useState('SCRUM');
  const spaces = useQuery({ queryKey: ['dev-jira-spaces'], queryFn: () => api<{ items: Item[] }>('/__admin/jira/items', { headers: ADMIN_HEADERS }).then((r) => [...new Set(r.items.map((i) => i.spaceKey))]) });
  const items = useQuery({ queryKey: ['dev-jira-items', space], queryFn: () => api<{ items: Item[] }>(`/__admin/jira/items?space=${space}`, { headers: ADMIN_HEADERS }).then((r) => r.items) });
  const hier = useJira('getHierarchy', [space]);
  const types = Object.values(hier.data?.levels ?? {}).flat();
  const statuses = useJira('listStatuses', [space]);
  const [sel, setSel] = useState<string | null>(null);
  const item = items.data?.find((i) => i.key === sel) ?? null;
  const [edit, setEdit] = useState({ status: '', summary: '', assignee: '', due: '', labels: '' });
  const [neu, setNeu] = useState({ type: 'Story', summary: '', parent: '' });
  const [wt, setWt] = useState('');
  const [field, setField] = useState({ name: '', workType: '' });

  const run = async (label: string, fn: () => Promise<unknown>) => {
    try { await fn(); toast.show(label, 'success'); await qc.invalidateQueries(); } catch (e) { toast.show((e as Error).message, 'error'); }
  };
  const pick = (i: Item) => { setSel(i.key); setEdit({ status: i.status, summary: i.summary, assignee: i.assigneeEmail ?? '', due: i.dueDate ?? '', labels: i.labels.join(', ') }); };
  const save = () => item && run(`${item.key} updated in Jira`, () => admin(`/items/${item.key}`, {
    ...(edit.status !== item.status ? { status: edit.status } : {}),
    ...(edit.summary !== item.summary ? { summary: edit.summary } : {}),
    assigneeEmail: edit.assignee.trim() || null, dueDate: edit.due || null, labels: edit.labels.split(',').map((s) => s.trim()).filter(Boolean),
  }));

  return (
    <section className="jr-dev" data-testid="dev-fake-jira">
      <div>
        <div className="jr-dev-h"><JiraMark size={20} /><h2>Fake Jira</h2></div>
        <p className="jr-lead" style={{ margin: '4px 0 0' }}>Simulates things that happen on the Jira side. Changes made here sync back into Rocketlane through the inbound rules. Admin calls send the dev token.</p>
      </div>

      <div className="jr-dev-card">
        <header>Presets</header>
        <div className="jr-dev-body"><div className="jr-dev-row">
          <Button variant="secondary" onClick={() => run('Preset applied: connected, setup 1 mapped', () => admin('/preset/setup1-mapped'))}>Preset: connected, setup 1 mapped</Button>
          <Button variant="secondary" onClick={() => run('Preset applied: connected, setup 2', () => admin('/preset/setup2'))}>Preset: connected, setup 2</Button>
        </div></div>
      </div>

      <div className="jr-dev-card">
        <header>Space and sync<span className="jr-ex">Pick the space the tables below act on</span></header>
        <div className="jr-dev-body"><div className="jr-dev-row">
          <div style={{ width: 200 }}><Select value={space} onChange={(v) => { setSpace(v); setSel(null); }} aria-label="Space" options={(spaces.data?.length ? spaces.data : ['SCRUM', 'COM2', 'SP2MON', 'OPS']).map((s) => ({ value: s, label: s }))} /></div>
          <Button variant="secondary" leading={<RefreshCw size={14} />} onClick={() => run('Synced', () => admin('/sync-now'))}>Sync now</Button>
          <span style={{ flex: 1 }} />
          <Button variant="danger" leading={<KeyRound size={14} />} onClick={() => run('Token error forced: Jira shows the reconnect banner', () => admin('/token-error'))}>Force token error</Button>
        </div></div>
      </div>

      <div className="jr-dev-card">
        <header>Work items in {space}<span className="jr-ex">Click a row to edit it as if the change happened in Jira</span></header>
        <div className="jr-dev-items">
          <table className="jr-tbl">
            <thead><tr><th>Key</th><th>Type</th><th>Summary</th><th>Status</th><th>Assignee</th><th>Parent</th></tr></thead>
            <tbody>
              {(items.data ?? []).map((i) => (
                <tr key={i.key} onClick={() => pick(i)} className={i.key === sel ? 'is-sel' : undefined}>
                  <td><JiraChip>{i.key}</JiraChip></td><td>{i.type}</td><td>{i.summary}</td><td>{i.status}</td><td>{i.assigneeEmail ?? '—'}</td><td className="jr-mono">{i.parentKey ?? '—'}</td>
                </tr>
              ))}
              {items.isSuccess && !items.data?.length && <tr><td colSpan={6} className="jr-muted">No work items in {space}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {item && (
        <div className="jr-dev-card jr-pop-in">
          <header>Edit {item.key}<span className="jr-ex">a change made in Jira</span></header>
          <div className="jr-dev-body">
            <div className="jr-dev-grid">
              <Field label="Status">{(f) => <Select id={f.id} value={edit.status} onChange={(v) => setEdit({ ...edit, status: v })} options={(statuses.data ?? []).map((s) => ({ value: s.name, label: s.name, description: s.category }))} />}</Field>
              <Field label="Summary">{(f) => <TextInput id={f.id} value={edit.summary} onChange={(e) => setEdit({ ...edit, summary: e.target.value })} />}</Field>
              <Field label="Assignee email">{(f) => <TextInput id={f.id} value={edit.assignee} onChange={(e) => setEdit({ ...edit, assignee: e.target.value })} />}</Field>
              <Field label="Due date">{(f) => <TextInput id={f.id} type="date" value={edit.due} onChange={(e) => setEdit({ ...edit, due: e.target.value })} />}</Field>
              <Field label="Labels (comma separated)">{(f) => <TextInput id={f.id} value={edit.labels} onChange={(e) => setEdit({ ...edit, labels: e.target.value })} />}</Field>
            </div>
            <div><Button onClick={save}>Save in Jira</Button></div>
          </div>
        </div>
      )}

      <div className="jr-dev-card">
        <header>Create a Jira-side work item</header>
        <div className="jr-dev-body">
          <div className="jr-dev-grid">
            <Field label="Work type">{(f) => <Select id={f.id} value={neu.type} onChange={(v) => setNeu({ ...neu, type: v })} options={types.map((t) => ({ value: t, label: t }))} />}</Field>
            <Field label="Summary">{(f) => <TextInput id={f.id} value={neu.summary} onChange={(e) => setNeu({ ...neu, summary: e.target.value })} />}</Field>
            <Field label="Parent key (optional)">{(f) => <TextInput id={f.id} value={neu.parent} onChange={(e) => setNeu({ ...neu, parent: e.target.value })} placeholder="SCRUM-12" />}</Field>
          </div>
          <div><Button disabled={!neu.summary.trim()} onClick={() => run('Work item created in Jira', async () => { await admin('/items', { space, type: neu.type, summary: neu.summary, parentKey: neu.parent.trim() || null }); setNeu({ ...neu, summary: '' }); })}>Create in Jira</Button></div>
        </div>
      </div>

      <div className="jr-dev-card">
        <header>Break the space<span className="jr-ex">Work types and required fields</span></header>
        <div className="jr-dev-body">
          <div className="jr-dev-row">
            <div style={{ width: 220 }}><Select value={wt || null} onChange={setWt} placeholder="Work type" options={types.map((t) => ({ value: t, label: t }))} /></div>
            <Button variant="secondary" disabled={!wt} onClick={() => run(`${wt} removed from ${space}`, () => admin(`/spaces/${space}/work-types/${encodeURIComponent(wt)}/remove`))}>Remove work type</Button>
            <Button variant="secondary" disabled={!wt} onClick={() => run(`${wt} restored in ${space}`, () => admin(`/spaces/${space}/work-types/${encodeURIComponent(wt)}/restore`))}>Restore work type</Button>
          </div>
          <div className="jr-dev-row">
            <div style={{ width: 220 }}><TextInput value={field.name} onChange={(e) => setField({ ...field, name: e.target.value })} placeholder="Required field name" aria-label="Required field name" /></div>
            <div style={{ width: 220 }}><Select value={field.workType || null} onChange={(v) => setField({ ...field, workType: v })} placeholder="All work types" options={types.map((t) => ({ value: t, label: t }))} /></div>
            <Button variant="secondary" disabled={!field.name.trim()} onClick={() => run(`Required field “${field.name}” added`, () => admin(`/spaces/${space}/fields`, { name: field.name.trim(), type: 'string', requiredOnCreate: true, ...(field.workType ? { workType: field.workType } : {}) }))}>Add required field</Button>
          </div>
        </div>
      </div>
    </section>
  );
}
