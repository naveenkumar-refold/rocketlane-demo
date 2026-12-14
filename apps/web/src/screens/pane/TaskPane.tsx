import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRightFromLine, Clock3, ClipboardSignature, Columns2, Copy, Diamond, Eye, EyeOff, Link2, ListOrdered, MoreVertical, Paperclip, Rss, Search, Star, StickyNote, Sun, Trash2, Undo2, X, ListChecks, Info, Plus,
} from 'lucide-react';
import { Accordion } from '../../ui/Accordion';
import { Avatar } from '../../ui/Avatar';
import { Banner } from '../../ui/Banner';
import { Breadcrumb } from '../../ui/Breadcrumb';
import { Button } from '../../ui/Button';
import { Mention } from '../../ui/Conversation';
import { DateInput, formatShortDate } from '../../ui/DateInput';
import { IconButton } from '../../ui/IconButton';
import { KeyValueList } from '../../ui/KeyValueList';
import { Menu, type MenuEntry } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { Select } from '../../ui/Select';
import { SlideOverPane } from '../../ui/SlideOverPane';
import { StatusIcon } from '../../ui/StatusIcon';
import { Tabs } from '../../ui/Tabs';
import { TextInput } from '../../ui/TextInput';
import { useToast } from '../../ui/Toast';
import { del, patch, post, statusKind, useGet, useLookups, useRun } from '../../data/hooks';
import type { TaskDetail, TaskRow } from '../../data/types';
import { JiraMenuItems, JiraPaneSection } from '../../integrations/jira/slots';
import { usePaneParam } from '../../layouts/usePaneParam';
import { UserPicker } from '../shared/people';
import { StatusSelect } from '../shared/status';
import { FieldControl } from './fieldControls';
import { RichText } from './RichText';

const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** Pane title that edits in place and saves on blur / Enter. */
export function InlineTitle({ value, onSave, label = 'Name' }: { value: string; onSave: (v: string) => void; label?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input className="pane-title-input" value={v} aria-label={label} onChange={(e) => setV(e.target.value)}
      onBlur={() => { const n = v.trim(); if (n && n !== value) onSave(n); else setV(value); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(value); (e.target as HTMLInputElement).blur(); } }} />
  );
}

