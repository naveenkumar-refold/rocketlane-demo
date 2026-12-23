/**
 * Field mapping on the Jira page ("One space for all projects"): one tab per Rocketlane level whose Work Type is a real Jira work type.
 *
 * A tab's options come from the Refold workflow "Jira Field Mapping Options API" ({level, space_id, work_type_id}); Save validates with
 * "Jira Field Mapping Validate API" and writes the payload plus `version: 1` as a JSON object into the level's "<Level> Field Mapping"
 * config field. Everything here is the UI's live logic (pure functions, no I/O); the server's Validate call is the final check.
 */
import { DONT_SYNC, NO_WORK_ITEM, STAYS_PHASE, type JiraWorkType, type StructureRow, type StructureSelection } from './jira-structure.js';

export type FieldLevel = StructureRow;
export const FIELD_LEVELS: FieldLevel[] = ['project', 'phase', 'task', 'subtask'];
export const FIELD_LEVEL_NAME: Record<FieldLevel, string> = { project: 'Project', phase: 'Phase', task: 'Task', subtask: 'Subtask' };

/** The whole mapping's direction. */
export type SyncDirection = 'both' | 'rl_to_jira' | 'jira_to_rl';
/** A row's direction. */
export type RowDirection = SyncDirection | 'dont_sync';
export const SYNC_DIRECTIONS: Array<{ value: SyncDirection; label: string }> = [
  { value: 'both', label: 'Both ways' },
  { value: 'rl_to_jira', label: 'Rocketlane → Jira' },
  { value: 'jira_to_rl', label: 'Jira → Rocketlane' },
];
export const ROW_DIRECTIONS: Array<{ value: RowDirection; label: string }> = [...SYNC_DIRECTIONS, { value: 'dont_sync', label: 'Don’t sync' }];
export const DEFAULT_SYNC_DIRECTION: SyncDirection = 'both';
export const isSyncDirection = (x: unknown): x is SyncDirection => x === 'both' || x === 'rl_to_jira' || x === 'jira_to_rl';
export const isRowDirection = (x: unknown): x is RowDirection => isSyncDirection(x) || x === 'dont_sync';
/** Whether a row with this direction writes to the Jira field. */
export const writesJira = (d: RowDirection) => d === 'both' || d === 'rl_to_jira';
/** Whether a row with this direction writes to the Rocketlane field. */
export const writesRocketlane = (d: RowDirection) => d === 'both' || d === 'jira_to_rl';

export interface FieldValue { id: string; name: string }
export interface RocketlaneFieldOption { id: string; name: string; type: string; custom: boolean; values?: FieldValue[] }
export interface JiraFieldOption { id: string; name: string; type: string; required: boolean; read_only: boolean; custom: boolean; values?: FieldValue[] }
/** value_map on a row: Rocketlane value id -> Jira value id, and Jira value id -> Rocketlane value id. */
export interface FieldValueMap { rl_to_jira?: Record<string, string>; jira_to_rl?: Record<string, string> }
/** A mapping row as sent to Validate and saved. Extra keys from the workflow's defaults (e.g. `values: "by_category"`) are kept. */
export interface FieldMappingRow { rl: string; jira: string; direction: RowDirection; value_map?: FieldValueMap; [extra: string]: unknown }

/** Output of "Jira Field Mapping Options API". */
export interface FieldMappingOptions {
  level: FieldLevel;
  mapped: boolean;
  work_type_id: string;
  rocketlane_fields: RocketlaneFieldOption[];
  jira_fields: JiraFieldOption[];
  /** Rocketlane field type -> the Jira field types it may map to. */
  compatibility: Record<string, string[]>;
  defaults: FieldMappingRow[];
  warnings: string[];
}

/** Payload of "Jira Field Mapping Validate API"; saved (plus version: 1) as the level's config value. */
export interface FieldMappingPayload {
  level: FieldLevel;
  space_id: string;
  work_type_id: string;
  mapping_direction: SyncDirection;
  rows: FieldMappingRow[];
  defaults_for_unmapped: Record<string, string>;
}
export interface SavedFieldMapping extends FieldMappingPayload { version: 1 }
export interface FieldMappingValidation { valid: boolean; errors: string[]; warnings: string[] }

