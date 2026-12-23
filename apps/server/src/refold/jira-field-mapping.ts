import { badRequest } from '../lib/errors.js';
import {
  fieldMappingTabs, FIELD_LEVELS, isRowDirection, isSyncDirection, parseSavedFieldMapping, ROCKETLANE_STATUS_CATEGORY, statusCategory,
  type FieldLevel, type StatusValue, type StatusValues, type FieldMappingOptions, type FieldMappingPayload, type FieldMappingRow, type FieldMappingTab, type FieldValue,
  type JiraFieldOption, type JiraWorkType, type RocketlaneFieldOption, type SavedFieldMapping, type StructureSelection, type SyncDirection,
} from '@rl/shared';
import { RefoldError } from './errors.js';
import { updateProjectConfig } from './project.js';
import {
  badWorkflowOutput, callRefoldWorkflow, configFieldsByName, needWorkflow, runWorkTypes, STRUCTURE_FIELDS, STRUCTURE_WORKFLOWS, workflowContext,
} from './jira-structure.js';
import type { RefoldEnv } from './env.js';
import { forgetLookups } from './request-cache.js';

/**
 * Field Mapping on the Jira page's Mappings tab (after Jira Space + Structure): one tab per Rocketlane level mapped to a real Jira work
 * type. Options come from "Jira Field Mapping Options API" ({level, space_id, work_type_id}); Save runs "Jira Field Mapping Validate API"
 * with the payload and, when valid (and either without warnings or forced), writes `{version: 1, ...payload}` as a JSON object into the
 * level's "<Level> Field Mapping" config field. Workflows and fields are found by name.
 */
export const FIELD_MAPPING_WORKFLOWS = { options: 'Jira Field Mapping Options API', validate: 'Jira Field Mapping Validate API' } as const;
/** Optional: both status lists for a status row's "Map values" (see getStatusValues). */
export const STATUS_VALUES_WORKFLOW = 'Jira Status Values API';
export const FIELD_MAPPING_FIELDS: Record<FieldLevel, string> = {
  project: 'Project Field Mapping', phase: 'Phase Field Mapping', task: 'Task Field Mapping', subtask: 'Subtask Field Mapping',
};

export interface FieldMappingView {
  configId: string;
  /** The saved Jira Space ('' if none). */
  spaceId: string;
  /** The saved Project / Phase / Task / Subtask Work Type values ('' when unset). */
  structure: StructureSelection;
  tabs: FieldMappingTab[];
  /** When the work types call failed: tabs are still built (names fall back to ids) and this holds the message. */
  workTypesError: string | null;
  saved: Record<FieldLevel, SavedFieldMapping | null>;
  /** mapping_direction of the first saved mapping (level order) among the current tabs, else of any saved mapping, else 'both'. */
  mappingDirection: SyncDirection;
  /** Config fields / workflows the Refold project is missing. */
  missing: string[];
}