/** Screens 07, 08, 09 and 19: the task / subtask pane. */
export function TaskPane({ id }: { id: number }) {
  const pane = usePaneParam();
  const nav = useNavigate();
  const toast = useToast();
  const run = useRun();
  const lk = useLookups();
  const q = useGet<TaskDetail>(['task', id], `/app/tasks/${id}`);
  const [tab, setTab] = useState('info');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [search, setSearch] = useState('');
  useEffect(() => setTab('info'), [id]);
  const t = q.data;
  const save = (body: Record<string, unknown>, success?: string) => run(() => patch(`/app/tasks/${id}`, body), { success });
  const isSub = t?.parentId != null;

  const menu = (close: () => void): MenuEntry[] => {
    if (!t) return [];
    const jiraItems = t ? JiraMenuItems({ objectType: isSub ? 'SUBTASK' : 'TASK', objectId: id, projectId: t.projectId, close }) : null;
    const soon = (m: string) => () => toast.show(m, 'info');
    return [
      ...(jiraItems?.length ? [...jiraItems, { type: 'separator' } as MenuEntry] : []),
      { label: t.type === 'MILESTONE' ? 'Convert to task' : 'Convert to milestone', icon: <Diamond size={15} color="#0f62fe" />, onSelect: () => save({ type: t.type === 'MILESTONE' ? 'TASK' : 'MILESTONE' }) },
      { label: t.atRisk ? "Remove 'At risk'" : "Mark as 'At risk'", icon: <AlertTriangle size={15} />, onSelect: () => save({ atRisk: !t.atRisk }) },
      { label: t.isPrivate ? 'Make task public' : 'Mark task as private', icon: <EyeOff size={15} />, onSelect: () => save({ private: !t.isPrivate }) },
      { label: 'Move to a phase', icon: <ArrowRightFromLine size={15} />, children: t.phases.map((p) => ({ label: p.name, disabled: p.phaseId === t.phaseId, onSelect: () => save({ phaseId: p.phaseId }, `Moved to ${p.name}`) })) },
      { label: 'Add task to sprint', icon: <Undo2 size={15} />, disabled: true },
      { label: 'Rearrange tasks', icon: <ListOrdered size={15} />, onSelect: soon('Drag tasks in the project plan to rearrange them') },
      { label: 'Request approval', icon: <ClipboardSignature size={15} />, onSelect: soon('Approvals are not part of this mock') },
      { label: 'Duplicate task', icon: <Copy size={15} />, onSelect: async () => { const d = await run(() => post<TaskDetail>(`/app/tasks/${id}/duplicate`), { success: 'Task duplicated' }); if (d) pane.open('task', d.taskId); } },
      { label: 'Add spotlight', icon: <Star size={15} />, onSelect: soon('Spotlight added') },
      { type: 'separator' },
      { label: 'Follow task', icon: <Rss size={15} />, onSelect: soon('You are now following this task') },
      { label: 'Manage followers...', icon: <Rss size={15} />, onSelect: soon('Followers are managed through the API') },
      { type: 'separator' },
      { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onSelect: () => setConfirmDelete(true) },
    ];
  };

  const sections = useMemo(() => {
    const m = new Map<string, TaskDetail['customFields']>();
    for (const f of t?.customFields ?? []) if (f.label.toLowerCase().includes(search.toLowerCase())) (m.get(f.section) ?? m.set(f.section, []).get(f.section)!).push(f);
    return [...m.entries()];
  }, [t, search]);

  const crumbs = t ? [
    { label: t.projectName, to: `/projects/${t.projectId}/overview` },
    ...(t.phaseId != null ? [{ label: t.phases.find((p) => p.phaseId === t.phaseId)?.name ?? 'Phase', onClick: () => pane.open('phase', t.phaseId!) }] : []),
    ...(isSub ? [{ label: t.parentName ?? 'Parent task', onClick: () => pane.open('task', t.parentId!) }] : []),
  ] : [];

  const ids = t?.assigneeList.filter((a) => a.userId != null).map((a) => a.userId!) ?? [];
  const msgs = (t?.conversation ?? []).map((m) => ({ id: m.id, author: m.author.name, time: fmtTime(m.createdAt), body: <MessageBody text={m.body} /> }));

  return (
    <>
      <SlideOverPane
        onClose={pane.close}
        breadcrumb={t ? <Breadcrumb items={crumbs} trailingSlash /> : null}
        headerActions={
          <>
            <IconButton icon={<Sun size={16} />} label={t?.atRisk ? "Remove 'At risk'" : "Mark as 'At risk'"} active={t?.atRisk} onClick={() => t && save({ atRisk: !t.atRisk })} />
            <IconButton icon={<Clock3 size={16} />} label="Activity" onClick={() => toast.show('Activity log is not part of this mock')} />
            <IconButton icon={<Link2 size={16} />} label="Copy link" onClick={() => { navigator.clipboard?.writeText(`${location.origin}${location.pathname}?task=${id}`); toast.show('Link copied', 'success'); }} />
            <Menu header="More actions" items={menu} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
            <IconButton icon={<Columns2 size={16} />} label="Layout" />
          </>
        }
        title={t ? <InlineTitle value={t.name} onSave={(name) => save({ name })} label="Task name" /> : 'Loading…'}
        summary={t && (
          <>
            <div className="pane-fields">
              <div>
                <span className="pane-field-label">Assign to</span>
                <UserPicker selected={ids} onChange={(next) => save({ assigneeIds: next })} trigger={() => (
                  <span className="assign-box" aria-label="Assign to">{t.assigneeList.length ? t.assigneeList.map((a, i) => <Avatar key={i} name={a.name} size={20} />) : <span className="muted">Unassigned</span>}</span>
                )} />
              </div>
              <div><span className="pane-field-label">Due date</span><DateInput range start={t.startDate} end={t.dueDate} onChange={(d) => save({ startDate: d.start, dueDate: d.end })} aria-label="Due date" /></div>
              <div><span className="pane-field-label">Task status</span><StatusSelect type="TASK" value={t.statusInfo.value} milestone={t.type === 'MILESTONE'} onChange={(v) => save({ statusValue: v })} /></div>
            </div>
            {t.isPrivate && <Banner>This task is private to <b>refold</b></Banner>}
          </>
        )}
        tabs={<Tabs items={[{ key: 'info', label: 'Task Info' }, { key: 'extra', label: 'Additional Info' }]} activeKey={tab} onChange={setTab} />}
        conversation={{
          dateLabel: t?.conversation[0] ? formatShortDate(new Date(t.conversation[0].createdAt).toISOString()) : undefined,
          messages: msgs,
          onSend: (text) => run(() => post(`/app/tasks/${id}/conversations`, { body: text })),
        }}
      >
        {t && tab === 'info' && <TaskInfo t={t} id={id} isSub={isSub} save={save} />}
        {t && tab === 'extra' && (
          <div className="addl">
            <div className="addl-search"><span className="addl-search-box"><Search size={14} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search fields" aria-label="Search fields" /></span><IconButton icon={<ListChecks size={16} />} label="Field settings" className="tool-box" /></div>
            <Accordion title="Default" bare>
              <KeyValueList labelWidth={290} items={[
                { label: 'Created by', value: t.createdByName ? <span className="cell-flex"><Avatar name={t.createdByName} size={20} />{t.createdByName}</span> : '—' },
                { label: 'Created on', value: formatShortDate(new Date(t.createdAt).toISOString()) },
                { label: 'Started on', value: t.startDateActual ? formatShortDate(t.startDateActual) : '—' },
                { label: 'Progress', value: <ProgressControl value={t.progress} onSave={(n) => save({ progress: n })} /> },
                { label: 'Priority', value: <Select className="fc-select" value={t.priority ? String(t.priority.value) : null} onChange={(v) => save({ priorityValue: Number(v) })} placeholder="—" options={(lk.data?.priorities ?? []).map((p) => ({ value: String(p.value), label: p.label }))} aria-label="Priority" /> },
              ]} />
            </Accordion>
            <Accordion title="Financial settings" bare><KeyValueList labelWidth={290} items={[{ label: 'Budget', value: t.budgetName ? <span className="budget-chip">{t.budgetName} <X size={12} /></span> : '—' }]} /></Accordion>
            <Accordion title="Effort" bare><KeyValueList labelWidth={290} items={[{ label: 'Effort', value: <EffortControl minutes={t.effortInMinutes ?? null} onSave={(m) => save({ effortInMinutes: m })} /> }]} /></Accordion>
            {sections.map(([name, fields]) => (
              <Accordion key={name} title={name} bare>
                <KeyValueList labelWidth={290} items={fields.map((f) => ({ label: f.label, value: <FieldControl key={`${f.fieldId}:${JSON.stringify(f.value)}`} field={f} onSave={(value) => save({ fields: [{ fieldId: f.fieldId, fieldValue: value }] })} /> }))} />
              </Accordion>
            ))}
          </div>
        )}
      </SlideOverPane>
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete task?" actions={<><Button variant="secondary" onClick={() => setConfirmDelete(false)}>Cancel</Button>
        <Button variant="danger" onClick={async () => { setConfirmDelete(false); const ok = await run(async () => { await del(`/app/tasks/${id}`); return true; }, { success: 'Task deleted' }); if (ok) { if (isSub && t?.parentId) pane.open('task', t.parentId); else { pane.close(); } } }}>Delete</Button></>}>
        This permanently deletes “{t?.name}”{t && t.subtasks.length ? ` and its ${t.subtasks.length} subtask${t.subtasks.length > 1 ? 's' : ''}` : ''}.
      </Modal>
    </>
  );
  void nav;
}

