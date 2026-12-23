import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowRight } from 'lucide-react';
import {
  STRUCTURE_DEFAULTS, STRUCTURE_ROWS, resolveStructure, sortWorkTypes, structureBlockers, workTypeLabel, DEFAULT_PROJECT_ITEM_MODE,
  type JiraWorkType, type ProjectItemMode, type StructureRow, type StructureRowState, type StructureSelection, NO_WORK_ITEM } from '@rl/shared';
import { api } from '../../api';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Select, type SelectOption } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { useJiraScope } from './scope';
import { SharedWorkItemPicker } from './SharedWorkItemPicker';

/**
 * Tab "Mappings" (One space for all projects): Jira Space and Structure.
 *
 * Everything comes from the Refold project through the server: the spaces and a space's work types from the project's workflows (run on
 * demand), the saved values from the five config fields of the workspace's Refold config (stored, existing or created; see
 * /app/refold/jira/mapping-config). Save validates with the "Jira Structure Validate API" workflow and only then writes the five values.
 */
type Resolved = 'stored' | 'existing' | 'created';
interface ProjectItemView { available: boolean; mode: ProjectItemMode; sharedId: string; search: boolean }
interface StructureView { configId: string; resolvedBy: Resolved; projectName: string | null; saved: { space: string } & StructureSelection; missing: string[]; projectItem?: ProjectItemView }
type SaveResult = { valid: false; errors: string[] } | ({ valid: true } & StructureView);

export const STRUCTURE_KEY = ['refold', 'jira-structure'] as const;
export const SPACES_KEY = ['refold', 'jira-spaces'] as const;
export const workTypesKey = (space: string | null) => ['refold', 'jira-work-types', space] as const;
type JiraSpace = { name: string; value: string };
/** A part of a screen's one request: its value, or why it could not be read (the part's own request then tries again). */
export interface ScreenPart<T> { value: T | null; error: string | null }
interface MappingsScreen { structure: StructureView; spaces: ScreenPart<{ data: JiraSpace[] }>; workTypes: ScreenPart<{ spaceId: string; workTypes: JiraWorkType[] }> | null }

/** One request for the tab: the structure, plus the spaces and the saved space's work types, which go straight into their own caches. */
const useStructure = () => {
  const qc = useQueryClient();
  return useQuery({
    queryKey: STRUCTURE_KEY, retry: false, refetchOnWindowFocus: false, staleTime: Infinity,
    queryFn: async () => {
      const s = await api<MappingsScreen>('/app/refold/jira/mappings');
      if (s.spaces.value) qc.setQueryData(SPACES_KEY, s.spaces.value.data);
      if (s.workTypes?.value) qc.setQueryData(workTypesKey(s.workTypes.value.spaceId), s.workTypes.value.workTypes);
      return s.structure;
    },
  });
};
/** `enabled: false` while the screen's own request (which brings the spaces) is still loading. */
export const useSpaces = (enabled = true) => useQuery({ queryKey: SPACES_KEY, enabled, queryFn: () => api<{ data: JiraSpace[] }>('/app/refold/jira/spaces').then((r) => r.data), retry: false, staleTime: 60_000 });
export const useWorkTypes = (space: string | null) => useQuery({
  queryKey: workTypesKey(space), enabled: !!space, retry: false, staleTime: 30_000,
  queryFn: () => api<{ spaceId: string; workTypes: JiraWorkType[] }>(`/app/refold/jira/work-types?space_id=${encodeURIComponent(space!)}`).then((r) => r.workTypes),
});

const RESOLVED: Record<Resolved, string> = { created: 'Created in Refold for this workspace', existing: 'Existing config in Refold', stored: 'Config in Refold' };
const ROW_NAME: Record<StructureRow, string> = { project: 'Project', phase: 'Phase', task: 'Task', subtask: 'Subtask' };
/** `d`: the rows' defaults. A project's own space (project tab) starts the Project row at "No work item": the space stands for the project. */
const withDefaults = (s: StructureSelection, d: StructureSelection = STRUCTURE_DEFAULTS): StructureSelection => ({ project: s.project || d.project, phase: s.phase || d.phase, task: s.task, subtask: s.subtask || d.subtask });
const PROJECT_SPACE_DEFAULTS: StructureSelection = { ...STRUCTURE_DEFAULTS, project: NO_WORK_ITEM };
const sameSel = (a: StructureSelection, b: StructureSelection) => STRUCTURE_ROWS.every((r) => a[r] === b[r]);

