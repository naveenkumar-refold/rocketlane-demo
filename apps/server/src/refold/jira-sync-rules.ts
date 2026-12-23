import {
  checkRules, cleanRules, NO_WORK_ITEM, customFieldPath, emptySyncRules, JIRA_RULE_FIELDS, kindOfRocketlaneType, parseSyncRules, RL_TASK_RULE_FIELDS, RULE_DIRECTIONS,
  SYNC_RULE_SETTINGS, type RuleDirection, type RuleField, type RuleIssue, type SyncRule, type SyncRulesSetting,
} from '@rl/shared';
import { badRequest, RlError } from '../lib/errors.js';
import { RefoldError } from './errors.js';
import { updateProjectConfig } from './project.js';
import { getFieldMappingOptions } from './jira-field-mapping.js';
import { badWorkflowOutput, callRefoldWorkflow, configFieldsByName, runWorkTypes, STRUCTURE_FIELDS, workflowContext, type WorkflowContext } from './jira-structure.js';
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
const READ_FIELDS = { ...RULE_FIELDS, space: STRUCTURE_FIELDS.space, task: STRUCTURE_FIELDS.task };

export interface SyncRulesSettingView {
  /** The Refold project has the config field. */
  available: boolean;
  value: SyncRulesSetting;
  /** The saved value could not be read (the backend then syncs everything); a save replaces it. */
  unreadable: string | null;
}
export interface SyncRulesView {
  configId: string;
  settings: Record<RuleDirection, SyncRulesSettingView>;
  /** The field picker of each direction. */
  fields: Record<RuleDirection, RuleField[]>;
  /** Why some fields or values are missing (e.g. no Task Work Type saved yet). */
  notes: string[];
  /** Rocketlane projects, when the options workflow lists them (Preview on the workspace rules). */
  projects: Array<{ id: string; name: string }>;
  /** The options workflow can give a project's tasks, so Preview works. */
  preview: boolean;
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
  task_statuses: string[]; phases: string[]; users: string[]; custom_field_options: Record<string, string[]>;
  jira_statuses: string[]; jira_labels: string[]; projects: Array<{ id: string; name: string }>; tasks: unknown[] | null;
}
/** The optional workflow's answer, read leniently (every part may be missing). */
function readOptions(out: unknown): RuleOptions {
  const o = obj(out) ? out : {};
  const users = Array.isArray(o.users) ? o.users.map((u) => (obj(u) ? u.email ?? u.emailId : u)).filter((e) => typeof e === 'string' && e.includes('@')) as string[] : [];
  const cfo: Record<string, string[]> = {};
  if (obj(o.custom_field_options)) for (const [k, v] of Object.entries(o.custom_field_options)) cfo[k.replace(/^cf_/, '')] = strings(Array.isArray(v) ? v.map((x) => (obj(x) ? x.label ?? x.name ?? x.value : x)) : []);
  const projects = Array.isArray(o.projects) ? o.projects.flatMap((p) => (obj(p) && p.id != null ? [{ id: String(p.id), name: String(p.name ?? p.id) }] : [])) : [];
  return {
    task_statuses: strings(o.task_statuses), phases: strings(o.phases), users: [...new Set(users)], custom_field_options: cfo,
    jira_statuses: strings(o.jira_statuses), jira_labels: strings(o.jira_labels), projects, tasks: Array.isArray(o.tasks) ? o.tasks : null,
  };
}

/** Where the rules of a request live: the workspace page, or a project's tab (see SyncRulesView.project). */
function projectOf(env: RefoldEnv, rlProject: string | null): SyncRulesView['project'] {
  if (!rlProject) return null;
  return { id: rlProject, mode: env.scope?.kind === 'project' ? 'own' : 'override' };
}

/** The options workflow reads all of Rocketlane and Jira (20–30 s), so a run may take longer than the usual 45 s budget. */
const OPTIONS_TIMEOUT_MS = 90_000;
/** Its lists (not the tasks) are kept in the store this long, per project: the page then opens with them at once. */
export const SYNC_RULE_OPTIONS_TTL_MS = 10 * 60_000;
const optionsKey = (rlProject: string | null) => `sync-rule-options.${rlProject ?? 'workspace'}`;

async function runOptions(ctx: WorkflowContext, payload: Record<string, unknown>): Promise<RuleOptions | null> {
  const w = ctx.find(SYNC_RULES_OPTIONS_WORKFLOW);
  if (!w) return null;
  return readOptions(await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, payload, { timeoutMs: OPTIONS_TIMEOUT_MS }));
}

