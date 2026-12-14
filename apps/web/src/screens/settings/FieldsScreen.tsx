import { useState, type ReactNode } from 'react';
import { CalendarDays, CircleDot, GripVertical, Hash, ListChecks, MoreVertical, NotebookText, Plus, Save, ToggleLeft, Type, User, Users, Star, AlignLeft, Trash2, Check } from 'lucide-react';
import { Button } from '../../ui/Button';
import { Drawer } from '../../ui/Drawer';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { del, patch, post, useGet, useRun } from '../../data/hooks';

interface FieldRow { fieldId: number; label: string; description: string | null; type: string; native: boolean; enabled: boolean; section: string; options: Array<{ value: number; label: string; color: string | null }> }
interface FieldsResponse { sections: string[]; data: FieldRow[] }

const TYPES: Record<string, { label: string; icon: ReactNode }> = {
  TEXT: { label: 'Text', icon: <Type size={14} /> }, MULTI_LINE_TEXT: { label: 'Multi-line text', icon: <AlignLeft size={14} /> }, YES_OR_NO: { label: 'Yes or no', icon: <ToggleLeft size={14} /> },
  DATE: { label: 'Date', icon: <CalendarDays size={14} /> }, SINGLE_CHOICE: { label: 'Single choice', icon: <CircleDot size={14} /> }, MULTIPLE_CHOICE: { label: 'Multiple choice', icon: <ListChecks size={14} /> },
  SINGLE_USER: { label: 'Single user', icon: <User size={14} /> }, MULTIPLE_USER: { label: 'Multiple users', icon: <Users size={14} /> }, NUMBER: { label: 'Number', icon: <Hash size={14} /> },
  NOTE: { label: 'Note', icon: <NotebookText size={14} /> }, RATING: { label: 'Rating', icon: <Star size={14} /> },
};
const COLORS = ['BLUE', 'GREEN', 'YELLOW', 'PURPLE', 'MAGENTA', 'TEAL', 'CYAN', 'ORANGE', 'RED', 'GRAY'];
const sectionTitle = (obj: 'PROJECT' | 'TASK', s: string) => (s === 'Native' ? `${obj === 'TASK' ? 'Task' : 'Project'} Native Fields` : s === 'Custom fields' ? `${obj === 'TASK' ? 'Task' : 'Project'} Custom Fields` : s);

