import { RefoldCaption } from './refold';
import { useMemo, useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import type { Direction, FieldDirection, FieldMapRow, JiraField, JiraSpace, Level, Mapping } from '@rl/shared';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { JiraMark, RocketlaneMark } from '../../ui/BrandIcons';
import { Modal } from '../../ui/Modal';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { useGet } from '../../data/hooks';
import { DirToggle } from './parts';
import { useJira } from './rpc';
import { compatible, DIRECTION_LABEL, LEVEL_LABEL, LEVELS, mappedType, NATIVE, defaultPriorityMap, type RlType } from './structure';
import { missingValues, ValueMapModal, vmapCount } from './ValueMapModal';
import { useLookups } from '../../data/hooks';
import type { MapErrors } from './StructureTab';

function allowed(mapDir: Direction, locked: boolean): FieldDirection[] {
  const base: FieldDirection[] = mapDir === 'both' ? ['both', 'rl2j', 'j2rl', 'off'] : [mapDir, 'off'];
  return locked ? base.filter((d) => d === 'j2rl' || d === 'off') : base;
}
const hasChoices = (r: FieldMapRow) => r.rlField === 'status' || r.rlField === 'priority';

export function FieldsTab({ m, space, site, onChange, errors, projectName }: {
  m: Mapping; space: JiraSpace | undefined; site: string; onChange: (m: Mapping) => void; errors: MapErrors; projectName?: string;
}) {
  const levels = LEVELS.filter((l) => mappedType(m.structure, l) && (m.fieldMaps[l] || l !== 'project'));
  const [level, setLevel] = useState<Level>('task');
  const cur: Level = levels.includes(level) ? level : levels[0] ?? 'task';
  const type = mappedType(m.structure, cur);
  const rows = m.fieldMaps[cur] ?? [];
  const jf = useJira('listFields', [m.spaceKey ?? '', type ?? ''], { enabled: Boolean(m.spaceKey && type) });
  const jfields = useMemo(() => new Map((jf.data ?? []).map((f) => [f.id, f])), [jf.data]);
  const lk = useLookups();
  const jStatuses = useJira('listStatuses', [m.spaceKey ?? ''], { enabled: Boolean(m.spaceKey) });
  const jPrios = useJira('listPriorities', []);
  const missing = (r: FieldMapRow, vm: Mapping['valueMaps'][string] | undefined) => r.rlField === 'status'
    ? missingValues(vm, r.direction, (jStatuses.data ?? []).map((x) => x.name), (lk.data?.statuses.TASK ?? []).map((x) => x.label))
    : missingValues(vm, r.direction, jPrios.data ?? [], (lk.data?.priorities ?? []).map((x) => x.label));
  const [vmodal, setVmodal] = useState<FieldMapRow | null>(null);
  const [adding, setAdding] = useState(false);

  const setRows = (next: FieldMapRow[]) => onChange({ ...m, fieldMaps: { ...m.fieldMaps, [cur]: next } });
  const setDir = (d: Direction) => onChange({
    ...m, direction: d,
    fieldMaps: Object.fromEntries(Object.entries(m.fieldMaps).map(([l, rs]) => [l, (rs ?? []).map((r) => r.direction === 'off' || d === 'both' || r.direction === d ? r : { ...r, direction: (r.locked && d !== 'j2rl' ? 'off' : d) as FieldDirection })])),
  });
  const pillLabel = (l: Level) => l === 'project' ? `Project ⇄ ${mappedType(m.structure, l)}` : `${LEVEL_LABEL[l]} ⇄ ${mappedType(m.structure, l)}`;
  const errs = errors.forPath(`fieldMaps.${cur}`);

  return (
    <>
      <section className="card" style={{ maxWidth: 1000 }}>
        <div className="jr-card-h"><h2>Sync direction</h2><span className="jr-ex">{DIRECTION_LABEL[m.direction].label}</span></div>
        <div className="jr-bridge">
          <div className="jr-end"><span className="jr-logo"><RocketlaneMark size={20} /></span><div><small>Rocketlane</small><strong>{projectName ?? 'Every project'}</strong></div></div>
          <div className="jr-mid"><span className="jr-dash" />
            <DirToggle label="Sync direction" value={m.direction} options={['both', 'rl2j', 'j2rl']} onChange={(d) => setDir(d as Direction)} />
            <span className="jr-dash" /></div>
          <div className="jr-end"><span className="jr-logo"><JiraMark size={20} /></span><div><small>Jira space · {site}</small><strong>{space?.label ?? m.spaceKey}</strong></div></div>
        </div>
        <div className="jr-card-b" style={{ paddingTop: 4 }}><div className="jr-help jr-flush">{{ both: 'Rocketlane creates work items in Jira, and changes on either side sync to the other.', rl2j: 'Rocketlane creates and updates work items in Jira. Changes in Jira don’t come back.', j2rl: 'Rocketlane reads updates from linked work items. Nothing is created or changed in Jira.' }[m.direction]}</div></div>
      </section>
      <section className="card" style={{ maxWidth: 1000 }}>
        <div className="jr-card-h"><h2>Field mapping</h2><span className="jr-grow" /><Button size="sm" variant="secondary" leading={<Plus size={14} />} onClick={() => setAdding(true)}>Add field mapping</Button></div>
        <div className="jr-card-cap"><RefoldCaption where="field_mappings" /></div>
        <div className="jr-pills" role="tablist">
          {levels.map((l) => <button type="button" role="tab" aria-selected={l === cur} key={l} className={`jr-pillbtn${l === cur ? ' is-on' : ''}`} onClick={() => setLevel(l)}>{pillLabel(l)}</button>)}
        </div>
        <table className="jr-tbl jr-fields-tbl">
          <thead><tr><th style={{ width: '24%' }}>Rocketlane field</th><th style={{ width: 150 }}>Sync direction</th><th>Jira field ({type})</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const j = jfields.get(r.jiraField);
              const lockedRow = Boolean(r.locked || j?.readOnly || j?.type === 'readonly');
              const dirs = allowed(m.direction, lockedRow);
              const rowErr = errors.forPath(`fieldMaps.${cur}[${i}]`);
              const isDefault = r.direction === 'off' && r.defaultValue != null && r.defaultValue !== '';
              const vm = hasChoices(r) ? m.valueMaps[`${cur}:${r.rlField}`] : undefined;
              return (
                <tr key={`${r.rlField}-${r.jiraField}-${i}`}>
                  <td className="jr-fn">{isDefault ? <span className="jr-muted">No Rocketlane field</span> : r.rlLabel}</td>
                  <td>
                    <DirToggle label={`Direction for ${r.rlLabel}`} value={r.direction} options={dirs} disabled={dirs.length === 1}
                      onChange={(d) => setRows(rows.map((x, k) => (k === i ? { ...x, direction: d } : x)))} />
                    {rowErr.map((e, k) => <div className="jr-err" key={k}>{e}</div>)}
                  </td>
                  <td>{r.jiraLabel || r.jiraField}{j?.requiredOnCreate && <span className="jr-req jr-nowrap">required in Jira</span>}</td>
                  <td><div className="jr-notecell">
                    {lockedRow ? <span className="jr-ro"><Lock size={12} />Read-only in Jira</span>
                      : hasChoices(r) && r.direction !== 'off' ? <><button type="button" className="jr-link" onClick={() => setVmodal(r)}>Map values ({vmapCount(vm ?? (r.rlField === 'priority' ? defaultPriorityMap() : m.valueMaps[`${cur}:status`]))})</button>{missing(r, vm) > 0 && <span className="jr-warn"> · {missing(r, vm)} {missing(r, vm) === 1 ? 'value has' : 'values have'} no match</span>}</>
                      : isDefault || (j?.requiredOnCreate && r.direction !== 'rl2j' && r.direction !== 'both') ? (
                        <TextInput value={String(r.defaultValue ?? '')} placeholder="Default value" aria-label={`Default value for ${r.jiraLabel}`} className="jr-defin"
                          onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, defaultValue: e.target.value } : x)))} />
                      ) : r.rlField === 'description' ? 'Tables may lose formatting' : r.jiraField === 'summary' ? 'Required in Jira' : r.rlField === 'assignee' || r.rlField === 'owner' ? 'Matched by email' : ''}
                    <IconButton icon={<Trash2 size={14} />} label="Remove field mapping" size="sm" onClick={() => setRows(rows.filter((_, k) => k !== i))} />
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {errs.length > 0 && <div className="jr-card-b" style={{ paddingTop: 8 }}>{errs.map((e, i) => <div className="jr-err" key={i}>{e}</div>)}</div>}
      </section>
      {vmodal && m.spaceKey && (
        <ValueMapModal field={vmodal.rlField as 'status' | 'priority'} spaceKey={m.spaceKey} direction={vmodal.direction} value={m.valueMaps[`${cur}:${vmodal.rlField}`]}
          onChange={(v) => onChange({ ...m, valueMaps: { ...m.valueMaps, [`${cur}:${vmodal.rlField}`]: v } })} onClose={() => setVmodal(null)} />
      )}
      {adding && type && m.spaceKey && (
        <AddFieldModal level={cur} spaceKey={m.spaceKey} type={type} mapping={m} jfields={jf.data ?? []} onClose={() => setAdding(false)}
          onAdd={(row, vmKey, vmVal) => { onChange({ ...m, fieldMaps: { ...m.fieldMaps, [cur]: [...rows, row] }, valueMaps: vmKey && vmVal && !m.valueMaps[vmKey] ? { ...m.valueMaps, [vmKey]: vmVal } : m.valueMaps }); setAdding(false); }} />
      )}
    </>
  );
}