/** Structure fields (keys as in STRUCTURE_FIELDS) and the four mapping fields (keys `map_<level>`), read in one go. */
const ALL_FIELDS = { ...STRUCTURE_FIELDS, ...Object.fromEntries(FIELD_LEVELS.map((l) => [`map_${l}`, FIELD_MAPPING_FIELDS[l]])) } as Record<keyof typeof STRUCTURE_FIELDS | `map_${FieldLevel}`, string>;
type AllKey = keyof typeof ALL_FIELDS;
const isLevel = (x: unknown): x is FieldLevel => typeof x === 'string' && (FIELD_LEVELS as string[]).includes(x);
const errMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------- view
export async function getFieldMappingView(env: RefoldEnv): Promise<FieldMappingView> {
  const [{ v, ids, saved: values }, ctx] = await Promise.all([configFieldsByName<AllKey>(env, ALL_FIELDS), workflowContext(env)]);
  const structure: StructureSelection = { project: values.project, phase: values.phase, task: values.task, subtask: values.subtask };
  const spaceId = values.space.trim();

  let workTypes: JiraWorkType[] = [];
  let workTypesError: string | null = null;
  if (spaceId) {
    try { workTypes = (await runWorkTypes(ctx, spaceId)).workTypes; } catch (e) { workTypesError = errMessage(e); }
  }
  const tabs = fieldMappingTabs(structure, workTypes);
  const saved = Object.fromEntries(FIELD_LEVELS.map((l) => [l, parseSavedFieldMapping(values[`map_${l}`])])) as Record<FieldLevel, SavedFieldMapping | null>;
  const firstOf = (levels: FieldLevel[]) => levels.map((l) => saved[l]).find((x): x is SavedFieldMapping => !!x)?.mapping_direction;
  const mappingDirection = firstOf(FIELD_LEVELS.filter((l) => tabs.some((t) => t.level === l))) ?? firstOf(FIELD_LEVELS) ?? 'both';

  const missing = [
    ...FIELD_LEVELS.filter((l) => !ids[`map_${l}`]).map((l) => `config field "${FIELD_MAPPING_FIELDS[l]}"`),
    ...[STRUCTURE_WORKFLOWS.workTypes, FIELD_MAPPING_WORKFLOWS.options, FIELD_MAPPING_WORKFLOWS.validate].filter((n) => !ctx.find(n)).map((n) => `workflow "${n}"`),
  ];
  if (missing.length) await forgetLookups(env.client());
  return { configId: v.configId, spaceId, structure, tabs, workTypesError, saved, mappingDirection, missing };
}

// ---------------------------------------------------------------- options
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const bool = (x: unknown, dflt = false) => (typeof x === 'boolean' ? x : x === 'true' ? true : x === 'false' ? false : dflt);
const str = (x: unknown, dflt = '') => (x == null ? dflt : String(x));

function values(raw: unknown): FieldValue[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((x): FieldValue[] => {
    if (typeof x === 'string' || typeof x === 'number') return [{ id: String(x), name: String(x) }];
    if (obj(x) && (x.id != null || x.value != null)) { const id = String(x.id ?? x.value); return [{ id, name: str(x.name ?? x.label ?? x.value, id) }]; }
    return [];
  });
}
const withValues = <T extends object>(f: T, raw: unknown): T => { const vs = values(raw); return vs ? { ...f, values: vs } : f; };

function rocketlaneField(x: unknown): RocketlaneFieldOption[] {
  if (!obj(x) || x.id == null) return [];
  const id = String(x.id);
  return [withValues({ id, name: str(x.name, id), type: str(x.type), custom: bool(x.custom) }, x.values)];
}
function jiraField(x: unknown): JiraFieldOption[] {
  if (!obj(x) || x.id == null) return [];
  const id = String(x.id);
  return [withValues({ id, name: str(x.name, id), type: str(x.type), required: bool(x.required), read_only: bool(x.read_only), custom: bool(x.custom) }, x.values)];
}
/** A default row: rl and jira set; direction a RowDirection ('both' when absent). Extra keys (e.g. `values: "by_category"`) are kept. */
function defaultRow(x: unknown): FieldMappingRow[] {
  if (!obj(x) || x.rl == null || x.jira == null || !String(x.rl) || !String(x.jira)) return [];
  if (x.direction != null && !isRowDirection(x.direction)) return [];
  return [{ ...x, rl: String(x.rl), jira: String(x.jira), direction: isRowDirection(x.direction) ? x.direction : 'both' }];
}

