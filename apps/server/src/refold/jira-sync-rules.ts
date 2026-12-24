import {
  builtInRuleFields, checkRules, cleanRules, customFieldPath, DONT_SYNC, emptySyncRules, isRuleOperator, JIRA_RULE_FIELDS, kindOfRocketlaneType, kindOfRuleType, NO_WORK_ITEM,
  parseSyncRules, RULE_DIRECTIONS, RULE_WORK_ITEMS, STAYS_PHASE, SYNC_RULE_SETTINGS, toOptions, type RuleDirection, type RuleField, type RuleFieldsByItem, type RuleIssue,
  type RuleOption, type RuleWorkItem, type SyncRule, type SyncRulesSetting,
} from '@rl/shared';
import { badRequest, RlError } from '../lib/errors.js';
import { RefoldError } from './errors.js';
import { updateProjectConfig } from './project.js';
import { getFieldMappingOptions } from './jira-field-mapping.js';
import { badWorkflowOutput, checkRefoldRun, configFieldsByName, runWorkTypes, startRefoldWorkflow, STRUCTURE_FIELDS, workflowContext, type WorkflowContext, type WorkflowRef } from './jira-structure.js';
import type { RefoldEnv } from './env.js';
import { forgetLookups } from './request-cache.js';

/**
 * Sync rules (the Jira page's "Sync rules" tab, and a project's own rules on its Jira tab). Each direction is one JSON config field of
 * the Refold project, read and written like the field mappings (a JSON object in the config in use); see @rl/shared sync-rules.ts.
 *
 * The field picker comes from what Refold already offers: the Rocketlane task fields (custom ones included) of "Jira Field Mapping
 * Options API" for the saved space and Task Work Type, Jira's priorities from the same answer, and the space's work types. The
 * optional workflow "Jira Sync Rules Options API" adds the values Refold has no other way to give (task statuses, phases, users,
 * dropdown options, Jira statuses and labels, projects) and, for the Preview, a project's tasks.
 */
export const SYNC_RULES_OPTIONS_WORKFLOW = 'Jira Sync Rules Options API';
const RULE_FIELDS = { rl_to_jira: SYNC_RULE_SETTINGS.rl_to_jira, jira_to_rl: SYNC_RULE_SETTINGS.jira_to_rl } as const;
const READ_FIELDS = { ...RULE_FIELDS, space: STRUCTURE_FIELDS.space, phase: STRUCTURE_FIELDS.phase, task: STRUCTURE_FIELDS.task, subtask: STRUCTURE_FIELDS.subtask };

