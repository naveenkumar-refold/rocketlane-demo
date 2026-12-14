import { useState, type ReactNode } from 'react';
import { AlignLeft, CalendarDays, CircleDot, GripVertical, Hash, ListChecks, Lock, MoreVertical, NotebookText, Pencil, Plus, Star, ToggleLeft, Trash2, Type, User, Users, X } from 'lucide-react';
import { Button } from '../../ui/Button';
import { Drawer } from '../../ui/Drawer';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { del, patch, post, useGet, useRun } from '../../data/hooks';
import './webhooks/webhooks.css';
import './fields.css';

interface FieldRow { fieldId: number; label: string; description: string | null; type: string; native: boolean; enabled: boolean; section: string; options: Array<{ value: number; label: string; color: string | null }> }
interface FieldsResponse { sections: string[]; data: FieldRow[] }

const TYPES: Record<string, { label: string; icon: ReactNode; tone: string }> = {
  TEXT: { label: 'Text', icon: <Type size={14} />, tone: '#6366f1' },
  MULTI_LINE_TEXT: { label: 'Multi-line text', icon: <AlignLeft size={14} />, tone: '#6366f1' },
  YES_OR_NO: { label: 'Yes or no', icon: <ToggleLeft size={14} />, tone: '#10b981' },
  DATE: { label: 'Date', icon: <CalendarDays size={14} />, tone: '#0ea5e9' },
  SINGLE_CHOICE: { label: 'Single choice', icon: <CircleDot size={14} />, tone: '#ec4899' },
  MULTIPLE_CHOICE: { label: 'Multiple choice', icon: <ListChecks size={14} />, tone: '#ec4899' },
  SINGLE_USER: { label: 'Single user', icon: <User size={14} />, tone: '#f59e0b' },
  MULTIPLE_USER: { label: 'Multiple users', icon: <Users size={14} />, tone: '#f59e0b' },
  NUMBER: { label: 'Number', icon: <Hash size={14} />, tone: '#8b5cf6' },
  NOTE: { label: 'Note', icon: <NotebookText size={14} />, tone: '#64748b' },
  RATING: { label: 'Rating', icon: <Star size={14} />, tone: '#f59e0b' },
};
const COLOR_HEX: Record<string, string> = { BLUE: '#3b82f6', GREEN: '#16a34a', YELLOW: '#eab308', PURPLE: '#8b5cf6', MAGENTA: '#ec4899', TEAL: '#14b8a6', CYAN: '#06b6d4', ORANGE: '#f97316', RED: '#e5484d', GRAY: '#9ca3af' };
const COLORS = Object.keys(COLOR_HEX);
const sectionTitle = (obj: 'PROJECT' | 'TASK', s: string) => (s === 'Native' ? `${obj === 'TASK' ? 'Task' : 'Project'} native fields` : s === 'Custom fields' ? `${obj === 'TASK' ? 'Task' : 'Project'} custom fields` : s);
const isChoice = (t: string) => t === 'SINGLE_CHOICE' || t === 'MULTIPLE_CHOICE';

