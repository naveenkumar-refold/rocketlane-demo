import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, CircleDashed, Diamond, MoreVertical, PanelRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { Breadcrumb } from '../../ui/Breadcrumb';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { Skeleton } from '../../ui/Skeleton';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { initialsOf } from '../../ui/Avatar';
import { avatarColor, phaseColor } from '../../ui/colors';
import { del, patch, post, useGet, useRun } from '../../data/hooks';
import { relTime } from '../settings/webhooks/api';
import '../settings/webhooks/webhooks.css';
import './templates.css';

interface TTask { taskId: number; name: string; description: string; type: string; startOffsetDays: number; durationDays: number; effortMinutes: number | null; private: boolean; parentId: number | null; phaseId: number; placeholders: Array<{ placeholderId: number; name: string }> }
interface TPhase { phaseId: number; name: string; description: string; startOffsetDays: number; durationDays: number; private: boolean; tasks: TTask[] }
interface TDetail { templateId: number; name: string; updatedByName: string; updatedAt: number; phases: TPhase[] }
type Sel = { kind: 'phase' | 'task'; id: number } | null;

const Chips = ({ list }: { list: TTask['placeholders'] }) => (
  <span className="ted-stack">
    {list.slice(0, 3).map((a) => <span key={a.placeholderId} className="ted-chip" title={a.name} style={{ background: avatarColor(a.name) }}>{initialsOf(a.name)}</span>)}
    {list.length > 3 && <span className="ted-chip ted-more">+{list.length - 3}</span>}
  </span>
);