// ---------------------------------------------------------------- tabs

export interface FieldMappingTab { level: FieldLevel; workTypeId: string; workTypeName: string; label: string }

/** A Work Type config value that is a Jira work type id (not no_work_item / stays_phase / dont_sync / empty). */
export const isRealWorkType = (v: string | null | undefined): v is string => !!v && !!v.trim() && ![NO_WORK_ITEM, STAYS_PHASE, DONT_SYNC].includes(v.trim());

/** One tab per level with a real work type, labelled "<Level> ⇄ <work type name>" (the id when the space no longer has that type). */
export function fieldMappingTabs(sel: StructureSelection, workTypes: JiraWorkType[]): FieldMappingTab[] {
  return FIELD_LEVELS.filter((l) => isRealWorkType(sel[l])).map((level) => {
    const workTypeId = sel[level].trim();
    const workTypeName = workTypes.find((t) => t.id === workTypeId)?.name ?? workTypeId;
    return { level, workTypeId, workTypeName, label: `${FIELD_LEVEL_NAME[level]} ⇄ ${workTypeName}` };
  });
}

// ---------------------------------------------------------------- saved values

/** Parse a "<Level> Field Mapping" config value. Null when empty or not a mapping. */
export function parseSavedFieldMapping(raw: unknown): SavedFieldMapping | null {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try { v = JSON.parse(raw); } catch { return null; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.rows)) return null;
  const rows = o.rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object').map((r) => ({
    ...r,
    rl: typeof r.rl === 'string' ? r.rl : '',
    jira: typeof r.jira === 'string' ? r.jira : '',
    direction: isRowDirection(r.direction) ? r.direction : 'both',
  })) as FieldMappingRow[];
  const defaults = o.defaults_for_unmapped && typeof o.defaults_for_unmapped === 'object' && !Array.isArray(o.defaults_for_unmapped)
    ? Object.fromEntries(Object.entries(o.defaults_for_unmapped as Record<string, unknown>).filter(([, x]) => x != null).map(([k, x]) => [k, String(x)]))
    : {};
  return {
    version: 1,
    level: (FIELD_LEVELS as string[]).includes(String(o.level)) ? (o.level as FieldLevel) : 'task',
    space_id: o.space_id == null ? '' : String(o.space_id),
    work_type_id: o.work_type_id == null ? '' : String(o.work_type_id),
    mapping_direction: isSyncDirection(o.mapping_direction) ? o.mapping_direction : DEFAULT_SYNC_DIRECTION,
    rows,
    defaults_for_unmapped: defaults,
  };
}

export interface InitialMapping {
  rows: FieldMappingRow[];
  defaultsForUnmapped: Record<string, string>;
  /** From the saved mapping, when it applies to the current work type. */
  direction: SyncDirection | null;
  /** A mapping was saved for another work type (the Structure changed since): start from defaults, Save required. */
  needsRemap: boolean;
  /** No saved mapping at all (starting from the workflow's defaults). */
  fromDefaults: boolean;
}

/** Starting rows: the saved mapping if its work_type_id matches the level's current Work Type, else the workflow's defaults. */
export function initialMapping(options: Pick<FieldMappingOptions, 'defaults'>, saved: SavedFieldMapping | null, currentWorkTypeId: string): InitialMapping {
  const fromDefaults = (): FieldMappingRow[] => options.defaults.map((d) => ({ ...d, direction: isRowDirection(d.direction) ? d.direction : 'both' }));
  if (saved && saved.work_type_id === currentWorkTypeId) {
    return { rows: saved.rows.map((r) => ({ ...r })), defaultsForUnmapped: { ...saved.defaults_for_unmapped }, direction: saved.mapping_direction, needsRemap: false, fromDefaults: false };
  }
  return { rows: fromDefaults(), defaultsForUnmapped: {}, direction: null, needsRemap: !!saved, fromDefaults: true };
}

// ---------------------------------------------------------------- live rules