/** The Options workflow's output, normalised. Throws 502 when it is not an object with field lists. */
export function normaliseFieldMappingOptions(out: unknown, req: { level: FieldLevel; work_type_id: string }, workflowName: string = FIELD_MAPPING_WORKFLOWS.options): FieldMappingOptions {
  if (!obj(out)) throw badWorkflowOutput(workflowName, 'no field mapping options');
  const mapped = bool(out.mapped, true);
  if (mapped && !Array.isArray(out.rocketlane_fields) && !Array.isArray(out.jira_fields)) throw badWorkflowOutput(workflowName, 'no field lists');
  const list = <T>(raw: unknown, f: (x: unknown) => T[]) => (Array.isArray(raw) ? raw.flatMap(f) : []);
  const compatibility = obj(out.compatibility)
    ? Object.fromEntries(Object.entries(out.compatibility).map(([k, v]) => [k, Array.isArray(v) ? v.filter((t) => t != null).map(String) : []]))
    : {};
  return {
    level: isLevel(out.level) ? out.level : req.level,
    mapped,
    work_type_id: str(out.work_type_id, req.work_type_id),
    rocketlane_fields: list(out.rocketlane_fields, rocketlaneField),
    jira_fields: list(out.jira_fields, jiraField),
    compatibility,
    defaults: list(out.defaults, defaultRow),
    warnings: Array.isArray(out.warnings) ? out.warnings.filter((w) => w != null).map(String) : [],
  };
}

const param = (q: Record<string, unknown>, k: string) => {
  const x = q[k];
  if (typeof x !== 'string' || !x.trim()) throw badRequest(`${k} is required`, k);
  return x.trim();
};

/** GET options: runs "Jira Field Mapping Options API" with {level, space_id, work_type_id}. */
export async function getFieldMappingOptions(env: RefoldEnv, query: unknown): Promise<FieldMappingOptions> {
  const q = obj(query) ? query : {};
  const level = param(q, 'level');
  if (!isLevel(level)) throw badRequest(`level must be one of ${FIELD_LEVELS.join(', ')}`, 'level');
  const payload = { level, space_id: param(q, 'space_id'), work_type_id: param(q, 'work_type_id') };
  const ctx = await workflowContext(env);
  const w = needWorkflow(ctx, FIELD_MAPPING_WORKFLOWS.options);
  const out = await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, payload);
  return normaliseFieldMappingOptions(out, payload, w.name);
}

// ---------------------------------------------------------------- status values

/** A Rocketlane status `{ value, label, category? }` or a Jira status `{ id, name, category | statusCategory: { key } }`. */
function statusValue(x: unknown, rocketlane: boolean): StatusValue[] {
  if (!obj(x)) return [];
  const id = x.value ?? x.id;
  if (id == null || String(id).trim() === '') return [];
  const sc = obj(x.statusCategory) ? x.statusCategory.key ?? x.statusCategory.name : x.statusCategory;
  const category = statusCategory(x.category ?? sc) ?? (rocketlane ? ROCKETLANE_STATUS_CATEGORY[String(id).trim()] ?? null : null);
  return [{ id: String(id).trim(), name: str(x.label ?? x.name, String(id)), category }];
}
const unique = (xs: StatusValue[]) => xs.filter((x, i) => xs.findIndex((y) => y.id === x.id) === i);

/** "Jira Status Values API"'s output: `{ rocketlane_statuses: [...], jira_statuses: [...] }`. Throws 502 when neither list is there. */
export function normaliseStatusValues(out: unknown): StatusValues {
  if (!obj(out) || (!Array.isArray(out.rocketlane_statuses) && !Array.isArray(out.jira_statuses))) throw badWorkflowOutput(STATUS_VALUES_WORKFLOW, 'no status lists');
  const list = (raw: unknown, rl: boolean) => unique(Array.isArray(raw) ? raw.flatMap((x) => statusValue(x, rl)) : []);
  return { rocketlane: list(out.rocketlane_statuses, true), jira: list(out.jira_statuses, false) };
}

/**
 * GET status values: a status row's "Map values" dialog. Runs "Jira Status Values API" with {level, space_id, work_type_id}: the
 * Rocketlane statuses of the level (number, name, category) and the Jira statuses of the work type in the space (id, name, category).
 * 404 when the Refold project has no such workflow.
 */