/** Screens 31 and 32: native + custom fields by section, Enabled toggle, New field drawer (33), New section. */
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
  const toggle = (f: FieldRow, enabled: boolean) => run(() => patch(`/app/fields/${f.fieldId}`, { enabled }));
  const move = (sec: string) => { if (drag != null) { const f = rows.find((r) => r.fieldId === drag); if (f && !f.native && f.section !== sec) run(() => patch(`/app/fields/${drag}`, { section: sec })); } setDrag(null); setOverSec(null); };
  return (
    <>
      <PageHeader icon={<ListChecks size={18} />} title={`${noun} fields`} subtitle={objectType === 'PROJECT' ? 'Project fields can be set while creating a new project. These will also be available in the project overview in the order as set here.' : undefined} />
      <div className="fields-pad">
        <div className="fields-top"><Button variant="secondary" leading={<Plus size={14} />} onClick={() => setSectionModal(true)}>New section</Button><Button trailing={<Plus size={15} />} onClick={() => setDrawer({})}>New field</Button></div>
        {sections.map((sec) => {
          const list = rows.filter((r) => (r.section ?? (r.native ? 'Native' : 'Custom fields')) === sec);
          return (
            <section key={sec} className={overSec === sec ? 'fsec is-over' : 'fsec'} onDragOver={(e) => { if (drag != null) { e.preventDefault(); setOverSec(sec); } }} onDragLeave={() => setOverSec(null)} onDrop={() => move(sec)}>
              <header className={sec === 'Native' ? 'fsec-head' : 'fsec-head tint'}><span>{sectionTitle(objectType, sec)}</span><span className="fsec-count">({list.length})</span></header>
              <table>
                <thead><tr><th>Field name</th><th>Description</th><th>Field type</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {list.map((f) => (
                    <tr key={f.fieldId} draggable={!f.native} onDragStart={() => setDrag(f.fieldId)} onDragEnd={() => { setDrag(null); setOverSec(null); }}>
                      <td>{!f.native && <GripVertical size={14} className="grip" />}{f.label}</td>
                      <td className="muted">{f.description}</td>
                      <td><span className="ftype">{TYPES[f.type]?.icon}{TYPES[f.type]?.label ?? f.type}</span></td>
                      <td><span className="fstatus"><Toggle size="sm" checked={f.enabled} onChange={(v) => toggle(f, v)} label={`${f.label} enabled`} />{f.enabled ? 'Enabled' : 'Disabled'}</span></td>
                      <td className="tm-actions">{!f.native && <Menu items={[{ label: 'Edit', onSelect: () => setDrawer({ edit: f }) }, { label: 'Delete', danger: true, icon: <Trash2 size={14} />, onSelect: () => setRemove(f) }]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${f.label}`} {...p} />} />}</td>
                    </tr>
                  ))}
                  {list.length === 0 && <tr className="fempty"><td colSpan={5}>Use the :: button to move a field here</td></tr>}
                </tbody>
              </table>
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
  const [options, setOptions] = useState<Array<{ label: string; color: string }>>(edit ? edit.options.map((o) => ({ label: o.label, color: o.color ?? 'BLUE' })) : [{ label: '', color: 'BLUE' }, { label: '', color: 'GREEN' }]);
  const choice = type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE' || type === 'NOTE';
  const save = async () => {
    const ok = edit
      ? await run(() => patch(`/app/fields/${edit.fieldId}`, { label, description: description || null, section }), { success: 'Field updated' })
      : await run(() => post('/app/fields', { objectType, label, type, private: priv, section, description: description || null, options: choice ? options.filter((o) => o.label.trim()) : undefined }), { success: 'Field created' });
    if (ok) onClose();
  };
  return (
    <Drawer open onClose={onClose} title={edit ? `Edit ${noun} field` : `New ${noun} field`} width={520} onSave={save} saveIcon={<Save size={15} />} saveDisabled={!label.trim()}>
      <div className="form-stack">
        <div className="form-row">
          <Field label="Field name" required className="grow">{(f) => <TextInput id={f.id} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="eg. Customer info" autoFocus />}</Field>
          <Field label="Field type" className="grow">{(f) => <Select id={f.id} value={type} disabled={!!edit} onChange={setType} options={types.map((t) => ({ value: t, label: TYPES[t]!.label, icon: TYPES[t]!.icon }))} />}</Field>
        </div>
        {!edit && <label className="toggle-line"><Toggle checked={priv} onChange={setPriv} label="Make this field private" /><b>Make this field private</b></label>}
        <Field label="Section name">{(f) => <Select id={f.id} value={section} onChange={setSection} options={sections.map((s) => ({ value: s, label: sectionTitle(objectType, s) }))} />}</Field>
        <Field label="Description" help="Description will show as a tooltip to the team">{(f) => <TextArea id={f.id} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />}</Field>
        {choice && !edit && (
          <div className="opt-editor">
            <b>Options</b>
            {options.map((o, i) => (
              <div key={i} className="opt-row">
                <Select value={o.color} onChange={(c) => setOptions((l) => l.map((x, j) => (j === i ? { ...x, color: c } : x)))} options={COLORS.map((c) => ({ value: c, label: c.charAt(0) + c.slice(1).toLowerCase() }))} aria-label="Option colour" />
                <TextInput value={o.label} placeholder={`Option ${i + 1}`} onChange={(e) => setOptions((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              </div>
            ))}
            <Button variant="link" leading={<Plus size={14} />} onClick={() => setOptions((l) => [...l, { label: '', color: COLORS[l.length % COLORS.length]! }])}>Add option</Button>
          </div>
        )}
      </div>
    </Drawer>
  );
  void Check;
}