/** Template editor: phase-coloured sections with task rows, and a details pane for the selection. */
export function TemplateEditorScreen() {
  const { templateId = '' } = useParams();
  const nav = useNavigate();
  const run = useRun();
  const q = useGet<TDetail>(['template', templateId], `/app/templates/${templateId}`);
  const [sel, setSel] = useState<Sel>(null);
  const [closed, setClosed] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState<number | 'phase' | null>(null);
  const [newName, setNewName] = useState('');
  const [panel, setPanel] = useState(true);
  const [rename, setRename] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Sel>(null);
  const [delTemplate, setDelTemplate] = useState(false);
  const t = q.data;
  useEffect(() => { if (t && !sel && t.phases[0]) setSel({ kind: 'phase', id: t.phases[0].phaseId }); }, [t, sel]);
  if (!t) return <div className="scroll page-pad"><Skeleton h={28} w={260} /><div style={{ height: 16 }} /><Skeleton h={200} r={12} /></div>;
  const base = `/app/templates/${t.templateId}`;
  const addTask = async (phaseId: number) => { const n = newName.trim(); setAdding(null); setNewName(''); if (n) await run(() => post(`${base}/tasks`, { phaseId, name: n }), { success: 'Task added' }); };
  const addPhase = async () => { const n = newName.trim(); setAdding(null); setNewName(''); if (n) await run(() => post(`${base}/phases`, { name: n }), { success: 'Phase added' }); };
  const selPhase = sel?.kind === 'phase' ? t.phases.find((p) => p.phaseId === sel.id) : undefined;
  const selTask = sel?.kind === 'task' ? t.phases.flatMap((p) => p.tasks).find((x) => x.taskId === sel.id) : undefined;
  const selTaskPhase = selTask ? t.phases.find((p) => p.phaseId === selTask.phaseId) : undefined;
  const doDelete = async () => {
    const c = confirm!; setConfirm(null);
    if (await run(() => del(c.kind === 'phase' ? `/app/template-phases/${c.id}` : `/app/template-tasks/${c.id}`), { success: c.kind === 'phase' ? 'Phase deleted' : 'Task deleted' })) setSel(null);
  };
  const rowMenu = (s: NonNullable<Sel>, label: string) => (
    <Menu items={[{ label: 'Delete', danger: true, icon: <Trash2 size={14} />, onSelect: () => setConfirm(s) }]} trigger={(p) => <IconButton icon={<MoreVertical size={15} />} label={`Actions for ${label}`} {...p} />} />
  );
  const addInput = (onDone: () => void, placeholder: string) => (
    <input className="ted-add-input" autoFocus value={newName} placeholder={placeholder} onChange={(e) => setNewName(e.target.value)} onBlur={onDone} onKeyDown={(e) => { if (e.key === 'Enter') onDone(); if (e.key === 'Escape') { setNewName(''); setAdding(null); } }} />
  );
  return (
    <div className="ted">
      <header className="ted-head">
        <div>
          <Breadcrumb items={[{ label: 'Templates', to: '/templates' }]} />
          <h1>{t.name}</h1>
          <div className="ted-saved">Last saved by {t.updatedByName}, {relTime(t.updatedAt)}</div>
        </div>
        <div className="wh-row">
          <Menu items={[{ label: 'Rename template', icon: <Pencil size={14} />, onSelect: () => setRename(t.name) }, { label: 'Delete template', icon: <Trash2 size={14} />, danger: true, onSelect: () => setDelTemplate(true) }]}
            trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="Template actions" {...p} />} />
          <IconButton icon={<PanelRight size={16} />} label="Toggle details panel" active={panel} onClick={() => setPanel((p) => !p)} />
        </div>
      </header>
      <div className="ted-body">
        <div className="ted-left">
          {t.phases.length === 0 && <EmptyState icon={<CircleDashed />} title="No phases yet" text="Add the first phase of this plan." action={<Button leading={<Plus size={15} />} onClick={() => { setAdding('phase'); setNewName(''); }}>Add phase</Button>} />}
          {t.phases.map((p, i) => {
            const open = !closed.has(p.phaseId);
            const color = phaseColor(i);
            return (
              <section key={p.phaseId} className="card ted-phase" style={{ ['--pc' as string]: color }}>
                <div className={sel?.kind === 'phase' && sel.id === p.phaseId ? 'ted-phase-head is-sel' : 'ted-phase-head'} onClick={() => setSel({ kind: 'phase', id: p.phaseId })}>
                  <button type="button" aria-label={open ? 'Collapse' : 'Expand'} className="ted-caret" onClick={(e) => { e.stopPropagation(); setClosed((s) => { const n = new Set(s); if (n.has(p.phaseId)) n.delete(p.phaseId); else n.add(p.phaseId); return n; }); }}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                  <span className="ted-pill"><span className="ted-dot" />{p.name}</span>
                  <span className="ted-meta">Day {p.startOffsetDays + 1} · {p.durationDays}d · {p.tasks.length} {p.tasks.length === 1 ? 'task' : 'tasks'}</span>
                  <span className="ted-act" onClick={(e) => e.stopPropagation()}>{rowMenu({ kind: 'phase', id: p.phaseId }, p.name)}</span>
                </div>
                {open && (
                  <div className="ted-rows">
                    {p.tasks.map((x) => (
                      <div key={x.taskId} className={`ted-row${sel?.kind === 'task' && sel.id === x.taskId ? ' is-sel' : ''}${x.private ? ' is-private' : ''}`} onClick={() => setSel({ kind: 'task', id: x.taskId })}>
                        {x.type === 'MILESTONE' ? <Diamond size={15} color="var(--pc)" /> : <CircleDashed size={16} color="var(--pc)" />}
                        <span className="ted-task-name">{x.name}</span>
                        <span className="ted-cell">Day {x.startOffsetDays + 1}</span>
                        <span className="ted-cell">{x.durationDays}d</span>
                        <span className="ted-cell ted-assign"><Chips list={x.placeholders} /></span>
                        <span className="ted-cell">{x.effortMinutes ? `${Math.round(x.effortMinutes / 60)}h` : ''}</span>
                        <span className="ted-act" onClick={(e) => e.stopPropagation()}>{rowMenu({ kind: 'task', id: x.taskId }, x.name)}</span>
                      </div>
                    ))}
                    <div className="ted-addrow">{adding === p.phaseId ? addInput(() => addTask(p.phaseId), 'Task name') : <button type="button" className="ted-add" onClick={() => { setAdding(p.phaseId); setNewName(''); }}><Plus size={14} />Add task</button>}</div>
                  </div>
                )}
              </section>
            );
          })}
          {t.phases.length > 0 && <div className="ted-addphase">{adding === 'phase' ? addInput(addPhase, 'Phase name') : <Button variant="secondary" leading={<Plus size={14} />} onClick={() => { setAdding('phase'); setNewName(''); }}>Add phase</Button>}</div>}
          {t.phases.length === 0 && adding === 'phase' && <div className="ted-addphase">{addInput(addPhase, 'Phase name')}</div>}
        </div>
        {panel && (
          <aside className="ted-right">
            {selPhase && <PhaseDetails key={selPhase.phaseId} phase={selPhase} color={phaseColor(t.phases.indexOf(selPhase))} onDelete={() => setConfirm({ kind: 'phase', id: selPhase.phaseId })} />}
            {selTask && selTaskPhase && <TaskDetails key={selTask.taskId} task={selTask} phase={selTaskPhase} color={phaseColor(t.phases.indexOf(selTaskPhase))} onOpenPhase={() => setSel({ kind: 'phase', id: selTaskPhase.phaseId })} onDelete={() => setConfirm({ kind: 'task', id: selTask.taskId })} />}
            {!selPhase && !selTask && <div className="wh-muted" style={{ padding: 20 }}>Select a phase or task to see its details.</div>}
          </aside>
        )}
      </div>
      <Modal open={rename !== null} onClose={() => setRename(null)} title="Rename template" actions={<><Button variant="secondary" onClick={() => setRename(null)}>Cancel</Button><Button disabled={!rename?.trim()} onClick={async () => { const n = rename!; setRename(null); await run(() => patch(base, { name: n }), { success: 'Template renamed' }); }}>Save</Button></>}>
        <Field label="Template name" required>{(f) => <TextInput id={f.id} value={rename ?? ''} onChange={(e) => setRename(e.target.value)} autoFocus />}</Field>
      </Modal>
      <Modal open={delTemplate} onClose={() => setDelTemplate(false)} title="Delete template?" actions={<><Button variant="secondary" onClick={() => setDelTemplate(false)}>Cancel</Button><Button variant="danger" onClick={async () => { setDelTemplate(false); if (await run(() => del(base), { success: 'Template deleted' })) nav('/templates'); }}>Delete</Button></>}>
        “{t.name}” and all its phases and tasks will be removed.
      </Modal>
      <Modal open={confirm !== null} onClose={() => setConfirm(null)} title={`Delete ${confirm?.kind ?? ''}?`} actions={<><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" onClick={doDelete}>Delete</Button></>}>
        {confirm?.kind === 'phase' ? 'The phase and all its tasks will be removed from the template.' : 'The task and its subtasks will be removed from the template.'}
      </Modal>
    </div>
  );
}