export async function getStatusValues(env: RefoldEnv, query: unknown): Promise<StatusValues> {
  const q = obj(query) ? query : {};
  const level = param(q, 'level');
  if (!isLevel(level)) throw badRequest(`level must be one of ${FIELD_LEVELS.join(', ')}`, 'level');
  const payload = { level, space_id: param(q, 'space_id'), work_type_id: param(q, 'work_type_id') };
  const ctx = await workflowContext(env);
  const w = ctx.find(STATUS_VALUES_WORKFLOW);
  if (!w) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Mapping status values needs the Refold workflow "${STATUS_VALUES_WORKFLOW}"`);
  return normaliseStatusValues(await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, payload));
}

// ---------------------------------------------------------------- save

/** Keys of the saved value this app doesn't know (e.g. added by a workflow): a save keeps them. */
function savedExtras(raw: string): Record<string, unknown> {
  let v: unknown;
  try { v = raw.trim() ? JSON.parse(raw) : null; } catch { return {}; }
  if (!obj(v)) return {};
  const known = new Set(['version', 'level', 'space_id', 'work_type_id', 'mapping_direction', 'rows', 'defaults_for_unmapped']);
  return Object.fromEntries(Object.entries(v).filter(([k]) => !known.has(k)));
}
export type SaveFieldMappingResult =
  | { valid: false; saved: false; errors: string[]; warnings: string[] }
  | { valid: true; saved: false; errors: []; warnings: string[] }
  | { valid: true; saved: true; errors: []; warnings: string[]; view: FieldMappingView };

/** The request body as a FieldMappingPayload (keys in the saved order) plus `force`; 400 when the shape is wrong. */
export function parseFieldMappingBody(body: unknown): { payload: FieldMappingPayload; force: boolean } {
  const b = obj(body) ? body : {};
  if (!isLevel(b.level)) throw badRequest(`level must be one of ${FIELD_LEVELS.join(', ')}`, 'level');
  const text = (k: string) => { const x = b[k]; if (typeof x !== 'string' || !x.trim()) throw badRequest(`${k} is required`, k); return x.trim(); };
  const space_id = text('space_id');
  const work_type_id = text('work_type_id');
  if (!isSyncDirection(b.mapping_direction)) throw badRequest('mapping_direction must be both, rl_to_jira or jira_to_rl', 'mapping_direction');
  if (!Array.isArray(b.rows)) throw badRequest('rows must be a list', 'rows');
  const rows = b.rows.map((r, i): FieldMappingRow => {
    if (!obj(r) || typeof r.rl !== 'string' || typeof r.jira !== 'string') throw badRequest(`rows[${i}] needs text rl and jira`, `rows.${i}`);
    if (!isRowDirection(r.direction)) throw badRequest(`rows[${i}].direction must be both, rl_to_jira, jira_to_rl or dont_sync`, `rows.${i}.direction`);
    return { ...r, rl: r.rl, jira: r.jira, direction: r.direction };
  });
  const d = b.defaults_for_unmapped;
  if (d != null && (!obj(d) || Object.values(d).some((x) => typeof x !== 'string'))) throw badRequest('defaults_for_unmapped must map Jira field ids to text', 'defaults_for_unmapped');
  if (b.force != null && typeof b.force !== 'boolean') throw badRequest('force must be true or false', 'force');
  return {
    payload: { level: b.level, space_id, work_type_id, mapping_direction: b.mapping_direction, rows, defaults_for_unmapped: { ...((d ?? {}) as Record<string, string>) } },
    force: b.force === true,
  };
}

const strings = (x: unknown) => (Array.isArray(x) ? x.filter((e) => e != null).map(String) : []);

/** Validate with "Jira Field Mapping Validate API"; write the level's config field only when valid and (no warnings or forced). */
export async function saveFieldMapping(env: RefoldEnv, body: unknown): Promise<SaveFieldMappingResult> {
  const { payload, force } = parseFieldMappingBody(body);
  const ctx = await workflowContext(env);
  const w = needWorkflow(ctx, FIELD_MAPPING_WORKFLOWS.validate);
  const out = await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, payload as unknown as Record<string, unknown>);
  if (!obj(out) || typeof out.valid !== 'boolean') throw badWorkflowOutput(w.name, 'no validation result');
  const errors = strings(out.errors);
  const warnings = strings(out.warnings);
  if (!out.valid) return { valid: false, saved: false, errors: errors.length ? errors : ['The field mapping is not valid'], warnings };
  if (warnings.length && !force) return { valid: true, saved: false, errors: [], warnings };

  const { v, ids, saved } = await configFieldsByName<FieldLevel>(env, FIELD_MAPPING_FIELDS);
  const fieldId = ids[payload.level];
  if (!fieldId) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `The Refold project has no config field "${FIELD_MAPPING_FIELDS[payload.level]}"`);
  const value: SavedFieldMapping = { ...savedExtras(saved[payload.level]), version: 1, ...payload };
  await updateProjectConfig(env, { configId: v.configId, fields: { [fieldId]: value } });
  return { valid: true, saved: true, errors: [], warnings, view: await getFieldMappingView(env) };
}

// ---------------------------------------------------------------- Save config: every changed level at once

export interface LevelValidation { level: FieldLevel; valid: boolean; errors: string[]; warnings: string[] }
export interface SaveFieldMappingsResult {
  /** All of them were written, or none: any rejected level, or warnings without force, saves nothing. */
  saved: boolean;
  results: LevelValidation[];
  view?: FieldMappingView;
}

/**
 * The Field mapping tab's "Save config": body `{ mappings: [payload, ...], force? }`, one payload per level (as saveFieldMapping takes).
 * Every level is validated with "Jira Field Mapping Validate API", in parallel; when all are valid (and either without warnings or
 * forced), all their config fields are written together in one config update, so they can't overwrite each other.
 */
export async function saveFieldMappings(env: RefoldEnv, body: unknown): Promise<SaveFieldMappingsResult> {
  const b = obj(body) ? body : {};
  if (!Array.isArray(b.mappings) || b.mappings.length === 0) throw badRequest('mappings must be a list of field mappings', 'mappings');
  if (b.force != null && typeof b.force !== 'boolean') throw badRequest('force must be true or false', 'force');
  const payloads = b.mappings.map((m) => parseFieldMappingBody(m).payload);
  const dup = payloads.find((p, i) => payloads.findIndex((x) => x.level === p.level) !== i);
  if (dup) throw badRequest(`level ${dup.level} is listed twice`, 'mappings');

  const ctx = await workflowContext(env);
  const w = needWorkflow(ctx, FIELD_MAPPING_WORKFLOWS.validate);
  const results = await Promise.all(payloads.map(async (p): Promise<LevelValidation> => {
    const out = await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, p as unknown as Record<string, unknown>);
    if (!obj(out) || typeof out.valid !== 'boolean') throw badWorkflowOutput(w.name, 'no validation result');
    const errors = strings(out.errors);
    return { level: p.level, valid: out.valid, errors: out.valid ? [] : errors.length ? errors : ['The field mapping is not valid'], warnings: strings(out.warnings) };
  }));
  if (results.some((r) => !r.valid) || (results.some((r) => r.warnings.length) && b.force !== true)) return { saved: false, results };

  const { v, ids, saved } = await configFieldsByName<FieldLevel>(env, FIELD_MAPPING_FIELDS);
  const missing = payloads.filter((p) => !ids[p.level]).map((p) => `"${FIELD_MAPPING_FIELDS[p.level]}"`);
  if (missing.length) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `The Refold project has no config field ${missing.join(', ')}`);
  const fields = Object.fromEntries(payloads.map((p) => [ids[p.level]!, { ...savedExtras(saved[p.level]), version: 1, ...p } satisfies SavedFieldMapping]));
  await updateProjectConfig(env, { configId: v.configId, fields });
  return { saved: true, results, view: await getFieldMappingView(env) };
}