/** Native + custom fields by section: working Enabled toggles, New field / New section, drag a custom field into another section. */
export function FieldsScreen({ objectType }: { objectType: 'PROJECT' | 'TASK' }) {
  const noun = objectType === 'TASK' ? 'Task' : 'Project';
  const q = useGet<FieldsResponse>(['fields', objectType], `/app/fields?objectType=${objectType}`);
  const run = useRun();
  const [drawer, setDrawer] = useState<{ edit?: FieldRow } | null>(null);
  const [sectionModal, setSectionModal] = useState(false);
  const [sectionName, setSectionName] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [overSec, setOverSec] = useState<string | null>(null);
  const [remove, setRemove] = useState<FieldRow | null>(null);
  const rows = q.data?.data ?? [];
  const sections = q.data?.sections ?? [];
  const types = objectType === 'TASK' ? Object.keys(TYPES).filter((t) => t !== 'NOTE' && t !== 'RATING') : Object.keys(TYPES);
  const toggle = (f: FieldRow, enabled: boolean) => run(() => patch(`/app/fields/${f.fieldId}`, { enabled }), { success: `${f.label} ${enabled ? 'enabled' : 'disabled'}` });
  const move = (sec: string) => {
    if (drag != null) { const f = rows.find((r) => r.fieldId === drag); if (f && !f.native && f.section !== sec) void run(() => patch(`/app/fields/${drag}`, { section: sec }), { success: `Moved ${f.label} to ${sectionTitle(objectType, sec)}` }); }
    setDrag(null); setOverSec(null);
  };
  return (
    <>
      <PageHeader icon={<ListChecks size={18} />} title={`${noun} fields`}
        subtitle={objectType === 'PROJECT' ? 'Project fields are set when creating a project and appear in the project overview.' : 'Custom fields appear under “Additional info” in the task pane.'}
        actions={<><Button variant="secondary" leading={<Plus size={14} />} onClick={() => setSectionModal(true)}>New section</Button><Button leading={<Plus size={15} />} onClick={() => setDrawer({})}>New field</Button></>} />
      <div className="scroll page-pad fld-stack">
        {q.isLoading && [0, 1].map((i) => <Skeleton key={i} h={150} r={12} />)}
        {sections.map((sec) => {
          const list = rows.filter((r) => (r.section ?? (r.native ? 'Native' : 'Custom fields')) === sec);
          return (
            <section key={sec} className={overSec === sec ? 'card fld-sec is-over' : 'card fld-sec'} onDragOver={(e) => { if (drag != null) { e.preventDefault(); setOverSec(sec); } }} onDragLeave={() => setOverSec(null)} onDrop={() => move(sec)}>
              <header className="fld-head">{sec === 'Native' && <Lock size={13} />}<span>{sectionTitle(objectType, sec)}</span><span className="fld-count">{list.length}</span></header>
              {list.length === 0 ? (
                <EmptyState align="left" title="No fields in this section" text="Drag a custom field here, or create a new one." action={<Button variant="link" onClick={() => setDrawer({})}>New field</Button>} />
              ) : (
                <table className="fld-table">
                  <thead><tr><th>Field</th><th>Type</th><th>Description</th><th style={{ width: 150 }}>Enabled</th><th style={{ width: 48 }} /></tr></thead>
                  <tbody>
                    {list.map((f) => (
                      <tr key={f.fieldId} draggable={!f.native} onDragStart={() => setDrag(f.fieldId)} onDragEnd={() => { setDrag(null); setOverSec(null); }}>
                        <td><span className="fld-name">{f.native ? <Lock size={13} className="fld-lock" aria-label="Built in" /> : <GripVertical size={14} className="fld-grip" />}{f.label}</span></td>
                        <td><span className="fld-type" style={{ ['--tone' as string]: TYPES[f.type]?.tone }}>{TYPES[f.type]?.icon}{TYPES[f.type]?.label ?? f.type}</span></td>
                        <td className="fld-desc">{f.description}</td>
                        <td><span className="wh-switch"><Toggle size="sm" checked={f.enabled} disabled={f.native} onChange={(v) => void toggle(f, v)} label={`${f.label} enabled`} />{f.native ? 'Always on' : f.enabled ? 'Enabled' : 'Disabled'}</span></td>
                        <td>{!f.native && <Menu items={[{ label: 'Edit', icon: <Pencil size={14} />, onSelect: () => setDrawer({ edit: f }) }, { label: 'Delete', danger: true, icon: <Trash2 size={14} />, onSelect: () => setRemove(f) }]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${f.label}`} {...p} />} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          );
        })}
      </div>
      {drawer && <FieldDrawer key={drawer.edit?.fieldId ?? 'new'} objectType={objectType} edit={drawer.edit} sections={sections.filter((s) => s !== 'Native')} types={types} onClose={() => setDrawer(null)} />}
      <Modal open={sectionModal} onClose={() => setSectionModal(false)} title="New section" actions={<><Button variant="secondary" onClick={() => setSectionModal(false)}>Cancel</Button>
        <Button disabled={!sectionName.trim()} onClick={async () => { if (await run(() => post('/app/fields/sections', { objectType, name: sectionName }), { success: 'Section added' })) { setSectionModal(false); setSectionName(''); } }}>Add section</Button></>}>
        <Field label="Section name" required>{(f) => <TextInput id={f.id} value={sectionName} onChange={(e) => setSectionName(e.target.value)} autoFocus />}</Field>
      </Modal>
      <Modal open={!!remove} onClose={() => setRemove(null)} title="Delete field?" actions={<><Button variant="secondary" onClick={() => setRemove(null)}>Cancel</Button>
        <Button variant="danger" onClick={async () => { const f = remove!; setRemove(null); await run(() => del(`/app/fields/${f.fieldId}`), { success: 'Field deleted' }); }}>Delete</Button></>}>
        “{remove?.label}” and all its values will be deleted.
      </Modal>
    </>
  );
}

function FieldDrawer({ objectType, edit, sections, types, onClose }: { objectType: 'PROJECT' | 'TASK'; edit?: FieldRow; sections: string[]; types: string[]; onClose: () => void }) {
  const noun = objectType === 'TASK' ? 'task' : 'project';
  const run = useRun();
  const [label, setLabel] = useState(edit?.label ?? '');
  const [type, setType] = useState(edit?.type ?? 'TEXT');
  const [priv, setPriv] = useState(false);
  const [section, setSection] = useState(edit?.section ?? 'Custom fields');
  const [description, setDescription] = useState(edit?.description ?? '');
  const [options, setOptions] = useState<Array<{ label: string; color: string }>>([{ label: '', color: 'BLUE' }, { label: '', color: 'GREEN' }]);
  const choice = isChoice(type);
  const save = async () => {
    const ok = edit
      ? await run(() => patch(`/app/fields/${edit.fieldId}`, { label, description: description || null, section }), { success: 'Field updated' })
      : await run(() => post('/app/fields', { objectType, label, type, private: priv, section, description: description || null, options: choice ? options.filter((o) => o.label.trim()) : undefined }), { success: 'Field created' });
    if (ok) onClose();
  };
  return (
    <Drawer open onClose={onClose} title={edit ? `Edit ${noun} field` : `New ${noun} field`} width={520} onSave={save} saveDisabled={!label.trim() || (choice && !edit && !options.some((o) => o.label.trim()))}>
      <div className="wh-stack">
        <Field label="Field name" required>{(f) => <TextInput id={f.id} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Customer tier" autoFocus />}</Field>
        <Field label="Field type" help={edit ? 'The type cannot be changed after creation.' : undefined}>{(f) => <Select id={f.id} value={type} disabled={!!edit} onChange={setType} options={types.map((t) => ({ value: t, label: TYPES[t]!.label, icon: TYPES[t]!.icon }))} />}</Field>
        <Field label="Section">{(f) => <Select id={f.id} value={section} onChange={setSection} options={sections.map((s) => ({ value: s, label: sectionTitle(objectType, s) }))} />}</Field>
        <Field label="Description" help="Shown as a tooltip to the team.">{(f) => <TextArea id={f.id} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />}</Field>
        {!edit && <label className="wh-row" style={{ gap: 10 }}><Toggle checked={priv} onChange={setPriv} label="Make this field private" /><span><b>Private field</b><span className="wh-muted"> Only team members see it.</span></span></label>}
        {choice && !edit && (
          <div className="wh-sec">
            <h4>Options</h4>
            {options.map((o, i) => (
              <div key={i} className="fld-opt">
                <Select value={o.color} onChange={(c) => setOptions((l) => l.map((x, j) => (j === i ? { ...x, color: c } : x)))} options={COLORS.map((c) => ({ value: c, label: c.charAt(0) + c.slice(1).toLowerCase(), icon: <span className="fld-swatch" style={{ background: COLOR_HEX[c] }} /> }))} aria-label={`Option ${i + 1} colour`} />
                <TextInput value={o.label} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1}`} onChange={(e) => setOptions((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <IconButton icon={<X size={14} />} label="Remove option" size="sm" disabled={options.length <= 1} onClick={() => setOptions((l) => l.filter((_, j) => j !== i))} />
              </div>
            ))}
            <div><Button variant="secondary" size="sm" leading={<Plus size={14} />} onClick={() => setOptions((l) => [...l, { label: '', color: COLORS[l.length % COLORS.length]! }])}>Add option</Button></div>
          </div>
        )}
        {choice && edit && edit.options.length > 0 && (
          <div className="wh-sec"><h4>Options</h4><div className="fld-chips">{edit.options.map((o) => <span key={o.value} className="fld-chip"><span className="fld-swatch" style={{ background: COLOR_HEX[o.color ?? 'GRAY'] }} />{o.label}</span>)}</div></div>
        )}
      </div>
    </Drawer>
  );
}