function MessageBody({ text }: { text: string }) {
  // "@Name" and a leading first name of a workspace user get the highlighted mention style.
  const lk = useLookups();
  const first = new Set((lk.data?.users ?? []).map((u) => u.firstName));
  const m = /^(@?)([A-Z][\w-]*)(\s[\s\S]*)?$/.exec(text);
  if (m && (m[1] || first.has(m[2]!))) return <><Mention>{m[2]}</Mention>{m[3]}</>;
  return <>{text}</>;
}

function ProgressControl({ value, onSave }: { value: number; onSave: (n: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <span className="progress-ctl">
      <input type="range" min={0} max={100} step={1} value={v} onChange={(e) => setV(Number(e.target.value))} onMouseUp={() => onSave(v)} onKeyUp={() => onSave(v)} onTouchEnd={() => onSave(v)} aria-label="Progress" style={{ ['--pct' as string]: `${v}%` }} />
      <span className="pct-box"><input type="number" min={0} max={100} value={v} onChange={(e) => setV(Math.max(0, Math.min(100, Number(e.target.value))))} onBlur={() => onSave(v)} aria-label="Progress percent" />%</span>
    </span>
  );
}

function EffortControl({ minutes, onSave }: { minutes: number | null; onSave: (m: number | null) => void }) {
  const [v, setV] = useState(minutes == null ? '' : String(minutes / 60));
  useEffect(() => setV(minutes == null ? '' : String(minutes / 60)), [minutes]);
  return (
    <span className="cell-flex"><TextInput className="fc-input narrow" type="number" min={0} step={0.5} value={v} placeholder="—" onChange={(e) => setV(e.target.value)}
      onBlur={() => { const m = v === '' ? null : Math.round(Number(v) * 60); if (m !== minutes) onSave(m); }} aria-label="Effort in hours" /> <span className="muted">hours</span></span>
  );
}

function TaskInfo({ t, id, isSub, save }: { t: TaskDetail; id: number; isSub: boolean; save: (b: Record<string, unknown>) => unknown }) {
  const run = useRun();
  const pane = usePaneParam();
  const toast = useToast();
  const [note, setNote] = useState(Boolean(t.privateNote));
  useEffect(() => setNote(Boolean(t.privateNote)), [id, t.privateNote]);
  const [adding, setAdding] = useState<{ kind?: string } | null>(null);
  const [name, setName] = useState('');
  const addRef = useRef(false);
  const createSub = async () => {
    if (addRef.current) return;
    addRef.current = true;
    const n = name.trim(); const kind = adding?.kind; setAdding(null); setName('');
    if (n) await run(() => post('/app/tasks', { projectId: t.projectId, phaseId: t.phaseId, parentTaskId: id, name: n, kind }));
    addRef.current = false;
  };
  const siblings = useGet<{ data: TaskRow[] }>(['tasks', 'project', String(t.projectId), 'deps'], `/app/tasks?projectId=${t.projectId}`);
  const [depSel, setDepSel] = useState(false);
  return (
    <>
      <Accordion title="Description" bare>
        <RichText className="desc-box" html={t.description} placeholder="Type task's description" onSave={(html) => save({ description: html })} />
      </Accordion>
      <JiraPaneSection objectType={isSub ? 'SUBTASK' : 'TASK'} objectId={id} projectId={t.projectId} />
      {note && (
        <Accordion title="Private note" bare>
          <RichText className="note-box" html={t.privateNote} placeholder="Notes visible only to your team" onSave={(html) => save({ privateNote: html })} />
        </Accordion>
      )}
      <div className="pane-links">
        {!note && <Button variant="link" leading={<StickyNote size={15} />} onClick={() => setNote(true)}>Add a private note</Button>}
        <Button variant="link" leading={<Paperclip size={15} />} onClick={() => toast.show('Attachments are not supported in the mock')}>Add attachment</Button>
      </div>
      {!isSub && (
        <Accordion title="Subtasks" defaultOpen={t.subtasks.length > 0 || true}>
          <div className="sub-list">
            {t.subtasks.map((s) => (
              <button type="button" key={s.taskId} className="sub-row" onClick={() => pane.open('task', s.taskId)}>
                <StatusIcon kind={statusKind(s.status)} size={16} /><span className="sub-name">{s.name}</span>
                <span className="sub-status">{s.status.label}</span>
                {s.assignees.length > 0 && <span className="avatar-stack">{s.assignees.slice(0, 2).map((a, i) => <Avatar key={i} name={a.name} size={18} />)}</span>}
                <span className="sub-due">{formatShortDate(s.dueDate)}</span>
              </button>
            ))}
            {adding ? <input autoFocus className="inline-add" value={name} placeholder="Subtask name" onChange={(e) => setName(e.target.value)} onBlur={createSub} onKeyDown={(e) => { if (e.key === 'Enter') createSub(); if (e.key === 'Escape') { setAdding(null); setName(''); } }} />
              : <div className="sub-add"><Button variant="link" onClick={() => { addRef.current = false; setAdding({}); }}>Add task</Button><span>or</span><Button variant="link" onClick={() => { addRef.current = false; setAdding({ kind: 'form' }); }}>Add form</Button></div>}
          </div>
        </Accordion>
      )}
      <div style={{ height: 11 }} />
      <Accordion title="Dependencies" info={<Info size={14} />} defaultOpen={t.dependencyList.length > 0}>
        <div className="sub-list">
          {t.dependencyList.map((d) => (
            <div key={d.taskId} className="sub-row">
              <button type="button" className="dep-open" onClick={() => pane.open('task', d.taskId)}>{d.statusInfo && <StatusIcon kind={statusKind(d.statusInfo)} size={16} />}<span className="sub-name">{d.name}</span></button>
              <IconButton icon={<X size={14} />} label="Remove dependency" onClick={() => run(() => del(`/app/tasks/${id}/dependencies/${d.taskId}`))} />
            </div>
          ))}
          {depSel
            ? <Select searchable value={null} placeholder="Select a task this one depends on" onChange={async (v) => { setDepSel(false); await run(() => post(`/app/tasks/${id}/dependencies`, { taskId: Number(v) })); }}
                options={(siblings.data?.data ?? []).filter((x) => x.taskId !== id && !t.dependencyList.some((d) => d.taskId === x.taskId)).map((x) => ({ value: String(x.taskId), label: x.name }))} />
            : <div className="sub-add"><Button variant="link" leading={<Plus size={14} />} onClick={() => setDepSel(true)}>Add dependency</Button></div>}
        </div>
      </Accordion>
    </>
  );
  void Eye;
}
