import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRightFromLine, Copy, Diamond, EyeOff, Link2, MoreVertical, Search, StickyNote, Trash2, Plus, Lock, X,
} from 'lucide-react';
import { Accordion } from '../../ui/Accordion';
import { Avatar, AvatarGroup } from '../../ui/Avatar';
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
import { Skeleton, SkeletonLines } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { TextInput } from '../../ui/TextInput';
import { useToast } from '../../ui/Toast';
import { del, patch, post, statusKind, useGet, useLookups, useRun } from '../../data/hooks';
import type { TaskDetail, TaskRow } from '../../data/types';
import { JiraMenuItems, JiraPaneSection } from '../../integrations/jira/slots';
import { usePaneParam } from '../../layouts/usePaneParam';
import { UserPicker } from '../shared/people';
import { DueDate, TaskStatusPill } from '../shared/work';
import './pane-screen.css';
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
    return [
      ...(jiraItems?.length ? [...jiraItems, { type: 'separator' } as MenuEntry] : []),
      { label: t.type === 'MILESTONE' ? 'Convert to task' : 'Convert to milestone', icon: <Diamond size={15} color="#5b5bd6" />, onSelect: () => save({ type: t.type === 'MILESTONE' ? 'TASK' : 'MILESTONE' }, t.type === 'MILESTONE' ? 'Converted to task' : 'Converted to milestone') },
      { label: t.atRisk ? "Remove 'At risk'" : "Mark as 'At risk'", icon: <AlertTriangle size={15} />, onSelect: () => save({ atRisk: !t.atRisk }, t.atRisk ? 'Removed at-risk flag' : 'Marked as at risk') },
      { label: t.isPrivate ? 'Make task public' : 'Mark task as private', icon: <EyeOff size={15} />, onSelect: () => save({ private: !t.isPrivate }, t.isPrivate ? 'Task is now public' : 'Task is now private') },
      { label: 'Move to a phase', icon: <ArrowRightFromLine size={15} />, children: t.phases.map((p) => ({ label: p.name, disabled: p.phaseId === t.phaseId, onSelect: () => save({ phaseId: p.phaseId }, `Moved to ${p.name}`) })) },
      { label: 'Duplicate task', icon: <Copy size={15} />, onSelect: async () => { const d = await run(() => post<TaskDetail>(`/app/tasks/${id}/duplicate`), { success: 'Task duplicated' }); if (d) pane.open('task', d.taskId); } },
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
        breadcrumb={t ? <Breadcrumb items={crumbs} /> : null}
        headerActions={
          <>
            <IconButton icon={<Link2 size={16} />} label="Copy link" onClick={() => { navigator.clipboard?.writeText(`${location.origin}${location.pathname}?task=${id}`); toast.show('Link copied', 'success'); }} />
            <Menu header="More actions" items={menu} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
          </>
        }
        title={t ? <InlineTitle value={t.name} onSave={(name) => save({ name }, 'Task renamed')} label="Task name" /> : <Skeleton w={320} h={24} />}
        summary={t && (
          <>
            <div className="pane-fields">
              <div>
                <span className="pane-field-label">Assign to</span>
                <UserPicker selected={ids} onChange={(next) => save({ assigneeIds: next }, 'Assignees updated')} trigger={() => (
                  <span className="assign-box" aria-label="Assign to">{t.assigneeList.length ? <>{t.assigneeList.slice(0, 3).map((a, i) => <Avatar key={i} name={a.name} size={22} />)}<span className="assign-names">{t.assigneeList.length === 1 ? t.assigneeList[0]!.name : `${t.assigneeList.length} people`}</span></> : <span className="muted">Unassigned</span>}</span>
                )} />
              </div>
              <div><span className="pane-field-label">Due date</span><DateInput range start={t.startDate} end={t.dueDate} onChange={(d) => save({ startDate: d.start, dueDate: d.end }, 'Dates updated')} aria-label="Due date" /></div>
              <div><span className="pane-field-label">Task status</span><StatusSelect type="TASK" value={t.statusInfo.value} milestone={t.type === 'MILESTONE'} onChange={(v) => save({ statusValue: v }, 'Status updated')} /></div>
            </div>
            {(t.isPrivate || t.atRisk || t.type === 'MILESTONE') && (
              <div className="pane-badges">
                {t.type === 'MILESTONE' && <span className="pane-badge is-milestone"><Diamond size={12} />Milestone</span>}
                {t.atRisk && <span className="pane-badge is-risk"><AlertTriangle size={12} />At risk</span>}
                {t.isPrivate && <span className="pane-badge is-private"><Lock size={12} />Private to your team</span>}
              </div>
            )}
          </>
        )}
        tabs={<Tabs items={[{ key: 'info', label: 'Task Info' }, { key: 'extra', label: 'Additional Info' }]} activeKey={tab} onChange={setTab} />}
        conversation={{
          dateLabel: t?.conversation[0] ? formatShortDate(new Date(t.conversation[0].createdAt).toISOString()) : undefined,
          messages: msgs,
          onSend: (text) => run(() => post(`/app/tasks/${id}/conversations`, { body: text })),
        }}
      >
        {!t && <SkeletonLines lines={6} />}
        {t && tab === 'info' && <TaskInfo t={t} id={id} isSub={isSub} save={save} />}
        {t && tab === 'extra' && (
          <div className="addl">
            <div className="addl-search"><span className="addl-search-box"><Search size={14} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search fields" aria-label="Search fields" /></span></div>
            <Accordion title="Default" bare>
              <KeyValueList labelWidth={170} items={[
                { label: 'Created by', value: t.createdByName ? <span className="cell-flex"><Avatar name={t.createdByName} size={20} />{t.createdByName}</span> : '—' },
                { label: 'Created on', value: formatShortDate(new Date(t.createdAt).toISOString()) },
                { label: 'Started on', value: t.startDateActual ? formatShortDate(t.startDateActual) : '—' },
                { label: 'Progress', value: <ProgressControl value={t.progress} onSave={(n) => save({ progress: n }, 'Progress updated')} /> },
                { label: 'Priority', value: <Select className="fc-select" value={t.priority ? String(t.priority.value) : null} onChange={(v) => save({ priorityValue: Number(v) }, 'Priority updated')} placeholder="—" options={(lk.data?.priorities ?? []).map((p) => ({ value: String(p.value), label: p.label }))} aria-label="Priority" /> },
              ]} />
            </Accordion>
            {t.budgetName && <Accordion title="Financial settings" bare><KeyValueList labelWidth={170} items={[{ label: 'Budget', value: <span className="budget-chip">{t.budgetName}</span> }]} /></Accordion>}
            <Accordion title="Effort" bare><KeyValueList labelWidth={170} items={[{ label: 'Effort', value: <EffortControl minutes={t.effortInMinutes ?? null} onSave={(m) => save({ effortInMinutes: m }, 'Effort updated')} /> }]} /></Accordion>
            {sections.map(([name, fields]) => (
              <Accordion key={name} title={name} bare>
                <KeyValueList labelWidth={170} items={fields.map((f) => ({ label: f.label, value: <FieldControl key={`${f.fieldId}:${JSON.stringify(f.value)}`} field={f} onSave={(value) => save({ fields: [{ fieldId: f.fieldId, fieldValue: value }] }, `${f.label} updated`)} /> }))} />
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

function TaskInfo({ t, id, isSub, save }: { t: TaskDetail; id: number; isSub: boolean; save: (b: Record<string, unknown>, success?: string) => unknown }) {
  const run = useRun();
  const pane = usePaneParam();
  const [note, setNote] = useState(Boolean(t.privateNote));
  useEffect(() => setNote(Boolean(t.privateNote)), [id, t.privateNote]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const addRef = useRef(false);
  const createSub = async () => {
    if (addRef.current) return;
    addRef.current = true;
    const n = name.trim(); setAdding(false); setName('');
    if (n) await run(() => post('/app/tasks', { projectId: t.projectId, phaseId: t.phaseId, parentTaskId: id, name: n }), { success: 'Subtask added' });
    addRef.current = false;
  };
  const siblings = useGet<{ data: TaskRow[] }>(['tasks', 'project', String(t.projectId), 'deps'], `/app/tasks?projectId=${t.projectId}`);
  const [depSel, setDepSel] = useState(false);
  return (
    <>
      <Accordion title="Description" bare>
        <RichText className="desc-box" html={t.description} placeholder="Add a description" onSave={(html) => save({ description: html }, 'Description saved')} />
      </Accordion>
      <JiraPaneSection objectType={isSub ? 'SUBTASK' : 'TASK'} objectId={id} projectId={t.projectId} />
      {note && (
        <Accordion title="Private note" bare>
          <RichText className="note-box" html={t.privateNote} placeholder="Notes visible only to your team" onSave={(html) => save({ privateNote: html }, 'Note saved')} />
        </Accordion>
      )}
      {!note && (
        <div className="pane-links">
          <Button variant="ghost" size="sm" leading={<StickyNote size={15} />} onClick={() => setNote(true)}>Add a private note</Button>
        </div>
      )}
      {!isSub && (
        <Accordion title={`Subtasks${t.subtasks.length ? ` (${t.subtasks.length})` : ''}`}>
          <div className="sub-list">
            {t.subtasks.map((s) => (
              <button type="button" key={s.taskId} className="sub-row" onClick={() => pane.open('task', s.taskId)}>
                <StatusIcon kind={statusKind(s.status)} size={16} /><span className="sub-name">{s.name}</span>
                <TaskStatusPill status={s.status} />
                {s.assignees.length > 0 && <AvatarGroup people={s.assignees} max={2} size={20} />}
                <span className="sub-due"><DueDate date={s.dueDate} status={s.status} /></span>
              </button>
            ))}
            {t.subtasks.length === 0 && !adding && <p className="sub-empty">No subtasks yet.</p>}
            {adding ? <input autoFocus className="inline-add" value={name} placeholder="Subtask name, then Enter" aria-label="Subtask name" onChange={(e) => setName(e.target.value)} onBlur={createSub} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { addRef.current = true; setAdding(false); setName(''); } }} />
              : <div className="sub-add"><Button variant="ghost" size="sm" leading={<Plus size={14} />} onClick={() => { addRef.current = false; setAdding(true); }}>Add subtask</Button></div>}
          </div>
        </Accordion>
      )}
      <div style={{ height: 12 }} />
      <Accordion title="Dependencies" defaultOpen={t.dependencyList.length > 0}>
        <div className="sub-list">
          {t.dependencyList.map((d) => (
            <div key={d.taskId} className="sub-row">
              <button type="button" className="dep-open" onClick={() => pane.open('task', d.taskId)}>{d.statusInfo && <StatusIcon kind={statusKind(d.statusInfo)} size={16} />}<span className="sub-name">{d.name}</span></button>
              <IconButton icon={<X size={14} />} label="Remove dependency" onClick={() => run(() => del(`/app/tasks/${id}/dependencies/${d.taskId}`), { success: 'Dependency removed' })} />
            </div>
          ))}
          {t.dependencyList.length === 0 && !depSel && <p className="sub-empty">This task does not depend on other tasks.</p>}
          {depSel
            ? <Select searchable value={null} placeholder="Select a task this one depends on" onChange={async (v) => { setDepSel(false); await run(() => post(`/app/tasks/${id}/dependencies`, { taskId: Number(v) }), { success: 'Dependency added' }); }}
                options={(siblings.data?.data ?? []).filter((x) => x.taskId !== id && !t.dependencyList.some((d) => d.taskId === x.taskId)).map((x) => ({ value: String(x.taskId), label: x.name }))} />
            : <div className="sub-add"><Button variant="ghost" size="sm" leading={<Plus size={14} />} onClick={() => setDepSel(true)}>Add dependency</Button></div>}
        </div>
      </Accordion>
    </>
  );
}
