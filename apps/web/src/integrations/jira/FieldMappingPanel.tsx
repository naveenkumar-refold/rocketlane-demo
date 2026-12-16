import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Lock, Plus, Trash2 } from 'lucide-react';
import {
  ROW_DIRECTIONS, buildFieldMappingPayload, cleanValueMap, fieldMappingBlockers, initialMapping, requiredUnmapped, resolveFieldRows,
  type FieldLevel, type FieldMappingOptions, type FieldMappingRow, type FieldMappingTab, type FieldRowState, type FieldValueMap,
  type RowDirection, type SavedFieldMapping, type StructureSelection, type SyncDirection,
} from '@rl/shared';
import { api } from '../../api';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Select, type SelectOption } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { useToast } from '../../ui/Toast';
import { FieldValueMapDialog } from './FieldValueMapDialog';

export interface FieldMappingView {
  configId: string; spaceId: string; structure: StructureSelection; tabs: FieldMappingTab[]; workTypesError: string | null;
  saved: Record<FieldLevel, SavedFieldMapping | null>; mappingDirection: SyncDirection; missing: string[];
}
/** A tab's unsaved edits, kept by the parent so they survive switching pills. errors/warnings are from the last Save. */
export interface FieldMappingDraft { rows: FieldMappingRow[]; defaults: Record<string, string>; errors: string[]; warnings: string[] }
type SaveResult = { valid: boolean; saved: boolean; errors: string[]; warnings: string[]; view?: FieldMappingView };

const DIRECTION_HINT: Record<RowDirection, string> = {
  both: 'Changes in either tool sync to the other',
  rl_to_jira: 'Rocketlane updates the Jira field',
  jira_to_rl: 'Rocketlane only reads the Jira field',
  dont_sync: 'This field isn’t synced',
};
const DIRECTION_OPTIONS = ROW_DIRECTIONS.map((d) => ({ value: d.value, label: d.label, description: DIRECTION_HINT[d.value] }));

function valueMapCount(row: FieldMappingRow): number {
  const vm = cleanValueMap(row).value_map;
  return Object.keys(vm?.rl_to_jira ?? {}).length + Object.keys(vm?.jira_to_rl ?? {}).length;
}

