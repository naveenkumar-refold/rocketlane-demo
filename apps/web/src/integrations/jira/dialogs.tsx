import { useMemo, useState, useSyncExternalStore } from 'react';
import { Check, Lock } from 'lucide-react';
import type { CreateDialogPrefill, RlObjectType } from '@rl/shared';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Select } from '../../ui/Select';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { SkeletonLines } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { jira, useJira, useJiraRefresh } from './rpc';
import { WorkItemPicker } from './WorkItemPicker';

export type DialogState = { kind: 'create' | 'link' | 'unlink'; type: RlObjectType; id: number; projectId: number; mappedType: string; key?: string } | null;

// A tiny external store so the menu items (plain callbacks) can open dialogs that live in a host mounted once.
let state: DialogState = null;
const subs = new Set<() => void>();
export const openJiraDialog = (s: NonNullable<DialogState>) => { state = s; subs.forEach((f) => f()); };
const closeDialog = () => { state = null; subs.forEach((f) => f()); };
const useDialog = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

const word = (t: RlObjectType) => (t === 'PHASE' ? 'phase' : t === 'SUBTASK' ? 'subtask' : 'task');

export function JiraDialogHost() {
  const d = useDialog();
  if (!d) return null;
  if (d.kind === 'create') return <CreateDialog d={d} />;
  if (d.kind === 'link') return <LinkDialog d={d} />;
  return <UnlinkDialog d={d} />;
}

function CreateDialog({ d }: { d: NonNullable<DialogState> }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const prefill = useJira('prepareCreate', [d.type, d.id]);
  const p = prefill.data;
  if (prefill.isError) {
    return <Modal open onClose={closeDialog} width={620} title={`Create Jira ${d.mappedType}`} actions={<Button onClick={closeDialog}>Close</Button>}><div className="jr-err">{(prefill.error as Error).message}</div></Modal>;
  }
  if (!p) return <Modal open onClose={closeDialog} width={620} title={`Create Jira ${d.mappedType}`}><SkeletonLines lines={4} /></Modal>;
  return <CreateForm d={d} p={p} onDone={async (msg) => { await refresh(); toast.show(msg, 'success'); closeDialog(); }} />;
}

const tag = <span className="jr-fromtag">from field mapping</span>;