function Detail({ crumbs, color, kind, title, onTitle, onDelete, children, private: priv, onPrivate }: { crumbs: Array<{ label: string; onClick?: () => void }>; color: string; kind: string; title: string; onTitle: (v: string) => void; onDelete: () => void; children: React.ReactNode; private?: boolean; onPrivate?: (v: boolean) => void }) {
  const [name, setName] = useState(title);
  return (
    <>
      <div className="ted-crumb"><Breadcrumb items={crumbs} /></div>
      <div className="ted-titlebar" style={{ ['--pc' as string]: color }}>
        <span className="ted-kind">{kind}</span>
        <input value={name} aria-label="Name" onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== title ? onTitle(name.trim()) : setName(title)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <Menu items={[...(onPrivate ? [{ label: priv ? 'Make public' : 'Make private', onSelect: () => onPrivate(!priv) }] : []), { label: 'Delete', danger: true, onSelect: onDelete }]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
      </div>
      {children}
    </>
  );
}

function NumberField({ label, value, onSave, suffix }: { label: string; value: number; onSave: (n: number) => void; suffix?: string }) {
  const [v, setV] = useState(String(value));
  return <Field label={label}>{(f) => <div className="ted-num"><TextInput id={f.id} type="number" min={0} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { const n = Number(v); if (Number.isFinite(n) && n >= 0 && n !== value) onSave(n); else setV(String(value)); }} />{suffix && <span className="wh-muted">{suffix}</span>}</div>}</Field>;
}