export interface SyncRulesSettingView {
  /** The Refold project has the config field. */
  available: boolean;
  value: SyncRulesSetting;
  /** The saved value could not be read (the backend then syncs everything); a save replaces it. */
  unreadable: string | null;
}
/** One work item of the Rocketlane → Jira rules: its fields, and whether its rules can do anything now. */
export interface WorkItemView {
  fields: RuleField[];
  /** Why rules of this kind have no effect now (e.g. sub-tasks set to "Don't sync"); the picker shows it disabled. */
  off: string | null;
  /** A hint about what its rules do (e.g. phases that stay in Rocketlane). */
  note: string | null;
}
export interface SyncRulesView {
  configId: string;
  settings: Record<RuleDirection, SyncRulesSettingView>;
  /** The field picker of each direction (Rocketlane → Jira: the task fields, as before work items). */
  fields: Record<RuleDirection, RuleField[]>;
  /** Rocketlane → Jira: the field picker of each work item. */
  workItems: Record<RuleWorkItem, WorkItemView>;
  /** Why some fields or values are missing (e.g. no Task Work Type saved yet). */
  notes: string[];
  /** Rocketlane projects, when the options workflow lists them (Preview on the workspace rules). */
  projects: Array<{ id: string; name: string }>;
  /** The options workflow can give a project's records, so Preview works. */
  preview: boolean;
  /** The options workflow is still running in Refold: ask /options again in a few seconds. */
  pending: boolean;
  /**
   * On a project's Jira tab: `override` (one space for all projects: the project's entry in `projects` replaces the workspace rules)
   * or `own` (the project has its own Refold config: its rules are that config's `default`). Null on the workspace page.
   */
  project: { id: string; mode: 'override' | 'own' } | null;
  missing: string[];
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const strings = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((v) => v != null && String(v).trim() !== '').map((v) => String(v).trim()))] : []);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface RuleOptions {
  task_statuses: string[]; phases: string[]; users: RuleOption[]; custom_field_options: Record<string, string[]>;
  jira_statuses: string[]; jira_labels: string[]; projects: Array<{ id: string; name: string }>;
  /** Each work item's fields, from the workflow's `schema` (null: an older workflow without one). */
  schema: Partial<RuleFieldsByItem> | null;
}
/** `[{ value, label }]` or plain values, as options. */
function readOptionList(x: unknown): RuleOption[] {
  if (!Array.isArray(x)) return [];
  const out: RuleOption[] = [];
  for (const o of x) {
    const raw = obj(o) ? o.value ?? o.id ?? o.label ?? o.name : o;
    if (raw == null || String(raw).trim() === '') continue;
    const value = typeof raw === 'boolean' || typeof raw === 'number' ? raw : String(raw).trim();
    const label = obj(o) && o.label != null ? String(o.label) : obj(o) && o.name != null ? String(o.name) : String(value);
    if (!out.some((y) => y.value === value)) out.push({ value, label });
  }
  return out;
}
/** `startDate` → "Start date", for a schema field that came without a label. */
const labelOf = (key: string) => {
  const last = key.split('.').filter((x) => x !== 'label' && x !== 'emailId').pop() ?? key;
  const words = last.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
};
/** The workflow's `schema` and `operators`: each work item's fields (entries that aren't fields are skipped). */
function readSchema(schema: unknown, operators: unknown): Partial<RuleFieldsByItem> | null {
  if (!obj(schema)) return null;
  const ops = obj(operators) ? operators : {};
  const out: Partial<RuleFieldsByItem> = {};
  for (const item of RULE_WORK_ITEMS) {
    const s = schema[item];
    if (!obj(s) || !Array.isArray(s.fields)) continue;
    const fields: RuleField[] = [];
    for (const f of s.fields) {
      if (!obj(f) || typeof f.key !== 'string' || !f.key.trim() || fields.some((x) => x.path === f.key)) continue;
      const kind = kindOfRuleType(f.type);
      const listed = Array.isArray(ops[String(f.type)]) ? (ops[String(f.type)] as unknown[]).filter(isRuleOperator) : [];
      const options = readOptionList(f.options);
      fields.push({
        path: f.key.trim(), label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : labelOf(f.key), kind,
        ...(options.length ? { options } : {}), ...(listed.length ? { operators: listed } : {}), ...(f.custom ? { custom: true } : {}),
      });
    }
    if (fields.length) out[item] = fields;
  }
  return Object.keys(out).length ? out : null;
}
/** The optional workflow's answer, read leniently (every part may be missing). */
function readOptions(out: unknown): RuleOptions {
  const o = obj(out) ? out : {};
  const users = Array.isArray(o.users) ? readOptionList(o.users.map((u) => {
    const email = obj(u) ? u.email ?? u.emailId : u;
    return typeof email === 'string' && email.includes('@') ? { value: email, label: obj(u) && u.name ? `${String(u.name)} (${email})` : email } : null;
  }).filter(Boolean)) : [];
  const cfo: Record<string, string[]> = {};
  if (obj(o.custom_field_options)) for (const [k, v] of Object.entries(o.custom_field_options)) cfo[k.replace(/^cf_/, '')] = strings(Array.isArray(v) ? v.map((x) => (obj(x) ? x.label ?? x.name ?? x.value : x)) : []);
  const projects = Array.isArray(o.projects) ? o.projects.flatMap((p) => (obj(p) && p.id != null ? [{ id: String(p.id), name: String(p.name ?? p.id) }] : [])) : [];
  return {
    task_statuses: strings(o.task_statuses), phases: strings(o.phases), users, custom_field_options: cfo,
    jira_statuses: strings(o.jira_statuses), jira_labels: strings(o.jira_labels), projects, schema: readSchema(o.schema, o.operators),
  };
}
/** Values the schema left out, from the workflow's flat lists (statuses, phases, people, dropdown options). */
function fillOptions(item: RuleWorkItem, fields: RuleField[], o: RuleOptions) {
  for (const f of fields) {
    if (f.options?.length) continue;
    let values: RuleOption[] = [];
    if (f.path === 'status.label' && (item === 'task' || item === 'subtask')) values = toOptions(o.task_statuses);
    else if ((item === 'phase' && f.path === 'phaseName') || f.path === 'phase.phaseName') values = toOptions(o.phases);
    else if (f.kind === 'user') values = o.users;
    else if (f.path.startsWith('fields.')) values = toOptions(o.custom_field_options[f.path.slice(7)] ?? []);
    if (values.length) f.options = values;
  }
}