/** A Rocketlane field's values. A yes_no field has the implicit values true / false. */
export function rocketlaneValues(f: RocketlaneFieldOption | null | undefined): FieldValue[] {
  if (!f) return [];
  if (f.values?.length) return f.values;
  if (f.type === 'yes_no') return [{ id: 'true', name: 'Yes' }, { id: 'false', name: 'No' }];
  return [];
}

/** Jira fields a Rocketlane field may map to: those whose type is in compatibility[<its type>]. None when the field is unknown. */
export function compatibleJiraFields(o: Pick<FieldMappingOptions, 'jira_fields' | 'compatibility'>, rl: RocketlaneFieldOption | null | undefined): JiraFieldOption[] {
  if (!rl) return [];
  const ok = o.compatibility[rl.type] ?? [];
  return o.jira_fields.filter((j) => ok.includes(j.type));
}
export const isCompatible = (o: Pick<FieldMappingOptions, 'compatibility'>, rl: RocketlaneFieldOption, j: JiraFieldOption) => (o.compatibility[rl.type] ?? []).includes(j.type);

/** The directions a row may use: the mapping's direction (or all four when it syncs both ways); a read-only Jira field locks to jira_to_rl. */
export function allowedDirections(mapping: SyncDirection, jira: JiraFieldOption | null | undefined): RowDirection[] {
  const base: RowDirection[] = mapping === 'both' ? ['both', 'rl_to_jira', 'jira_to_rl', 'dont_sync'] : [mapping, 'dont_sync'];
  if (jira?.read_only) return base.includes('jira_to_rl') ? ['jira_to_rl'] : ['dont_sync'];
  return base;
}
/** The direction to use when `d` is not allowed: the mapping's own direction if allowed, else the first allowed one. */
export function coerceDirection(d: RowDirection, mapping: SyncDirection, jira: JiraFieldOption | null | undefined): RowDirection {
  const a = allowedDirections(mapping, jira);
  if (a.includes(d)) return d;
  return a.includes(mapping) ? mapping : a[0];
}

/** A row mapping the Rocketlane status to Jira's status: its values come from "Jira Status Values API" (see StatusValues), not the options. */
export function isStatusRow(rl: RocketlaneFieldOption | null | undefined, jira: JiraFieldOption | null | undefined): boolean {
  return !!rl && !!jira && rl.id === 'status' && (jira.type === 'status' || jira.id === 'status');
}

/** Whether "Map values" is offered: a status row, or both fields have values. */
export function canMapValues(rl: RocketlaneFieldOption | null | undefined, jira: JiraFieldOption | null | undefined): boolean {
  if (isStatusRow(rl, jira)) return true;
  if (!rl || !jira || jira.type === 'status' || jira.id === 'status' || rl.id === 'status') return false;
  return rocketlaneValues(rl).length > 0 && (jira.values?.length ?? 0) > 0;
}

// ---------------------------------------------------------------- status values

/** A status category: Jira's To Do / In Progress / Done (keys new / indeterminate / done), Rocketlane's To do / In progress / Completed. */
export type StatusCategory = 'todo' | 'in_progress' | 'done';
export const STATUS_CATEGORY_NAME: Record<StatusCategory, string> = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' };
/** A status: Rocketlane's number or Jira's status id, its name, and its category (null when unknown). */
export interface StatusValue { id: string; name: string; category: StatusCategory | null }
/** Both status lists of a level and work type ("Jira Status Values API"). */
export interface StatusValues { rocketlane: StatusValue[]; jira: StatusValue[] }

/** A category from what Jira or Rocketlane call it (Jira's key or name, Rocketlane's label); null when it's none of the three. */
export function statusCategory(raw: unknown): StatusCategory | null {
  const s = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['new', 'todo', 'to_do', 'not_started', 'open'].includes(s)) return 'todo';
  if (['indeterminate', 'in_progress', 'inprogress', 'started'].includes(s)) return 'in_progress';
  if (['done', 'completed', 'complete', 'closed'].includes(s)) return 'done';
  return null;
}
/** Rocketlane's built-in task statuses: 1 To do, 2 In progress, 3 Completed. A status the workflow gives no category for uses these. */
export const ROCKETLANE_STATUS_CATEGORY: Record<string, StatusCategory> = { '1': 'todo', '2': 'in_progress', '3': 'done' };