function PhaseDetails({ phase, color, onDelete }: { phase: TPhase; color: string; onDelete: () => void }) {
  const run = useRun();
  const [desc, setDesc] = useState(phase.description);
  const save = (b: Record<string, unknown>) => run(() => patch(`/app/template-phases/${phase.phaseId}`, b), { success: 'Phase updated' });
  return (
    <Detail crumbs={[{ label: phase.name }]} color={color} kind="Phase" title={phase.name} onTitle={(name) => save({ name })} onDelete={onDelete} private={phase.private} onPrivate={(v) => save({ private: v })}>
      <div className="ted-sec">
        <div className="ted-two"><NumberField label="Start day" value={phase.startOffsetDays + 1} suffix="day" onSave={(n) => save({ startOffsetDays: Math.max(0, n - 1) })} /><NumberField label="Duration (days)" value={phase.durationDays} onSave={(n) => save({ durationDays: n })} /></div>
        <Field label="Description">{(f) => <textarea id={f.id} className="ted-text" rows={4} value={desc} placeholder="Describe this phase" onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== phase.description && save({ description: desc })} />}</Field>
        <label className="wh-row" style={{ gap: 10 }}><Toggle checked={phase.private} onChange={(v) => save({ private: v })} label="Private phase" /><b>Private phase</b></label>
      </div>
    </Detail>
  );
}

function TaskDetails({ task, phase, color, onOpenPhase, onDelete }: { task: TTask; phase: TPhase; color: string; onOpenPhase: () => void; onDelete: () => void }) {
  const run = useRun();
  const [desc, setDesc] = useState(task.description);
  const save = (b: Record<string, unknown>) => run(() => patch(`/app/template-tasks/${task.taskId}`, b), { success: 'Task updated' });
  return (
    <Detail crumbs={[{ label: phase.name, onClick: onOpenPhase }, { label: task.name }]} color={color} kind={task.type === 'MILESTONE' ? 'Milestone' : 'Task'} title={task.name} onTitle={(name) => save({ name })} onDelete={onDelete} private={task.private} onPrivate={(v) => save({ private: v })}>
      <div className="ted-sec">
        <div className="wh-sec"><h4>Assigned to</h4>{task.placeholders.length ? <div className="ted-people">{task.placeholders.map((a) => <span key={a.placeholderId} className="ted-person"><span className="ted-chip" style={{ background: avatarColor(a.name) }}>{initialsOf(a.name)}</span>{a.name}</span>)}</div> : <span className="wh-muted">Unassigned</span>}</div>
        <div className="ted-two"><NumberField label="Start day" value={task.startOffsetDays + 1} suffix="day" onSave={(n) => save({ startOffsetDays: Math.max(0, n - 1) })} /><NumberField label="Duration (days)" value={task.durationDays} onSave={(n) => save({ durationDays: n })} /></div>
        <label className="wh-row" style={{ gap: 10 }}><Toggle checked={task.type === 'MILESTONE'} onChange={(v) => save({ type: v ? 'MILESTONE' : 'TASK' })} label="Milestone" /><b>Milestone</b></label>
        <Field label="Description">{(f) => <textarea id={f.id} className="ted-text" rows={5} value={desc} placeholder="Describe this task" onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== task.description && save({ description: desc })} />}</Field>
      </div>
    </Detail>
  );
}