/** Where the rules of a request live: the workspace page, or a project's tab (see SyncRulesView.project). */
function projectOf(env: RefoldEnv, rlProject: string | null): SyncRulesView['project'] {
  if (!rlProject) return null;
  return { id: rlProject, mode: env.scope?.kind === 'project' ? 'own' : 'override' };
}

/**
 * The options workflow reads all of Rocketlane and Jira and can take minutes, longer than Refold's synchronous answer allows (HTTP 500
 * after about a minute). So it runs in the background: a request starts it (or checks the run it started), and the page asks again
 * until it has finished. A run older than this is given up and started again.
 */
const RUN_MAX_MS = 8 * 60_000;
/** Its lists are kept in the store per project: fresh this long; older ones are still shown while a new run fetches them. */
export const SYNC_RULE_OPTIONS_TTL_MS = 10 * 60_000;
/** `v2`: the lists with each work item's fields (lists stored by earlier versions are not used). */
const optionsKey = (rlProject: string | null) => `sync-rule-options.v2.${rlProject ?? 'workspace'}`;
const previewKey = (rlProject: string) => `sync-rule-preview.${rlProject}`;

/** A background run of the options workflow kept under `key`: its output once finished, else null (still running). */
async function advanceRun(env: RefoldEnv, ctx: WorkflowContext, w: WorkflowRef, key: string, payload: Record<string, unknown>): Promise<{ output: unknown } | null> {
  const runKey = `${key}.run`;
  // No run (the stores can't hold null): an empty id.
  const clear = () => env.store.set(runKey, { id: '', at: 0 }).catch(() => undefined);
  const check = async (id: string) => {
    try {
      const st = await checkRefoldRun(ctx.client, ctx.acct, id, w);
      if (!st.done) return null;
      await clear();
      return { output: st.output };
    } catch (e) { await clear(); throw e; }
  };
  const run = await env.store.get<{ id: string; at: number }>(runKey).catch(() => null);
  if (run?.id && Date.now() - run.at < RUN_MAX_MS && Date.now() >= run.at) return check(run.id);
  const id = await startRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, payload);
  await env.store.set(runKey, { id, at: Date.now() });
  return check(id);   // a quick run may have finished already
}

