import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, CircleDashed, Diamond, MoreVertical, PanelRight, Plus, Settings, Trash2, Workflow } from 'lucide-react';
import { Breadcrumb } from '../../ui/Breadcrumb';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { Tabs } from '../../ui/Tabs';
import { TextInput } from '../../ui/TextInput';
import { Field } from '../../ui/Field';
import { Toggle } from '../../ui/Toggle';
import { del, patch, post, useGet, useRun } from '../../data/hooks';

interface TTask { taskId: number; name: string; description: string; type: string; startOffsetDays: number; durationDays: number; effortMinutes: number | null; private: boolean; parentId: number | null; phaseId: number; placeholders: Array<{ placeholderId: number; name: string }> }
interface TPhase { phaseId: number; name: string; description: string; startOffsetDays: number; durationDays: number; private: boolean; tasks: TTask[] }
interface TDetail { templateId: number; name: string; updatedByName: string; updatedAt: number; phases: TPhase[] }
type Sel = { kind: 'phase' | 'task'; id: number } | null;

const ago = (t: number) => { const d = Math.max(0, Math.round((Date.now() - t) / 86400000)); return d < 1 ? 'today' : d < 30 ? `${d}d ago` : `${Math.round(d / 30)}mo ago`; };
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

/** Screens 16 and 17: template editor with plan rows and a phase/task details panel (local state, not PaneHost). */
export function TemplateEditorScreen() {
  const { templateId = '' } = useParams();
  const nav = useNavigate();
  const run = useRun();
  const q = useGet<TDetail>(['template', templateId], `/app/templates/${templateId}`);
  const [sel, setSel] = useState<Sel>(null);
  const [closed, setClosed] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState<number | 'phase' | null>(null);
  const [newName, setNewName] = useState('');
  const [mode, setMode] = useState('list');
  const [panel, setPanel] = useState(true);
  const [rename, setRename] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Sel>(null);
  const t = q.data;
  useEffect(() => { if (t && !sel && t.phases[0]) setSel({ kind: 'phase', id: t.phases[0].phaseId }); }, [t, sel]);
  if (!t) return <div className="page-pad muted">Loading…</div>;
  const base = `/app/templates/${t.templateId}`;
  const addTask = async (phaseId: number) => { const n = newName.trim(); setAdding(null); setNewName(''); if (n) await run(() => post(`${base}/tasks`, { phaseId, name: n })); };
  const addPhase = async () => { const n = newName.trim(); setAdding(null); setNewName(''); if (n) await run(() => post(`${base}/phases`, { name: n })); };
  const selPhase = sel?.kind === 'phase' ? t.phases.find((p) => p.phaseId === sel.id) : undefined;
  const selTask = sel?.kind === 'task' ? t.phases.flatMap((p) => p.tasks).find((x) => x.taskId === sel.id) : undefined;
  const selTaskPhase = selTask ? t.phases.find((p) => p.phaseId === selTask.phaseId) : undefined;
  const doDelete = async () => {
    const c = confirm!; setConfirm(null);
    if (await run(() => del(c.kind === 'phase' ? `/app/template-phases/${c.id}` : `/app/template-tasks/${c.id}`), { success: 'Deleted' })) setSel(null);
  };
  const rowMenu = (s: NonNullable<Sel>, label: string, onRename: () => void) => (
    <Menu items={[{ label: 'Rename', onSelect: onRename }, { label: 'Delete', danger: true, icon: <Trash2 size={14} />, onSelect: () => setConfirm(s) }]} trigger={(p) => <IconButton icon={<MoreVertical size={15} />} label={`Actions for ${label}`} {...p} />} />
  );
  const addInput = (onDone: () => void, placeholder: string) => (
    <input className="tpl-add-input" autoFocus value={newName} placeholder={placeholder} onChange={(e) => setNewName(e.target.value)} onBlur={onDone} onKeyDown={(e) => { if (e.key === 'Enter') onDone(); if (e.key === 'Escape') { setNewName(''); setAdding(null); } }} />
  );
  return (
    <div className="te">
      <header className="te-head">
        <div>
          <Breadcrumb items={[{ label: 'Templates', to: '/templates' }, { label: 'Project templates', to: '/templates/project' }]} />
          <h1 onClick={() => setRename(t.name)}>{t.name}</h1>
        </div>
        <div className="te-saved">Last saved by {t.updatedByName}, {ago(t.updatedAt)} <IconButton icon={<Settings size={16} />} label="Template settings" onClick={() => setRename(t.name)} /> <Button variant="secondary" disabled onClick={() => undefined}>Save</Button></div>
      </header>
      <Tabs variant="page" activeKey="project" items={[{ key: 'project', label: 'Project', icon: <Workflow size={15} /> }, { key: 'spaces', label: 'Spaces', disabled: true }, { key: 'alloc', label: 'Allocations', disabled: true }]} />
      <div className="te-body">
        <div className="te-left">
          <div className="te-tools">
            <Tabs variant="plain" activeKey={mode} onChange={setMode} items={[{ key: 'list', label: 'List' }, { key: 'timeline', label: 'Timeline' }, { key: 'dynamic', label: 'Dynamic' }]} />
            <IconButton icon={<PanelRight size={16} />} label="Toggle details panel" onClick={() => setPanel((p) => !p)} className="te-toggle" />
          </div>
          {mode !== 'list' ? <div className="muted te-empty">The {mode} view is not available in this mock. Use List.</div> : (
            <table className="te-table">
              <thead><tr><th>Name</th><th>Start day</th><th>Duration</th><th>Assignee</th><th>Effort</th></tr></thead>
              <tbody>
                {t.phases.map((p) => {
                  const open = !closed.has(p.phaseId);
                  return [
                    <tr key={`p${p.phaseId}`} className={sel?.kind === 'phase' && sel.id === p.phaseId ? 'te-phase is-sel' : 'te-phase'} onClick={() => setSel({ kind: 'phase', id: p.phaseId })}>
                      <td><span className="te-name"><button type="button" aria-label={open ? 'Collapse' : 'Expand'} onClick={(e) => { e.stopPropagation(); setClosed((s) => { const n = new Set(s); if (n.has(p.phaseId)) n.delete(p.phaseId); else n.add(p.phaseId); return n; }); }}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button><CircleDashed size={16} color="#4c7ff0" /><b>{p.name}</b><span className="te-act">{rowMenu({ kind: 'phase', id: p.phaseId }, p.name, () => { setSel({ kind: 'phase', id: p.phaseId }); })}</span></span></td>
                      <td className="muted">{p.startOffsetDays + 1}d</td><td className="muted">{p.durationDays}d</td><td /><td />
                    </tr>,
                    ...(open ? [
                      ...p.tasks.map((x) => (
                        <tr key={`t${x.taskId}`} className={`${x.private ? 'is-private ' : ''}${sel?.kind === 'task' && sel.id === x.taskId ? 'is-sel' : ''}`} onClick={() => setSel({ kind: 'task', id: x.taskId })}>
                          <td><span className="te-name te-indent">{x.type === 'MILESTONE' ? <Diamond size={15} color="#4c7ff0" /> : <CircleDashed size={16} color="#4c7ff0" />}<span>{x.name}</span><span className="te-act">{rowMenu({ kind: 'task', id: x.taskId }, x.name, () => setSel({ kind: 'task', id: x.taskId }))}</span></span></td>
                          <td>{x.startOffsetDays + 1}d</td><td>{x.durationDays}d</td>
                          <td><span className="ph-stack">{x.placeholders.slice(0, 2).map((a) => <span key={a.placeholderId} className="ph-chip">{initials(a.name)}</span>)}{x.placeholders.length > 2 && <span className="ph-more">+{x.placeholders.length - 2}</span>}</span></td>
                          <td>{x.effortMinutes ? `${Math.round(x.effortMinutes / 60)}h` : '—'}</td>
                        </tr>
                      )),
                      <tr key={`a${p.phaseId}`} className="te-addrow"><td colSpan={5}>{adding === p.phaseId ? addInput(() => addTask(p.phaseId), 'Task name') : <button type="button" className="btn-link-inline" onClick={() => { setAdding(p.phaseId); setNewName(''); }}><Plus size={13} /> Add new task</button>}</td></tr>,
                    ] : []),
                  ];
                })}
                <tr className="te-addrow"><td colSpan={5}>{adding === 'phase' ? addInput(addPhase, 'Phase name') : <button type="button" className="btn-link-inline" onClick={() => { setAdding('phase'); setNewName(''); }}><Plus size={13} /> Add phase</button>}</td></tr>
              </tbody>
            </table>
          )}
        </div>
        {panel && (
          <aside className="te-right">
            {selPhase && <PhaseDetails key={selPhase.phaseId} phase={selPhase} onDelete={() => setConfirm({ kind: 'phase', id: selPhase.phaseId })} />}
            {selTask && selTaskPhase && <TaskDetails key={selTask.taskId} task={selTask} phase={selTaskPhase} onOpenPhase={() => setSel({ kind: 'phase', id: selTaskPhase.phaseId })} onDelete={() => setConfirm({ kind: 'task', id: selTask.taskId })} />}
            {!selPhase && !selTask && <div className="muted te-empty">Select a phase or task to see its details.</div>}
          </aside>
        )}
      </div>
      <Modal open={rename !== null} onClose={() => setRename(null)} title="Rename template" actions={<><Button variant="secondary" onClick={() => setRename(null)}>Cancel</Button><Button disabled={!rename?.trim()} onClick={async () => { const n = rename!; setRename(null); await run(() => patch(base, { name: n })); }}>Save</Button></>}>
        <Field label="Template name" required>{(f) => <TextInput id={f.id} value={rename ?? ''} onChange={(e) => setRename(e.target.value)} autoFocus />}</Field>
        <div style={{ marginTop: 16 }}><Button variant="secondary" onClick={async () => { if (await run(() => del(base), { success: 'Template deleted' })) nav('/templates/project'); }}>Delete template</Button></div>
      </Modal>
      <Modal open={confirm !== null} onClose={() => setConfirm(null)} title={`Delete ${confirm?.kind ?? ''}?`} actions={<><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button><Button variant="danger" onClick={doDelete}>Delete</Button></>}>
        {confirm?.kind === 'phase' ? 'The phase and all its tasks will be removed from the template.' : 'The task and its subtasks will be removed from the template.'}
      </Modal>
    </div>
  );
}