/**
 * The category default of each status ("Default (by category)"): what a status maps to when its row has no entry in value_map.
 * Jira → Rocketlane: the Rocketlane status of the Jira status's category (the built-in one, 1 / 2 / 3, when it's in the list; else the
 * first of that category). Rocketlane → Jira: the first Jira status of the category, in Jira's order. Null: no status of that category
 * (or the status has none), so the sync leaves the status as it is.
 */
export function statusDefaults(v: StatusValues): { rl_to_jira: Record<string, string | null>; jira_to_rl: Record<string, string | null> } {
  const rlFor = (c: StatusCategory | null): string | null => {
    if (!c) return null;
    const builtIn = v.rocketlane.find((r) => ROCKETLANE_STATUS_CATEGORY[r.id] === c && r.category === c);
    return (builtIn ?? v.rocketlane.find((r) => r.category === c))?.id ?? null;
  };
  const jiraFor = (c: StatusCategory | null) => (c ? v.jira.find((j) => j.category === c)?.id ?? null : null);
  return {
    rl_to_jira: Object.fromEntries(v.rocketlane.map((r) => [r.id, jiraFor(r.category)])),
    jira_to_rl: Object.fromEntries(v.jira.map((j) => [j.id, rlFor(j.category)])),
  };
}

export interface JiraOptionState { field: JiraFieldOption; compatible: boolean; /** Another row already writes to it (no double writes). */ usedBy: number | null }

export interface FieldRowState {
  index: number;
  /** The row after the live rules (direction coerced; Jira field cleared when incompatible with a known Rocketlane field). */
  row: FieldMappingRow;
  rlField: RocketlaneFieldOption | null;
  jiraField: JiraFieldOption | null;
  /** The saved row points to a field that is no longer in the options ("Field no longer available"). */
  rlMissing: boolean;
  jiraMissing: boolean;
  /** Jira dropdown options: compatible fields, with `usedBy` set for those another row writes to. */
  jiraOptions: JiraOptionState[];
  directions: RowDirection[];
  directionLocked: boolean;
  mapValues: boolean;
  /** Per-row problems shown inline. */
  issues: string[];
}