/** The lists: fresh ones from the store; else the background run's answer once it has finished (meanwhile, older lists if any). */
async function listOptions(env: RefoldEnv, ctx: WorkflowContext, rlProject: string | null): Promise<{ options: RuleOptions | null; pending: boolean }> {
  const w = ctx.find(SYNC_RULES_OPTIONS_WORKFLOW);
  if (!w) return { options: null, pending: false };
  const key = optionsKey(rlProject);
  const hit = await env.store.get<{ at: number; value: RuleOptions }>(key).catch(() => null);
  if (hit && Date.now() - hit.at < SYNC_RULE_OPTIONS_TTL_MS && Date.now() >= hit.at) return { options: hit.value, pending: false };
  const done = await advanceRun(env, ctx, w, key, rlProject ? { rl_project_id: rlProject } : {}).catch((e) => { if (hit) return null; throw e; });
  if (!done) return { options: hit?.value ?? null, pending: !hit };
  const o = readOptions(done.output);
  await env.store.set(key, { at: Date.now(), value: o }).catch(() => undefined);
  return { options: o, pending: false };
}

/** Whether a work item's rules can do anything with the saved structure (Mappings tab). */
function workItemState(item: RuleWorkItem, saved: Record<string, string>): Pick<WorkItemView, 'off' | 'note'> {
  if (item === 'subtask' && (saved.subtask === DONT_SYNC || saved.subtask === NO_WORK_ITEM)) {
    return { off: 'Sub-tasks aren’t synced (Mappings: Sub-task is “Don’t sync”), so sub-task rules would do nothing.', note: null };
  }
  if (item === 'phase' && (!saved.phase || saved.phase === STAYS_PHASE)) return { off: null, note: 'Phases stay in Rocketlane: a phase rule chooses which phases’ tasks sync.' };
  if (item === 'project') return { off: null, note: 'A project rule chooses which projects’ tasks sync.' };
  return { off: null, note: null };
}

/**
 * The sync rules page. Without `lists` it answers at once: the saved rules and the built-in fields. With `lists` (GET
 * /sync-rules/options, which the page asks for next) it also gets what fills the pickers: the Rocketlane custom fields, the Jira work
 * types and the optional "Jira Sync Rules Options API" workflow (each work item's fields and values), which runs in the background
 * (`pending` until it has finished) and whose answer is kept.
 */