/** The lists, from the store when fresh, else from the workflow (then stored). */
async function cachedOptions(env: RefoldEnv, ctx: WorkflowContext, rlProject: string | null): Promise<RuleOptions | null> {
  if (!ctx.find(SYNC_RULES_OPTIONS_WORKFLOW)) return null;
  const key = optionsKey(rlProject);
  const hit = await env.store.get<{ at: number; value: RuleOptions }>(key).catch(() => null);
  if (hit && Date.now() - hit.at < SYNC_RULE_OPTIONS_TTL_MS && Date.now() >= hit.at) return hit.value;
  const o = await runOptions(ctx, rlProject ? { rl_project_id: rlProject } : {});
  if (o) await env.store.set(key, { at: Date.now(), value: { ...o, tasks: null } }).catch(() => undefined);
  return o;
}

/**
 * The sync rules page. Without `lists` it answers at once: the saved rules and the built-in fields. With `lists` (GET
 * /sync-rules/options, which the page asks for next) it also runs what fills the pickers: the Rocketlane custom fields, the
 * Jira work types and the optional "Jira Sync Rules Options API" workflow, which is slow, so its answer is cached.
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
    lists ? cachedOptions(env, ctx, project?.id ?? null) : none,
  ]);
  const options = opt.status === 'fulfilled' ? opt.value : null;
  if (opt.status === 'rejected') notes.push(`"${SYNC_RULES_OPTIONS_WORKFLOW}" failed: ${errText(opt.reason)}`);

  const rl: RuleField[] = RL_TASK_RULE_FIELDS.map((f) => ({ ...f }));
  const jira: RuleField[] = JIRA_RULE_FIELDS.map((f) => ({ ...f }));
  const set = (list: RuleField[], path: string, values: string[]) => { const f = list.find((x) => x.path === path); if (f && values.length) f.values = values; };
  if (fm.status === 'fulfilled' && fm.value) {
    for (const c of fm.value.rocketlane_fields.filter((x) => x.custom)) {
      const id = c.id.replace(/^cf_/, '');
      const values = options?.custom_field_options[id] ?? [];
      rl.push({ path: customFieldPath(c.id), label: c.name, kind: kindOfRocketlaneType(c.type), custom: true, ...(values.length ? { values } : {}) });
    }
    const vals = (id: string) => (fm.value!.jira_fields.find((x) => x.id === id)?.values ?? []).map((x) => x.name).filter(Boolean);
    set(jira, 'priority.name', vals('priority'));
    set(jira, 'status.name', vals('status'));
  } else if (fm.status === 'rejected') notes.push(`Rocketlane custom fields could not be loaded: ${errText(fm.reason)}`);
  else if (lists) notes.push('Rocketlane custom fields appear once a Jira space and a Task Work Type are saved on the Mappings tab.');
  if (wt.status === 'fulfilled' && wt.value) set(jira, 'issuetype.name', wt.value.workTypes.map((t) => t.name).filter(Boolean));
  if (options) {
    set(rl, 'status.label', options.task_statuses);
    set(rl, 'phase.phaseName', options.phases);
    set(rl, 'assignees.members.emailId', options.users);
    if (options.jira_statuses.length) set(jira, 'status.name', options.jira_statuses);
    set(jira, 'labels', options.jira_labels);
  } else if (lists && opt.status === 'fulfilled') {
    notes.push(`Statuses, phases and people are typed in: add the Refold workflow "${SYNC_RULES_OPTIONS_WORKFLOW}" to pick them from lists.`);
  }

  const missing = RULE_DIRECTIONS.filter((d) => !ids[d]).map((d) => `config field "${SYNC_RULE_SETTINGS[d]}"`);
  if (missing.length) await forgetLookups(env.client());
  return { configId: v.configId, settings, fields: { rl_to_jira: rl, jira_to_rl: jira }, notes, projects: options?.projects ?? [], preview: !!options, project, missing };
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

/** Preview: a project's tasks, from "Jira Sync Rules Options API" (`{ rl_project_id, include_tasks: true }` → `tasks`). */
export async function getSyncRulesPreviewTasks(env: RefoldEnv, rlProject: string | null): Promise<{ projectId: string; tasks: unknown[] }> {
  if (!rlProject || !/^\d{1,20}$/.test(rlProject)) throw badRequest('rl_project must be a Rocketlane project id', 'rl_project');
  const ctx = await workflowContext(env);
  if (!ctx.find(SYNC_RULES_OPTIONS_WORKFLOW)) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Preview needs the Refold workflow "${SYNC_RULES_OPTIONS_WORKFLOW}"`);
  const o = await runOptions(ctx, { rl_project_id: rlProject, include_tasks: true });
  if (!o?.tasks) throw badWorkflowOutput(SYNC_RULES_OPTIONS_WORKFLOW, `no tasks for project ${rlProject}`);
  return { projectId: rlProject, tasks: o.tasks };
}