/** "Project Work Item Mode", worded with the Project Work Type's name ({T}). Below the Project row; see the frontend brief. */
const itemModeOptions = (t: string): SelectOption<ProjectItemMode>[] => [
  { value: 'create_per_project', label: `Create a new ${t} for each project`, description: 'Automatic, named after the project' },
  { value: 'link_existing', label: `Project owner links an existing ${t}`, description: 'Nothing is created in Jira' },
  { value: 'owner_decides', label: 'Project owner decides', description: `Create a new ${t} or link an existing one` },
  { value: 'one_for_all', label: `One ${t} for all projects`, description: 'Every project’s work goes under it' },
];
const itemModeNote = (m: ProjectItemMode, t: string): string => ({
  create_per_project: `Project owners just click Link to Jira. A new ${t} is created, named after the project.`,
  link_existing: `Project owners must pick an existing ${t} in Project settings → Jira. The project doesn’t sync until they do.`,
  owner_decides: `Project owners choose in Project settings → Jira. With no ${t} linked, a new one is created on sync.`,
  one_for_all: `All projects share this ${t}. Project owners just click Link to Jira.`,
}[m]);

function hint(r: StructureRowState, types: JiraWorkType[]): string {
  const t = types.find((x) => x.id === r.value);
  if (r.row === 'project') return r.value === 'no_work_item' ? 'Projects don’t become a Jira work item.' : t ? `One ${t.name} per project.` : '';
  if (r.row === 'phase') return r.value === 'stays_phase' ? 'Tasks sit directly under the project.' : t ? `One ${t.name} per phase.` : '';
  if (r.row === 'task') return t ? `Each task becomes a ${t.name}.` : '';
  return r.value === 'dont_sync' ? 'Subtasks stay in Rocketlane.' : t ? `Each subtask becomes a ${t.name}.` : '';
}