export async function getSyncRulesView(env: RefoldEnv, rlProject: string | null = null, lists = false): Promise<SyncRulesView> {
  const project = projectOf(env, rlProject);
  const [{ v, ids, saved }, ctx] = await Promise.all([configFieldsByName(env, READ_FIELDS), workflowContext(env)]);
  const raw = (k: RuleDirection) => v.fields.find((f) => f.id === ids[k])?.value;
  const settings = Object.fromEntries(RULE_DIRECTIONS.map((d) => {
    const p = parseSyncRules(raw(d));
    return [d, { available: !!ids[d], value: p.value, unreadable: p.unreadable }];
  })) as Record<RuleDirection, SyncRulesSettingView>;

  const notes: string[] = [];
  const spaceId = saved.space.trim();
  const taskType = saved.task.trim();
  const realTaskType = taskType && taskType !== NO_WORK_ITEM ? taskType : '';
  // Everything the picker needs, at the same time; each part may fail on its own.
  const none = Promise.resolve(null);
  const [fm, wt, opt] = await Promise.allSettled([
    lists && spaceId && realTaskType ? getFieldMappingOptions(env, { level: 'task', space_id: spaceId, work_type_id: realTaskType }) : none,
    lists && spaceId ? runWorkTypes(ctx, spaceId) : none,
    lists ? listOptions(env, ctx, project?.id ?? null) : none,
  ]);
  const options = opt.status === 'fulfilled' ? opt.value?.options ?? null : null;
  const pending = opt.status === 'fulfilled' && !!opt.value?.pending;
  if (opt.status === 'rejected') notes.push(`"${SYNC_RULES_OPTIONS_WORKFLOW}" failed: ${errText(opt.reason)}`);

  const items = builtInRuleFields();
  if (options?.schema) for (const k of RULE_WORK_ITEMS) if (options.schema[k]?.length) items[k] = options.schema[k]!.map((f) => ({ ...f }));
  const jira: RuleField[] = JIRA_RULE_FIELDS.map((f) => ({ ...f }));
  const set = (list: RuleField[], path: string, values: string[]) => { const f = list.find((x) => x.path === path); if (f && values.length) f.options = toOptions(values); };
  if (fm.status === 'fulfilled' && fm.value) {
    // Without the workflow's schema, the task (and sub-task) custom fields come from the Field mapping's options.
    if (!options?.schema?.task) {
      for (const c of fm.value.rocketlane_fields.filter((x) => x.custom)) {
        const id = c.id.replace(/^cf_/, '');
        const values = options?.custom_field_options[id] ?? [];
        const f: RuleField = { path: customFieldPath(c.id), label: c.name, kind: kindOfRocketlaneType(c.type), custom: true, ...(values.length ? { options: toOptions(values) } : {}) };
        items.task.push(f);
        items.subtask.splice(items.subtask.length - 1, 0, { ...f });
      }
    }
    const vals = (id: string) => (fm.value!.jira_fields.find((x) => x.id === id)?.values ?? []).map((x) => x.name).filter(Boolean);
    set(jira, 'priority.name', vals('priority'));
    set(jira, 'status.name', vals('status'));
  } else if (fm.status === 'rejected') notes.push(`Rocketlane custom fields could not be loaded: ${errText(fm.reason)}`);
  else if (lists && !options?.schema) notes.push('Rocketlane custom fields appear once a Jira space and a Task Work Type are saved on the Mappings tab.');
  if (wt.status === 'fulfilled' && wt.value) set(jira, 'issuetype.name', wt.value.workTypes.map((t) => t.name).filter(Boolean));
  if (options) {
    for (const k of RULE_WORK_ITEMS) fillOptions(k, items[k], options);
    if (options.jira_statuses.length) set(jira, 'status.name', options.jira_statuses);
    set(jira, 'labels', options.jira_labels);
  } else if (lists && opt.status === 'fulfilled' && !pending) {
    notes.push(`Statuses, phases and people are typed in: add the Refold workflow "${SYNC_RULES_OPTIONS_WORKFLOW}" to pick them from lists.`);
  }
  const workItems = Object.fromEntries(RULE_WORK_ITEMS.map((k) => [k, { fields: items[k], ...workItemState(k, saved) }])) as Record<RuleWorkItem, WorkItemView>;

  const missing = RULE_DIRECTIONS.filter((d) => !ids[d]).map((d) => `config field "${SYNC_RULE_SETTINGS[d]}"`);
  if (missing.length) await forgetLookups(env.client());
  return {
    configId: v.configId, settings, fields: { rl_to_jira: items.task, jira_to_rl: jira }, workItems, notes,
    projects: options?.projects ?? [], preview: !!options || pending, pending, project, missing,
  };
}

export interface SaveSyncRulesResult { saved: boolean; issues: RuleIssue[]; setting?: SyncRulesSettingView }

/**
 * Saves one part of one direction's setting. Body `{ direction, scope: 'default' | 'project', rules: Rule[] | null }`:
 * `default` sets the workspace rules (or, on a project with its own config, that project's rules); `project` sets the project's
 * override (rules: null deletes it: "Use workspace rules"). The rest of the saved value is kept. Nothing is written unless every rule
 * passes the checks, so the setting is always valid JSON.
 */