/** One pill of the Field mapping tab: the rows table, defaults for unmapped required Jira fields, and Save. */
export function FieldMappingPanel({ tab, options, view, direction, draft, setDraft, onSaved, onDiscard }: {
  tab: FieldMappingTab; options: FieldMappingOptions; view: FieldMappingView; direction: SyncDirection;
  draft: FieldMappingDraft | undefined; setDraft: (fn: (d: FieldMappingDraft | undefined) => FieldMappingDraft) => void;
  onSaved: (view: FieldMappingView | undefined) => void; onDiscard: () => void;
}) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [valueMapRow, setValueMapRow] = useState<number | null>(null);
  const saved = view.saved[tab.level];
  const init = useMemo(() => initialMapping(options, saved, tab.workTypeId), [options, saved, tab.workTypeId]);
  const d: FieldMappingDraft = draft ?? { rows: init.rows, defaults: init.defaultsForUnmapped, errors: [], warnings: [] };
  const update = (fn: (d: FieldMappingDraft) => FieldMappingDraft) => setDraft((prev) => fn(prev ?? d));
  const edit = (fn: (d: FieldMappingDraft) => FieldMappingDraft) => update((x) => ({ ...fn(x), errors: [], warnings: [] }));

  // The live rules may change rows (an incompatible Jira field is cleared, a direction coerced): keep the state in step with them.
  const resolved = useMemo(() => resolveFieldRows(options, direction, d.rows), [options, direction, d.rows]);
  useEffect(() => {
    if (resolved.normalised.some((r, i) => r !== d.rows[i])) update((x) => ({ ...x, rows: resolveFieldRows(options, direction, x.rows).normalised }));
  });

  const rows = resolved.rows;
  const unmapped = requiredUnmapped(options, resolved.normalised);
  const blockers = fieldMappingBlockers(options, rows, d.defaults);
  const dirty = JSON.stringify([d.rows, d.defaults]) !== JSON.stringify([init.rows, init.defaultsForUnmapped]) || direction !== view.mappingDirection;
  const canSave = !saving && blockers.length === 0 && view.missing.length === 0 && (dirty || init.fromDefaults);

  const setRow = (i: number, patch: Partial<FieldMappingRow>) => edit((x) => ({ ...x, rows: x.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const changeField = (i: number, key: 'rl' | 'jira', v: string) => {
    if (d.rows[i]?.[key] === v) return;
    edit((x) => ({ ...x, rows: x.rows.map((r, j) => { if (j !== i) return r; const { value_map: _vm, ...rest } = r; return { ...rest, [key]: v } as FieldMappingRow; }) }));
  };
  const addRow = () => edit((x) => ({ ...x, rows: [...x.rows, { rl: '', jira: '', direction }] }));
  const deleteRow = (i: number) => edit((x) => ({ ...x, rows: x.rows.filter((_, j) => j !== i) }));
  const setDefault = (id: string, v: string) => edit((x) => ({ ...x, defaults: { ...x.defaults, [id]: v } }));

  const save = async (force: boolean) => {
    setSaving(true);
    update((x) => ({ ...x, errors: [], warnings: [] }));
    try {
      const payload = buildFieldMappingPayload({ options, level: tab.level, spaceId: view.spaceId, workTypeId: tab.workTypeId, direction, rows: resolved.normalised, defaultsForUnmapped: d.defaults });
      const r = await api<SaveResult>('/app/refold/jira/field-mapping', { method: 'POST', json: force ? { ...payload, force: true } : payload });
      if (!r.saved) update((x) => ({ ...x, errors: r.valid ? [] : r.errors, warnings: r.warnings }));
      else {
        onSaved(r.view);
        toast.show(`Field mapping saved for ${tab.label}.`, 'success');
      }
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setSaving(false);
  };

  const vmState = valueMapRow != null ? rows[valueMapRow] : undefined;
  return (
    <div className="jr-fm-panel" data-testid={`jira-fm-panel-${tab.level}`}>
      <p className="jr-help jr-flush">How Rocketlane {tab.level === 'subtask' ? 'subtasks' : `${tab.level}s`} map to Jira {tab.workTypeName} work items.</p>
      {init.needsRemap && (
        <div data-testid="jira-fm-needs-remap">
          <Banner tone="warning" icon={<AlertCircle size={16} />}>
            The Jira work type for this level changed since its field mapping was saved, so it starts again from the default mapping. Check it and save.
          </Banner>
        </div>
      )}
      {options.warnings.length > 0 && (
        <div data-testid="jira-fm-warnings">
          <Banner tone="warning" icon={<AlertCircle size={16} />}>
            {options.warnings.length === 1 ? options.warnings[0] : <ul className="jr-fm-list">{options.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          </Banner>
        </div>
      )}
      {d.errors.length > 0 && (
        <div data-testid="jira-fm-errors" role="alert">
          <Banner tone="danger" icon={<AlertCircle size={16} />}>
            Refold rejected this field mapping, so nothing was saved:
            <ul className="jr-errors">{d.errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </Banner>
        </div>
      )}

      <table className="jr-mp-table jr-fm-table" data-testid="jira-fm-table">
        <thead><tr><th>Rocketlane field</th><th>Sync direction</th><th>Jira field ({tab.workTypeName})</th><th aria-hidden /><th aria-hidden /></tr></thead>
        <tbody>
          {rows.map((s) => (
            <FieldRow key={s.index} s={s} options={options} disabled={saving}
              onRl={(v) => changeField(s.index, 'rl', v)} onJira={(v) => changeField(s.index, 'jira', v)}
              onDirection={(v) => setRow(s.index, { direction: v })} onMapValues={() => setValueMapRow(s.index)} onDelete={() => deleteRow(s.index)} />
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="jr-muted">No fields are mapped. Add a field mapping.</td></tr>}
        </tbody>
      </table>
      <div><button type="button" className="jr-link jr-fm-add" onClick={addRow} disabled={saving} data-testid="jira-fm-add-row"><Plus size={14} /> Add field mapping</button></div>

      {unmapped.length > 0 && (
        <div className="jr-fm-defaults" data-testid="jira-fm-defaults">
          <h3 className="jr-h3">Required in Jira</h3>
          <p className="jr-help jr-flush">No row writes to these Jira fields, so new work items get this value.</p>
          {unmapped.map((j) => (
            <label className="jr-fm-def" key={j.id}>
              <span className="jr-fm-def-name">{j.name} <span className="jr-fm-badge">Required</span></span>
              <TextInput aria-label={`Default value for ${j.name}`} placeholder="Default value" value={d.defaults[j.id] ?? ''} disabled={saving}
                onChange={(e) => setDefault(j.id, e.target.value)} invalid={!d.defaults[j.id]?.trim()} data-testid={`jira-fm-default-${j.id}`} />
            </label>
          ))}
        </div>
      )}

      {d.warnings.length > 0 && (
        <div data-testid="jira-fm-save-warnings">
          <Banner tone="warning" icon={<AlertCircle size={16} />}>
            {d.errors.length ? 'Refold also warned:' : 'Refold warned about this field mapping. It isn’t saved yet:'}
            <ul className="jr-fm-list">{d.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            {d.errors.length === 0 && <Button variant="secondary" size="sm" loading={saving} onClick={() => void save(true)} data-testid="jira-fm-save-anyway">Save anyway</Button>}
          </Banner>
        </div>
      )}

      <div className="jr-proto-actions">
        <Button variant="primary" disabled={!canSave} loading={saving} onClick={() => void save(false)} data-testid="jira-fm-save">Save changes</Button>
        {dirty && <Button variant="secondary" disabled={saving} onClick={onDiscard} data-testid="jira-fm-discard">Discard changes</Button>}
        {blockers.length > 0 && <span className="jr-muted jr-mp-why" data-testid="jira-fm-blocker">{blockers[0]}.</span>}
      </div>

      {vmState?.rlField && vmState.jiraField && (
        <FieldValueMapDialog open onClose={() => setValueMapRow(null)} rl={vmState.rlField} jira={vmState.jiraField} direction={vmState.row.direction}
          value={vmState.row.value_map} onChange={(vm: FieldValueMap) => setRow(vmState.index, { value_map: vm })} />
      )}
    </div>
  );
}

function FieldRow({ s, options, disabled, onRl, onJira, onDirection, onMapValues, onDelete }: {
  s: FieldRowState; options: FieldMappingOptions; disabled: boolean;
  onRl: (v: string) => void; onJira: (v: string) => void; onDirection: (v: RowDirection) => void; onMapValues: () => void; onDelete: () => void;
}) {
  const n = s.index + 1;
  const { row } = s;
  const gone = { description: 'Field no longer available' };
  const rlOptions: SelectOption[] = [
    ...(s.rlMissing ? [{ value: row.rl, label: row.rl, ...gone }] : []),
    ...options.rocketlane_fields.filter((f) => !f.custom).map((f) => ({ value: f.id, label: f.name })),
    ...options.rocketlane_fields.filter((f) => f.custom).map((f) => ({ value: f.id, label: f.name, group: 'Custom fields' })),
  ];
  const jiraOptions: SelectOption[] = s.jiraOptions.map(({ field, usedBy }) => ({
    value: field.id, label: field.name, ...(field.required ? { badge: 'Required' } : {}),
    ...(usedBy != null ? { disabled: true, disabledReason: `Used by row ${usedBy + 1}` } : {}),
  }));
  if (row.jira && !jiraOptions.some((o) => o.value === row.jira)) jiraOptions.unshift({ value: row.jira, label: s.jiraField?.name ?? row.jira, ...(s.jiraMissing ? gone : {}) });
  const dirOptions = DIRECTION_OPTIONS.filter((o) => s.directions.includes(o.value));
  const missing = [s.rlMissing && row.rl, s.jiraMissing && row.jira].filter(Boolean) as string[];
  const issues = s.issues.filter((i) => i !== 'Field no longer available' && !(i.startsWith('Choose') && !row.rl && !row.jira));
  const count = s.mapValues ? valueMapCount(row) : 0;
  return (
    <tr data-testid={`jira-fm-row-${n}`}>
      <td className="jr-fm-dd">
        <Select aria-label={`Rocketlane field, row ${n}`} value={row.rl || null} options={rlOptions} onChange={onRl} searchable={rlOptions.length > 8}
          disabled={disabled} invalid={s.rlMissing} placeholder="Choose a field" />
      </td>
      <td className="jr-fm-dir">
        <Select aria-label={`Direction, row ${n}`} value={row.direction} options={dirOptions} onChange={onDirection} disabled={disabled || s.directionLocked} />
      </td>
      <td className="jr-fm-dd">
        <Select aria-label={`Jira field, row ${n}`} value={row.jira || null} options={jiraOptions} onChange={onJira} searchable={jiraOptions.length > 8}
          disabled={disabled || (!s.rlField && !row.jira)} invalid={s.jiraMissing} placeholder={s.rlField || s.rlMissing ? 'Choose a field' : 'Choose a Rocketlane field first'} />
      </td>
      <td className="jr-fm-nt">
        {s.jiraField?.read_only && <span className="jr-fm-ro"><Lock size={13} /> Read-only in Jira</span>}
        {s.mapValues && row.direction !== 'dont_sync' && (
          <button type="button" className="jr-link" onClick={onMapValues} disabled={disabled} data-testid={`jira-fm-map-values-${n}`}>Map values ({count})</button>
        )}
        {missing.length > 0 && <div className="jr-err" data-testid={`jira-fm-missing-${n}`}>Field no longer available: {missing.join(', ')}</div>}
        {issues.map((i) => <div className="jr-err" key={i}>{i}</div>)}
      </td>
      <td className="jr-fm-del"><IconButton icon={<Trash2 size={15} />} label={`Delete row ${n}`} size="sm" onClick={onDelete} disabled={disabled} /></td>
    </tr>
  );
}