function Detail({ crumbs, tabs, title, onTitle, onDelete, children, private: priv, onPrivate }: { crumbs: Array<{ label: string; onClick?: () => void }>; tabs: string; title: string; onTitle: (v: string) => void; onDelete: () => void; children: React.ReactNode; private?: boolean; onPrivate?: (v: boolean) => void }) {
  const [name, setName] = useState(title);
  return (
    <>
      <div className="te-crumb"><Breadcrumb items={crumbs} /></div>
      <Tabs variant="compact" activeKey="d" items={[{ key: 'd', label: tabs }, { key: 'a', label: 'Automations', disabled: true }, { key: 'k', label: 'Key events', disabled: true }]} />
      <div className="te-card">
        <div className="te-titlebar">
          <CircleDashed size={18} color="#4c7ff0" />
          <input value={name} aria-label="Name" onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== title ? onTitle(name.trim()) : setName(title)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          <Menu items={[...(onPrivate ? [{ label: priv ? 'Make public' : 'Make private', onSelect: () => onPrivate(!priv) }] : []), { label: 'Delete', danger: true, onSelect: onDelete }]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
        </div>
        {children}
      </div>
    </>
  );
}

function NumberField({ label, value, onSave, suffix }: { label: string; value: number; onSave: (n: number) => void; suffix?: string }) {
  const [v, setV] = useState(String(value));
  return <Field label={label}>{(f) => <div className="num-wrap"><TextInput id={f.id} type="number" min={0} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { const n = Number(v); if (Number.isFinite(n) && n >= 0 && n !== value) onSave(n); else setV(String(value)); }} />{suffix && <span className="muted">{suffix}</span>}</div>}</Field>;
}