function AddFieldModal({ level, spaceKey, type, mapping, jfields, onAdd, onClose }: {
  level: Level; spaceKey: string; type: string; mapping: Mapping; jfields: JiraField[]; onClose: () => void;
  onAdd: (row: FieldMapRow, valueMapKey?: string, vm?: ReturnType<typeof defaultPriorityMap>) => void;
}) {
  const custom = useGet<{ data: Array<{ fieldId: number; label: string; type: RlType; native: boolean }> }>(['fields', level === 'project' ? 'PROJECT' : 'TASK'], `/app/fields?objectType=${level === 'project' ? 'PROJECT' : 'TASK'}`);
  const taken = new Set((mapping.fieldMaps[level] ?? []).map((r) => r.jiraField));
  const free = jfields.filter((f) => !taken.has(f.id));
  const [jid, setJid] = useState<string | null>(null);
  const [rl, setRl] = useState<string>('__none');
  const [dir, setDir] = useState<FieldDirection>(mapping.direction === 'both' ? 'both' : mapping.direction);
  const [def, setDef] = useState('');
  const j = free.find((f) => f.id === jid);
  const rlAll = [
    ...NATIVE[level].map((f) => ({ id: f.id, label: f.label, type: f.type })),
    ...(custom.data?.data ?? []).filter((f) => !f.native).map((f) => ({ id: `field:${f.fieldId}`, label: f.label, type: f.type })),
  ];
  const rlOpts = j ? rlAll.filter((f) => compatible(f.type, j).ok) : rlAll;
  const sel = rlAll.find((f) => f.id === rl);
  const readOnly = Boolean(j && (j.readOnly || j.type === 'readonly' || (sel && compatible(sel.type, j).j2rOnly)));
  const dirs = rl === '__none' ? (['off'] as FieldDirection[]) : allowed(mapping.direction, readOnly);
  const effDir = dirs.includes(dir) ? dir : dirs[0]!;
  const needDefault = rl === '__none';
  const valid = j && (!needDefault || def.trim());
  const add = () => {
    if (!j) return;
    const base = rl === '__none' ? NATIVE[level][0]! : sel!;
    const row: FieldMapRow = { rlField: base.id, rlLabel: rl === '__none' ? `${j.name} default` : base.label, direction: effDir, jiraField: j.id, jiraLabel: j.name, ...(readOnly ? { locked: true } : {}), ...(def.trim() ? { defaultValue: def.trim() } : {}) };
    onAdd(row, base.id === 'priority' ? `${level}:priority` : undefined, base.id === 'priority' ? defaultPriorityMap() : undefined);
  };
  return (
    <Modal open onClose={onClose} width={560} title="Add field mapping" actions={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!valid} onClick={add}>Add</Button></>}>
      <div className="jr-form">
        <Field label={`Jira field (${type})`} help="Only fields of this work type that aren’t mapped yet. Required fields are marked.">
          {(f) => <Select id={f.id} searchable value={jid} onChange={(v) => { setJid(v); setRl('__none'); }} placeholder="Choose a Jira field" options={free.map((x) => ({ value: x.id, label: `${x.name}${x.requiredOnCreate ? ' (required)' : ''}`, description: x.readOnly || x.type === 'readonly' ? `${x.type} · read-only` : x.type }))} />}
        </Field>
        <Field label="Rocketlane field" help="Only Rocketlane fields whose type is compatible with the Jira field are offered.">
          {(f) => <Select id={f.id} value={rl} onChange={setRl} disabled={!j} options={[{ value: '__none', label: 'None: fill with a fixed default value' }, ...rlOpts.map((x) => ({ value: x.id, label: x.label }))]} />}
        </Field>
        <Field label="Sync direction">{() => <DirToggle label="Sync direction" value={effDir} options={dirs} onChange={setDir} disabled={dirs.length === 1} />}</Field>
        {(needDefault || j?.requiredOnCreate) && (
          <Field label="Default value" help="Used when creating a work item and Rocketlane has no value for this field.">
            {(f) => (j?.options?.length ? <Select id={f.id} value={def || null} onChange={setDef} placeholder="Choose" options={j.options.map((o) => ({ value: o, label: o }))} /> : <TextInput id={f.id} value={def} onChange={(e) => setDef(e.target.value)} />)}
          </Field>
        )}
      </div>
    </Modal>
  );
}