function CreateForm({ d, p, onDone }: { d: NonNullable<DialogState>; p: CreateDialogPrefill; onDone: (msg: string) => void }) {
  const [workType, setWorkType] = useState(p.workType);
  const [summary, setSummary] = useState(p.summary);
  const [description, setDescription] = useState(p.description);
  const [assignee, setAssignee] = useState(p.assigneeEmail ?? '');
  const [due, setDue] = useState(p.dueDate ?? '');
  const [extra, setExtra] = useState<Record<string, string>>(() => Object.fromEntries(p.extraFields.map((f) => [f.jiraField, f.value == null ? '' : String(f.value)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const form = { workType, summary, description, assigneeEmail: assignee.trim() || null, dueDate: due || null, extraFields: Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== '')) };
      const st = await jira('createWorkItem', d.type, d.id, form);
      onDone(`${st.link?.key ?? 'Work item'} (${workType}) created and linked. Mapped fields now sync.`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Modal open onClose={closeDialog} width={620} title={`Create Jira ${p.workType}`}
      actions={<><Button variant="secondary" onClick={closeDialog}>Cancel</Button><Button loading={busy} disabled={!summary.trim()} onClick={submit}>Create</Button></>}>
      <div className="jr-form">
        <div className="jr-fillnote"><Check size={14} className="jr-ok" /><span>Filled in from your Jira mapping and field mapping. Change anything before you create.</span></div>
        <Field label="Jira space">{() => <div className="jr-fixed"><Lock size={14} /><span>{p.spaceLabel}</span></div>}</Field>
        <div className="jr-two">
          <Field label={<>Work type <span className="jr-fromtag">from mapping</span></>}>
            {(f) => <Select id={f.id} value={workType} onChange={setWorkType} options={p.workTypeOptions.map((t) => ({ value: t, label: t, description: t === p.workType ? 'From your mapping' : undefined }))} />}
          </Field>
          <Field label={<>Parent <span className="jr-fromtag">from mapping</span></>}>
            {() => p.parent ? <div className="jr-fixed"><span><b>{p.parent.key}</b> · {p.parent.summary} <span className="jr-ex">· {p.parent.type}</span></span></div> : <div className="jr-fixed"><span className="jr-ex">No parent</span></div>}
          </Field>
        </div>
        <Field label={<>Summary {tag}</>} required>{(f) => <TextInput id={f.id} value={summary} onChange={(e) => setSummary(e.target.value)} />}</Field>
        <Field label={<>Description {tag}</>}>{(f) => <TextArea id={f.id} value={description} onChange={(e) => setDescription(e.target.value)} rows={4} />}</Field>
        <div className="jr-two">
          <Field label={<>Assignee {tag}</>} help="Matched by email address.">{(f) => <TextInput id={f.id} value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="name@company.com" />}</Field>
          <Field label={<>Due date {tag}</>}>{(f) => <TextInput id={f.id} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        </div>
        {p.extraFields.map((f) => (
          <Field key={f.jiraField} label={<>{f.label} <span className="jr-fromtag">from field mapping</span></>}>
            {(x) => <TextInput id={x.id} value={extra[f.jiraField] ?? ''} onChange={(e) => setExtra({ ...extra, [f.jiraField]: e.target.value })} />}
          </Field>
        ))}
        <div className="jr-help jr-flush">Other mapped fields sync after it’s created, following your field mapping.</div>
        {error && <div className="jr-err">{error}</div>}
      </div>
    </Modal>
  );
}

function LinkDialog({ d }: { d: NonNullable<DialogState> }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const link = useJira('getProjectLink', [d.projectId]);
  const space = link.data?.spaceKey ?? '';
  const hier = useJira('getHierarchy', [space], { enabled: Boolean(space) });
  const sameLevel = useMemo(() => Object.values(hier.data?.levels ?? {}).find((names) => names.includes(d.mappedType)) ?? [d.mappedType], [hier.data, d.mappedType]);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!pick) return;
    setBusy(true); setError(null);
    try {
      await jira('linkWorkItem', d.type, d.id, pick);
      await refresh(); toast.show(`Linked to ${pick}. Mapped fields now sync.`, 'success'); closeDialog();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Modal open onClose={closeDialog} width={620} title={`Link existing Jira ${d.mappedType}`}
      actions={<><Button variant="secondary" onClick={closeDialog}>Cancel</Button><Button disabled={!pick} loading={busy} onClick={submit}>Link</Button></>}>
      <div className="jr-form">
        {space ? <WorkItemPicker spaceKey={space} types={sameLevel} value={pick} onChange={(k) => { setPick(k); setError(null); }} /> : <SkeletonLines lines={4} />}
        <div className="jr-help jr-flush">Only work items in {space || 'the mapped space'} are listed. After linking, fields sync following your field mapping.</div>
        {error && <div className="jr-err">{error}</div>}
      </div>
    </Modal>
  );
}

function UnlinkDialog({ d }: { d: NonNullable<DialogState> }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await jira('unlinkObject', d.type, d.id); await refresh(); toast.show('Unlinked. Nothing was deleted in Jira.', 'success'); } catch (e) { toast.show((e as Error).message, 'error'); }
    closeDialog();
  };
  return (
    <Modal open onClose={closeDialog} title={`Unlink this ${word(d.type)} from ${d.key ?? 'Jira'}?`}
      actions={<><Button variant="secondary" onClick={closeDialog}>Cancel</Button><Button variant="danger" loading={busy} onClick={go}>Unlink</Button></>}>
      <p style={{ margin: 0 }}>Syncing stops for this {word(d.type)}. Both stay as they are; nothing is deleted in Jira.</p>
    </Modal>
  );
}