export async function saveSyncRules(env: RefoldEnv, body: unknown, rlProject: string | null = null): Promise<SaveSyncRulesResult> {
  const b = obj(body) ? body : {};
  const direction = b.direction;
  if (direction !== 'rl_to_jira' && direction !== 'jira_to_rl') throw badRequest('direction must be rl_to_jira or jira_to_rl', 'direction');
  if (b.scope !== 'default' && b.scope !== 'project') throw badRequest('scope must be default or project', 'scope');
  const project = projectOf(env, rlProject);
  if (b.scope === 'project' && project?.mode !== 'override') {
    throw new RlError(409, 'CONFLICT', project ? 'This project has its own Jira settings: save its rules as its default rules.' : 'A project’s own rules are saved from its Jira tab.');
  }
  if (b.scope === 'default' && project?.mode === 'override') throw new RlError(409, 'CONFLICT', 'The workspace rules are changed on the Jira page, not on a project.');
  if (b.rules === null && b.scope !== 'project') throw badRequest('rules must be a list', 'rules');
  if (b.rules !== null) {
    const issues = checkRules(b.rules);
    if (issues.length) return { saved: false, issues };
  }

  const { v, ids } = await configFieldsByName(env, RULE_FIELDS);
  const fieldId = ids[direction];
  if (!fieldId) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `The Refold project has no config field "${SYNC_RULE_SETTINGS[direction]}"`);
  const cur = parseSyncRules(v.fields.find((f) => f.id === fieldId)?.value);
  const next: SyncRulesSetting = cur.unreadable ? emptySyncRules() : { version: 1, default: cur.value.default, projects: { ...cur.value.projects } };
  const rules = b.rules === null ? null : cleanRules(b.rules as SyncRule[]);
  if (b.scope === 'default') next.default = { rules: rules! };
  else if (rules === null) delete next.projects[project!.id];
  else next.projects[project!.id] = { rules };
  await updateProjectConfig(env, { configId: v.configId, fields: { [fieldId]: next } });
  return { saved: true, issues: [], setting: { available: true, value: next, unreadable: null } };
}

/** What Preview checks the rules against: one project's records (Rocketlane API shape). `pending`: the run hasn't finished yet. */
export interface SyncRulesPreview { projectId: string; pending: boolean; project: unknown | null; phases: unknown[]; tasks: unknown[]; subtasks: unknown[] }
const hasParent = (t: unknown) => obj(t) && obj(t.parent) && (t.parent.taskId != null || t.parent.taskName != null);

/**
 * Preview: a project's records from "Jira Sync Rules Options API" (`{ rl_project_id, include_tasks: true }` → `project`,
 * `phase_records`, `tasks`, `subtasks`), run in the background like the lists: the page asks again while `pending`. A task with a
 * parent is a sub-task, whichever list it came in.
 */
export async function getSyncRulesPreviewTasks(env: RefoldEnv, rlProject: string | null): Promise<SyncRulesPreview> {
  if (!rlProject || !/^\d{1,20}$/.test(rlProject)) throw badRequest('rl_project must be a Rocketlane project id', 'rl_project');
  const ctx = await workflowContext(env);
  const w = ctx.find(SYNC_RULES_OPTIONS_WORKFLOW);
  if (!w) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Preview needs the Refold workflow "${SYNC_RULES_OPTIONS_WORKFLOW}"`);
  const done = await advanceRun(env, ctx, w, previewKey(rlProject), { rl_project_id: rlProject, include_tasks: true });
  if (!done) return { projectId: rlProject, pending: true, project: null, phases: [], tasks: [], subtasks: [] };
  const o = obj(done.output) ? done.output : {};
  if (!Array.isArray(o.tasks)) throw badWorkflowOutput(SYNC_RULES_OPTIONS_WORKFLOW, `no tasks for project ${rlProject}`);
  const all: unknown[] = [];
  const seen = new Set<string>();
  for (const t of [...o.tasks, ...(Array.isArray(o.subtasks) ? o.subtasks : [])]) {
    const id = obj(t) && t.taskId != null ? String(t.taskId) : null;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    all.push(t);
  }
  const phases = Array.isArray(o.phase_records) ? o.phase_records : Array.isArray(o.phases) && o.phases.every(obj) ? o.phases : [];
  return { projectId: rlProject, pending: false, project: obj(o.project) ? o.project : null, phases, tasks: all.filter((t) => !hasParent(t)), subtasks: all.filter(hasParent) };
}