export function MappingsTab() {
  const scope = useJiraScope();
  const defaults = scope.projectName ? PROJECT_SPACE_DEFAULTS : STRUCTURE_DEFAULTS;
  const sq = useStructure();
  const spacesQ = useSpaces(!sq.isPending);
  const qc = useQueryClient();
  const toast = useToast();
  const v = sq.data;

  // The form: the space and the four rows, starting from the saved values (re-applied after every load or save).
  const [space, setSpace] = useState<string | null>(null);
  const [sel, setSel] = useState<StructureSelection>(defaults);
  const [reselect, setReselect] = useState<Set<StructureRow>>(new Set());
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [itemMode, setItemMode] = useState<ProjectItemMode>(DEFAULT_PROJECT_ITEM_MODE);
  const [sharedId, setSharedId] = useState('');
  const [savingSpace, setSavingSpace] = useState(false);
  // Save space only saves the space: the structure being edited stays on screen (it is saved with Save changes).
  const keepForm = useRef(false);
  useEffect(() => {
    if (!v) return;
    if (keepForm.current) { keepForm.current = false; setSpace(v.saved.space || null); return; }
    setSpace(v.saved.space || null);
    setSel(withDefaults(v.saved, defaults));
    setItemMode(v.projectItem?.mode ?? DEFAULT_PROJECT_ITEM_MODE);
    setSharedId(v.projectItem?.sharedId ?? '');
    setReselect(new Set());
    setErrors([]);
  }, [v]);

  const wq = useWorkTypes(space);
  const types = wq.data;

  // Recompute the rows whenever the work types or a row change; a choice that is no longer allowed is cleared and flagged.
  const resolved = useMemo(() => (types ? resolveStructure(types, sel) : null), [types, sel]);
  useEffect(() => {
    if (!resolved || sameSel(resolved.selection, sel)) return;
    setReselect((f) => { const n = new Set(f); for (const r of resolved.rows) if (r.reselect) n.add(r.row); return n; });
    setSel(resolved.selection);
  }, [resolved, sel]);

  const changeSpace = (next: string) => {
    if (next === space) return;
    setSpace(next);
    setSel(defaults);       // the Structure reloads for the new space and starts over
    setSharedId('');        // an item of the old space
    setReselect(new Set());
    setErrors([]);
  };
  const changeRow = (row: StructureRow, value: string) => {
    if (row === 'project' && value !== sel.project) setSharedId('');   // the old item has the wrong work type
    setSel((s) => ({ ...s, [row]: value }));
    setReselect((f) => { if (!f.has(row)) return f; const n = new Set(f); n.delete(row); return n; });
    setErrors([]);
  };

  if (sq.isLoading) return <div className="jr-proto" data-testid="jira-mappings-loading"><Skeleton h={22} w={220} /><Skeleton h={40} w={460} r={8} /><Skeleton h={160} r={10} /></div>;
  if (sq.isError || !v) {
    return (
      <div className="jr-proto" data-testid="jira-mappings-error">
        <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the mapping from Refold. {(sq.error as Error | null)?.message}</Banner>
        <div><Button variant="secondary" loading={sq.isFetching} onClick={() => void sq.refetch()}>Try again</Button></div>
      </div>
    );
  }

  const rows = resolved?.rows ?? null;
  const blockers = rows ? structureBlockers(rows) : [];
  const noTask = rows?.find((r) => r.row === 'task')?.allowed.length === 0;
  const savedSel = withDefaults(v.saved, defaults);
  // Below the Project row: only for one space for all projects (not a project's own space) with a real Project Work Type.
  const itemType = types?.find((t) => t.id === sel.project) ?? null;
  const showItem = !scope.projectName && !!v.projectItem?.available && !!itemType;
  const itemDirty = showItem && (itemMode !== (v.projectItem?.mode ?? DEFAULT_PROJECT_ITEM_MODE) || (itemMode === 'one_for_all' && sharedId !== (v.projectItem?.sharedId ?? '')));
  const needsShared = showItem && itemMode === 'one_for_all' && !sharedId;
  const dirty = (space ?? '') !== v.saved.space || !sameSel(sel, savedSel) || itemDirty;
  const canSave = !!space && !!types && !wq.isError && blockers.length === 0 && v.missing.length === 0 && dirty && !saving && !needsShared;
  // The search runs on the saved Jira Space: a new space must be saved first (Save space).
  const searchReady = !!v.projectItem?.search && space === v.saved.space;
  const spaceDirty = !!space && space !== v.saved.space;

  const saveSpace = async () => {
    if (!space) return;
    setSavingSpace(true);
    try {
      const view = await api<StructureView>('/app/refold/jira/space', { method: 'POST', json: { space_id: space } });
      keepForm.current = true;
      qc.setQueryData(STRUCTURE_KEY, view);
      void qc.invalidateQueries({ queryKey: ['refold', 'jira-field-mapping'] });
      void qc.invalidateQueries({ queryKey: ['refold', 'jira-work-items'] });
      toast.show(`Jira space saved: ${spaceName}.`, 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setSavingSpace(false);
  };
  const spaceName = spacesQ.data?.find((x) => x.value === space)?.name ?? space ?? '';

  const save = async () => {
    if (!space) return;
    setSaving(true);
    setErrors([]);
    try {
      const item = showItem ? { project_item_mode: itemMode, ...(itemMode === 'one_for_all' ? { shared_project_work_item: sharedId } : {}) } : {};
      const r = await api<SaveResult>('/app/refold/jira/structure', { method: 'POST', json: { space_id: space, ...sel, ...item } });
      if (!r.valid) setErrors(r.errors);
      else {
        const { valid: _v, ...view } = r;
        qc.setQueryData(STRUCTURE_KEY, view);         // re-applies the saved values to the form
        void qc.invalidateQueries({ queryKey: ['refold', 'jira-field-mapping'] });   // its tabs follow the Structure
        toast.show('Jira space and structure saved.', 'success');
      }
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setSaving(false);
  };
  const discard = () => {
    setSpace(v.saved.space || null); setSel(savedSel); setReselect(new Set()); setErrors([]);
    setItemMode(v.projectItem?.mode ?? DEFAULT_PROJECT_ITEM_MODE); setSharedId(v.projectItem?.sharedId ?? '');
  };

  const spaceOptions: SelectOption[] = (spacesQ.data ?? []).map((x) => ({ value: x.value, label: x.name }));
  if (space && spacesQ.data && !spaceOptions.some((o) => o.value === space)) spaceOptions.unshift({ value: space, label: `Space ${space}`, description: 'Saved; not in the list from Jira' });

  return (
    <div className="jr-proto" data-testid="jira-mappings">
      <div className="jr-sec">
        <h2>Mappings</h2>
        <p className="jr-lead">
          {scope.projectName ? <>How <b>{scope.projectName}</b> maps to Jira: its own space and structure.</> : 'How every project maps to Jira: the space and the structure.'}
          {' '}Saved in the Refold project <b>{v.projectName}</b>.
        </p>
        <p className="jr-cfg-line" data-testid="jira-mapping-config-id">
          <span className="jr-cfg-tag" data-resolved={v.resolvedBy}>{RESOLVED[v.resolvedBy]}</span>
          <span className="jr-muted">Config ID</span> <code>{v.configId}</code>
        </p>
        {v.missing.length > 0 && (
          <Banner tone="warning" icon={<AlertCircle size={16} />}>
            The Refold project is missing {v.missing.join(', ')}. Add {v.missing.length === 1 ? 'it' : 'them'} in Refold to save this mapping.
          </Banner>
        )}
      </div>

      {/* Section 1: Jira space */}
      <div className="jr-sec" data-testid="jira-space-section">
        <h3 className="jr-h3">Jira space</h3>
        <p className="jr-lead">{scope.projectName ? `${scope.projectName}’s work is created and synced in this space.` : 'Every linked project writes to this space.'}</p>
        {spacesQ.isError
          ? <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the Jira spaces. {(spacesQ.error as Error).message} <button type="button" className="jr-link" onClick={() => void spacesQ.refetch()}>Try again</button></Banner>
          : (
            <div className="jr-mp-space">
              <Select aria-label="Jira space" value={space} options={spaceOptions} onChange={changeSpace} searchable={spaceOptions.length > 8}
                placeholder={spacesQ.isLoading ? 'Loading spaces…' : 'Choose a space'} disabled={spacesQ.isLoading || saving || savingSpace} />
              <Button variant="primary" disabled={!spaceDirty || saving || v.missing.length > 0} loading={savingSpace} onClick={() => void saveSpace()} data-testid="jira-space-save">Save space</Button>
            </div>
          )}
        {spaceDirty && v.saved.space && (
          <p className="jr-help" data-testid="jira-space-change-note">Saving a new space clears the saved work types, which belong to the old space. Choose them again below.</p>
        )}
        {space && (
          <div className="jr-mp-types" data-testid="jira-work-types">
            {wq.isLoading && <div data-testid="jira-work-types-loading"><p className="jr-muted jr-mp-types-cap">Loading work types from Jira…</p><Skeleton h={18} w={260} /></div>}
            {wq.isError && (
              <div data-testid="jira-work-types-error">
                <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the work types of this space. {(wq.error as Error).message}</Banner>
                <div style={{ marginTop: 8 }}><Button variant="secondary" size="sm" loading={wq.isFetching} onClick={() => void wq.refetch()}>Try again</Button></div>
              </div>
            )}
            {types && <WorkTypeLevels spaceName={spaceName} types={types} />}
          </div>
        )}
      </div>

      <div className="jr-divider" role="separator" />

      {/* Section 2: Structure */}
      <div className="jr-sec" data-testid="jira-structure-section">
        <h3 className="jr-h3">Project, phase, task and subtask</h3>
        {!space && <p className="jr-muted">Choose a Jira space first.</p>}
        {space && wq.isLoading && <div className="jr-mp-loading"><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /></div>}
        {space && rows && types && (
          <>
            <table className="jr-mp-table" data-testid="jira-structure">
              <thead><tr><th>Rocketlane</th><th aria-hidden /><th>Jira</th><th aria-hidden /></tr></thead>
              <tbody>
                {rows.map((r) => [
                  <StructureRowView key={r.row} r={r} types={types} reselect={reselect.has(r.row)} onChange={(val) => changeRow(r.row, val)} disabled={saving}
                    note={r.row === 'project' && showItem && itemType ? PROJECT_ITEM_HINT[itemMode](itemType.name) : undefined} />,
                  r.row === 'project' && showItem && itemType && (
                    <tr key="project-item" className="jr-mp-subrow" data-testid="jira-project-item">
                      <td className="jr-mp-fn jr-mp-subfn"><span className="jr-muted" aria-hidden>↳</span> Which {itemType.name}</td>
                      <td aria-hidden />
                      <td className="jr-mp-dd">
                        <Select aria-label={`Which ${itemType.name}`} value={itemMode} options={itemModeOptions(itemType.name)} onChange={setItemMode} disabled={saving} />
                        {itemMode === 'one_for_all' && (
                          searchReady
                            ? <SharedWorkItemPicker workTypeId={itemType.id} typeName={itemType.name} value={sharedId} onChange={setSharedId} disabled={saving} />
                            : <p className="jr-err" data-testid="jira-shared-item-unavailable">
                                {v.projectItem?.search ? `Save the Jira space above (Save space), then choose the ${itemType.name}.` : 'The Refold project has no "Search Jira Work Items" workflow.'}
                              </p>
                        )}
                      </td>
                      <td className="jr-mp-nt">{itemModeNote(itemMode, itemType.name)}</td>
                    </tr>
                  ),
                ])}
              </tbody>
            </table>
            <p className="jr-help">Only Jira types exactly one level below the row above are listed. A type used by one row is greyed out in the others.</p>
          </>
        )}
        {errors.length > 0 && (
          <div className="jr-mp-errors" data-testid="jira-structure-errors" role="alert">
            <Banner tone="danger" icon={<AlertCircle size={16} />}>
              Refold rejected this structure, so nothing was saved:
              <ul className="jr-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
            </Banner>
          </div>
        )}
      </div>

      {/* Section 3: Save */}
      <div className="jr-proto-actions">
        <Button variant="primary" disabled={!canSave || savingSpace} loading={saving} onClick={() => void save()} data-testid="jira-mappings-save">Save changes</Button>
        {dirty && <Button variant="secondary" disabled={saving} onClick={discard}>Discard</Button>}
        {dirty && rows && blockers.length > 0 && !noTask && <span className="jr-muted jr-mp-why">{blockers[0]}.</span>}
        {dirty && blockers.length === 0 && needsShared && itemType && <span className="jr-muted jr-mp-why" data-testid="jira-shared-item-why">Choose the {itemType.name} all projects share.</span>}
      </div>
    </div>
  );
}

function WorkTypeLevels({ spaceName, types }: { spaceName: string; types: JiraWorkType[] }) {
  if (!types.length) return <p className="jr-muted">This space has no work types.</p>;
  const sorted = sortWorkTypes(types);
  const levels = [...new Set(sorted.map((t) => t.level))];
  return (
    <>
      <p className="jr-muted jr-mp-types-cap">Work types in {spaceName}, read live from Jira</p>
      {levels.map((l) => (
        <div className="jr-mp-level" key={l}>
          <span className="jr-muted">Level {l}</span>
          <span className="jr-mp-chips">{sorted.filter((t) => t.level === l).map((t) => <span className="jr-mp-chip" key={t.id}>{t.name}</span>)}</span>
        </div>
      ))}
    </>
  );
}

/** The Project row's note when the project's work item choice is shown. */
const PROJECT_ITEM_HINT: Record<ProjectItemMode, (t: string) => string> = {
  create_per_project: (t) => `One ${t} per project.`,
  link_existing: (t) => `Each project links an existing ${t}.`,
  owner_decides: (t) => `One ${t} per project, new or existing.`,
  one_for_all: (t) => `All projects share one ${t}.`,
};

function StructureRowView({ r, types, reselect, onChange, disabled, note }: { r: StructureRowState; types: JiraWorkType[]; reselect: boolean; onChange: (v: string) => void; disabled: boolean; note?: string }) {
  const noTask = r.row === 'task' && r.allowed.length === 0;
  const options: SelectOption[] = [
    ...(r.special ? [{ value: r.special.value, label: r.special.label }] : []),
    ...r.allowed.map((t) => ({
      value: t.id, label: workTypeLabel(t),
      ...(r.usedBy[t.id] ? { disabled: true, disabledReason: `Used by ${ROW_NAME[r.usedBy[t.id]!]}` } : {}),
    })),
  ];
  return (
    <tr data-testid={`jira-structure-${r.row}`}>
      <td className="jr-mp-fn">{ROW_NAME[r.row]}</td>
      <td className="jr-muted" aria-hidden><ArrowRight size={14} /></td>
      <td className="jr-mp-dd">
        <Select aria-label={`${ROW_NAME[r.row]} work type`} value={r.value || null} options={options} onChange={onChange}
          disabled={disabled || noTask} invalid={reselect || noTask} placeholder={noTask ? 'No valid work type for this structure' : 'Select…'} />
        {reselect && <div className="jr-err" data-testid={`jira-reselect-${r.row}`}>Please re-select</div>}
        {noTask && <div className="jr-err" data-testid="jira-no-task-type">No valid work type for this structure</div>}
      </td>
      <td className="jr-mp-nt">{note ?? hint(r, types)}</td>
    </tr>
  );
}