function PhaseDetails({ phase, onDelete }: { phase: TPhase; onDelete: () => void }) {
  const run = useRun();
  const [desc, setDesc] = useState(phase.description);
  const save = (b: Record<string, unknown>) => run(() => patch(`/app/template-phases/${phase.phaseId}`, b));
  return (
    <Detail crumbs={[{ label: phase.name }]} tabs="Phase details" title={phase.name} onTitle={(name) => save({ name })} onDelete={onDelete} private={phase.private} onPrivate={(v) => save({ private: v })}>
      <div className="te-sec"><h4>Phase Info</h4>
        <div className="form-row"><NumberField label="Start day" value={phase.startOffsetDays + 1} suffix="day" onSave={(n) => save({ startOffsetDays: Math.max(0, n - 1) })} /><NumberField label="Duration" value={phase.durationDays} suffix="days" onSave={(n) => save({ durationDays: n })} /></div>
        <Field label="Description">{(f) => <textarea id={f.id} className="te-text" rows={4} value={desc} placeholder="Type phase description" onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== phase.description && save({ description: desc })} />}</Field>
        <label className="toggle-line"><Toggle checked={phase.private} onChange={(v) => save({ private: v })} label="Private phase" /><b>Private phase</b></label>
      </div>
    </Detail>
  );
}

function TaskDetails({ task, phase, onOpenPhase, onDelete }: { task: TTask; phase: TPhase; onOpenPhase: () => void; onDelete: () => void }) {
  const run = useRun();
  const [desc, setDesc] = useState(task.description);
  const save = (b: Record<string, unknown>) => run(() => patch(`/app/template-tasks/${task.taskId}`, b));
  return (
    <Detail crumbs={[{ label: phase.name, onClick: onOpenPhase }, { label: task.name }]} tabs="Task details" title={task.name} onTitle={(name) => save({ name })} onDelete={onDelete} private={task.private} onPrivate={(v) => save({ private: v })}>
      <div className="te-assigned"><div><small>Assigned to</small><span className="ph-stack">{task.placeholders.length ? task.placeholders.map((a) => <span key={a.placeholderId} className="ph-chip" title={a.name}>{initials(a.name)}</span>) : <span className="muted">Unassigned</span>}</span></div></div>
      <div className="te-sec"><h4>Task Info</h4>
        <div className="form-row"><NumberField label="Start day" value={task.startOffsetDays + 1} suffix="day" onSave={(n) => save({ startOffsetDays: Math.max(0, n - 1) })} /><NumberField label="Duration" value={task.durationDays} suffix="days" onSave={(n) => save({ durationDays: n })} /></div>
        <label className="toggle-line"><Toggle checked={task.type === 'MILESTONE'} onChange={(v) => save({ type: v ? 'MILESTONE' : 'TASK' })} label="Milestone" /><b>Milestone</b></label>
        <Field label="Description">{(f) => <textarea id={f.id} className="te-text" rows={5} value={desc} placeholder="Type task's description" onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== task.description && save({ description: desc })} />}</Field>
      </div>
    </Detail>
  );
}