/** Which row (index) writes to each Jira field, first one wins. Rows whose Rocketlane field is not set don't count. */
function writers(rows: FieldMappingRow[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  rows.forEach((r, i) => { if (r.jira && writesJira(r.direction)) m.set(r.jira, [...(m.get(r.jira) ?? []), i]); });
  return m;
}

/**
 * Apply the live rules to every row. Rows keep fields that are no longer in the options (flagged missing); a Jira field that isn't
 * compatible with the (known) Rocketlane field is cleared; the direction is coerced into what the mapping direction and a read-only
 * Jira field allow. Returns the row states and the normalised rows.
 */
export function resolveFieldRows(o: FieldMappingOptions, mapping: SyncDirection, input: FieldMappingRow[]): { rows: FieldRowState[]; normalised: FieldMappingRow[] } {
  const rlById = new Map(o.rocketlane_fields.map((f) => [f.id, f]));
  const jById = new Map(o.jira_fields.map((f) => [f.id, f]));
  const normalised = input.map((r) => {
    const rl = r.rl ? rlById.get(r.rl) ?? null : null;
    const j = r.jira ? jById.get(r.jira) ?? null : null;
    const jira = rl && j && !isCompatible(o, rl, j) ? '' : r.jira;
    const direction = coerceDirection(r.direction, mapping, jira ? j : null);
    return jira === r.jira && direction === r.direction ? r : { ...r, jira, direction };
  });
  const w = writers(normalised);
  const rows = normalised.map((row, index): FieldRowState => {
    const rlField = row.rl ? rlById.get(row.rl) ?? null : null;
    const jiraField = row.jira ? jById.get(row.jira) ?? null : null;
    const rlMissing = !!row.rl && !rlField;
    const jiraMissing = !!row.jira && !jiraField;
    const jiraOptions = compatibleJiraFields(o, rlField).map((field) => {
      const other = (w.get(field.id) ?? []).find((i) => i !== index);
      return { field, compatible: true, usedBy: other ?? null };
    });
    const directions = allowedDirections(mapping, jiraField);
    const issues: string[] = [];
    if (rlMissing || jiraMissing) issues.push('Field no longer available');
    if (!row.rl) issues.push('Choose a Rocketlane field');
    else if (!row.jira) issues.push('Choose a Jira field');
    const ws = row.jira && writesJira(row.direction) ? w.get(row.jira) ?? [] : [];
    if (ws.length > 1 && ws[0] !== index) issues.push(`${jiraField?.name ?? row.jira} is already written by another row`);
    return { index, row, rlField, jiraField, rlMissing, jiraMissing, jiraOptions, directions, directionLocked: directions.length === 1, mapValues: canMapValues(rlField, jiraField), issues };
  });
  return { rows, normalised };
}

/** Required Jira fields that no row writes to (direction both or rl_to_jira): each needs a default value. */
export function requiredUnmapped(o: Pick<FieldMappingOptions, 'jira_fields'>, rows: FieldMappingRow[]): JiraFieldOption[] {
  return o.jira_fields.filter((j) => j.required && !rows.some((r) => r.rl && r.jira === j.id && writesJira(r.direction)));
}

/**
 * What stops Save on the client (instant feedback; the server's Validate is the final check). Rows pointing to fields that are no
 * longer available do NOT block here: Validate's error does.
 */
export function fieldMappingBlockers(o: FieldMappingOptions, state: FieldRowState[], defaultsForUnmapped: Record<string, string>): string[] {
  const out: string[] = [];
  state.forEach((s) => {
    const n = `Row ${s.index + 1}`;
    if (!s.row.rl) out.push(`${n}: choose a Rocketlane field`);
    else if (!s.row.jira) out.push(`${n}: choose a Jira field`);
  });
  const w = writers(state.map((s) => s.row));
  for (const [jira, idx] of w) {
    if (idx.length > 1) out.push(`${o.jira_fields.find((j) => j.id === jira)?.name ?? jira} is written by more than one row`);
  }
  for (const j of requiredUnmapped(o, state.map((s) => s.row))) {
    if (!defaultsForUnmapped[j.id]?.trim()) out.push(`${j.name} is required in Jira: map it or set a default value`);
  }
  return out;
}

/** Keep only the value_map directions the row syncs in; drop empty entries and an empty value_map. */
export function cleanValueMap(row: FieldMappingRow): FieldMappingRow {
  const { value_map, ...rest } = row;
  if (!value_map) return row;
  const keep = (k: keyof FieldValueMap, on: boolean) => {
    const m = on ? Object.fromEntries(Object.entries(value_map[k] ?? {}).filter(([a, b]) => a && b)) : {};
    return Object.keys(m).length ? m : undefined;
  };
  const r2j = keep('rl_to_jira', writesJira(row.direction));
  const j2r = keep('jira_to_rl', writesRocketlane(row.direction));
  if (!r2j && !j2r) return rest as FieldMappingRow;
  return { ...rest, value_map: { ...(r2j ? { rl_to_jira: r2j } : {}), ...(j2r ? { jira_to_rl: j2r } : {}) } } as FieldMappingRow;
}

/** The Validate payload (also what is saved, plus version: 1). defaults_for_unmapped keeps only required fields no row writes to. */
export function buildFieldMappingPayload(args: {
  options: FieldMappingOptions; level: FieldLevel; spaceId: string; workTypeId: string; direction: SyncDirection;
  rows: FieldMappingRow[]; defaultsForUnmapped: Record<string, string>;
}): FieldMappingPayload {
  const rows = args.rows.map(cleanValueMap);
  const need = new Set(requiredUnmapped(args.options, rows).map((j) => j.id));
  const defaults = Object.fromEntries(Object.entries(args.defaultsForUnmapped).filter(([k, v]) => need.has(k) && v.trim()).map(([k, v]) => [k, v.trim()]));
  return { level: args.level, space_id: args.spaceId, work_type_id: args.workTypeId, mapping_direction: args.direction, rows, defaults_for_unmapped: defaults };
}
