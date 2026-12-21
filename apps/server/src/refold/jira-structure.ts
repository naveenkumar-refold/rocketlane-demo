import { badRequest } from '../lib/errors.js';
import type { JiraWorkType, StructureSelection } from '@rl/shared';
import { RefoldError } from './errors.js';
import type { RefoldEnv } from './env.js';
import { projectConfigId, resolveMappingConfig } from './mapping-config.js';
import { lookupProject, updateProjectConfig } from './project.js';
import { normName } from './project-model.js';
import type { ExecutionDoc, RefoldBackend, RefoldSettings } from './types.js';

/**
 * Jira Space and Structure on the Jira page's Mappings tab ("One space for all projects").
 *
 * Data comes from three workflows of the Refold project, run on demand through callRefoldWorkflow; the choices are saved as text in five
 * config fields of the Mappings tab's config (see mapping-config.ts). Workflows and fields are found by name, so the same code works with
 * any org's copy of the project (and with the mock).
 */
export const STRUCTURE_WORKFLOWS = { spaces: 'Jira Spaces Data Source', workTypes: 'Jira Work Types API', validate: 'Jira Structure Validate API' } as const;
export const STRUCTURE_FIELDS = { space: 'Jira Space', project: 'Project Work Type', phase: 'Phase Work Type', task: 'Task Work Type', subtask: 'Subtask Work Type' } as const;
type FieldKey = keyof typeof STRUCTURE_FIELDS;

const DONE = new Set(['COMPLETED', 'COMPLETE', 'SUCCESS', 'SUCCEEDED', 'FINISHED']);
const FAILED = new Set(['FAILED', 'FAILURE', 'ERRORED', 'ERROR', 'CANCELLED', 'CANCELED', 'TERMINATED', 'STOPPED', 'TIMED_OUT', 'TIMEOUT']);

export interface CallOptions { pollMs?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void> }

/** The workflow's output: the response node's `latest_output` (the last node's, if there is no response node). */
export function executionOutput(doc: ExecutionDoc): unknown {
  const nodes = doc.nodes ?? [];
  const resp = [...nodes].reverse().find((n) => n.node_type === 'response');
  return (resp ?? nodes[nodes.length - 1])?.latest_output;
}
function failureMessage(doc: ExecutionDoc, what: string): string {
  const bad = doc.nodes.find((n) => /error|fail/i.test(String(n.node_status ?? n.current_status ?? '')));
  const out = bad?.latest_output as Record<string, unknown> | undefined;
  const why = out && typeof out === 'object' ? String(out.message ?? out.error ?? '') : '';
  return `The Refold workflow "${what}" failed${bad?.node_name ? ` at "${bad.node_name}"` : ''}${why ? `: ${why.slice(0, 200)}` : ''}`;
}

/**
 * callRefoldWorkflow: run a project workflow and return its output. Execute starts a background run; the execution is then polled until
 * it completes (or fails / times out). If Refold already returned the result with the execute call, that is used.
 */
export async function callRefoldWorkflow(client: RefoldBackend, accountId: string, projectId: string, workflow: { id: string; name: string }, payload: Record<string, unknown>, o: CallOptions = {}): Promise<unknown> {
  const pollMs = o.pollMs ?? 600;
  const timeoutMs = o.timeoutMs ?? (Number(process.env.REFOLD_WORKFLOW_TIMEOUT_MS) || 45_000);
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const run = await client.executeWorkflow(accountId, projectId, workflow.id, payload);
  if (run.errored) throw new RefoldError(502, 'REFOLD_ERROR', `The Refold workflow "${workflow.name}" failed`);
  if ('returnValue' in run) return run.returnValue;
  const started = Date.now();
  for (let i = 0; ; i++) {
    const doc = await client.getExecution(accountId, run.executionId);
    const st = doc.status.toUpperCase();
    if (DONE.has(st)) return executionOutput(doc);
    if (FAILED.has(st)) throw new RefoldError(502, 'REFOLD_ERROR', failureMessage(doc, workflow.name));
    if (Date.now() - started > timeoutMs) throw new RefoldError(504, 'REFOLD_UNAVAILABLE', `The Refold workflow "${workflow.name}" did not finish within ${Math.round(timeoutMs / 1000)} s`);
    await sleep(i < 3 ? Math.min(pollMs, 300) : pollMs);
  }
}

// ---------------------------------------------------------------- context
export type WorkflowRef = { id: string; name: string };
/** The Refold client, account and project, and the project's workflows (found by name with `find`). */
export interface WorkflowContext { client: RefoldBackend; acct: string; projectId: string; find: (name: string) => WorkflowRef | null; configId?: string }

/** Shared by the Mappings tab's steps: the project's workflows, looked up by name (normalised), so no org's ids are needed. */
export async function workflowContext(env: RefoldEnv): Promise<WorkflowContext> {
  const s = env.settings;
  const client = env.client();
  if (!client) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');
  const project = await lookupProject(s, client);
  const defs = await client.listProjectWorkflows(s.linkedAccountId, project._id);
  const find = (name: string) => { const w = defs.find((d) => normName(d.name) === normName(name)); return w ? { id: w.id, name: w.name } : null; };
  if (!env.scope) return { client, acct: s.linkedAccountId, projectId: project._id, find };
  // A Rocketlane project's own config: its workflow runs use that config (config_id header).
  const configId = projectConfigId(s.linkedAccountId, env.scope.rlProjectId);
  const scoped = Object.create(client) as RefoldBackend;
  scoped.executeWorkflow = (a, p, w, payload, o) => client.executeWorkflow(a, p, w, payload, { ...o, configId });
  return { client: scoped, acct: s.linkedAccountId, projectId: project._id, find, configId };
}
/** The named workflow, or 404 REFOLD_NOT_FOUND. */
export function needWorkflow(ctx: WorkflowContext, name: string): WorkflowRef {
  const w = ctx.find(name);
  if (!w) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `The Refold project has no workflow named "${name}"`);
  return w;
}
/** A workflow answered something unusable. */
export const badWorkflowOutput = (name: string, why: string) => new RefoldError(502, 'REFOLD_ERROR', `The Refold workflow "${name}" returned ${why}`);

interface Ctx extends WorkflowContext { workflows: Record<keyof typeof STRUCTURE_WORKFLOWS, WorkflowRef | null> }

async function context(env: RefoldEnv): Promise<Ctx> {
  const ctx = await workflowContext(env);
  return { ...ctx, workflows: { spaces: ctx.find(STRUCTURE_WORKFLOWS.spaces), workTypes: ctx.find(STRUCTURE_WORKFLOWS.workTypes), validate: ctx.find(STRUCTURE_WORKFLOWS.validate) } };
}
const need = (ctx: Ctx, k: keyof typeof STRUCTURE_WORKFLOWS) => needWorkflow(ctx, STRUCTURE_WORKFLOWS[k]);
const bad = badWorkflowOutput;

// ---------------------------------------------------------------- reads
export interface JiraSpaceOption { name: string; value: string }

/** Section 1: the Jira spaces ("Jira Spaces Data Source", payload {}). */
export async function listJiraSpaces(env: RefoldEnv): Promise<{ data: JiraSpaceOption[] }> {
  const ctx = await context(env);
  const w = need(ctx, 'spaces');
  const out = await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, {});
  if (!Array.isArray(out)) throw bad(w.name, 'no list of spaces');
  return { data: out.filter((x) => x && typeof x === 'object' && (x as any).value != null).map((x: any) => ({ name: String(x.name ?? x.value), value: String(x.value) })) };
}

/** Section 2a: a space's work types ("Jira Work Types API", payload {space_id}). */
export async function listJiraWorkTypes(env: RefoldEnv, spaceId: unknown): Promise<{ spaceId: string; workTypes: JiraWorkType[] }> {
  if (typeof spaceId !== 'string' || !spaceId.trim()) throw badRequest('space_id is required', 'space_id');
  return runWorkTypes(await workflowContext(env), spaceId.trim());
}
/** Runs "Jira Work Types API" for a space with an existing context. */
export async function runWorkTypes(ctx: WorkflowContext, spaceId: string): Promise<{ spaceId: string; workTypes: JiraWorkType[] }> {
  const w = needWorkflow(ctx, STRUCTURE_WORKFLOWS.workTypes);
  const out = await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, { space_id: spaceId }) as { space_id?: unknown; work_types?: unknown } | null;
  if (!out || !Array.isArray(out.work_types)) throw bad(w.name, 'no work types');
  const workTypes = out.work_types
    .filter((t: any) => t && t.id != null && Number.isFinite(Number(t.level)))
    .map((t: any) => ({ id: String(t.id), name: String(t.name ?? t.id), level: Number(t.level), is_subtask: Boolean(t.is_subtask) }));
  return { spaceId: String(out.space_id ?? spaceId), workTypes };
}

export interface StructureView {
  configId: string; resolvedBy: 'stored' | 'existing' | 'created'; projectName: string | null;
  /** The saved values ('' when not set). */
  saved: { space: string } & StructureSelection;
  /** Config fields / workflows the Refold project is missing (the screen cannot save without them). */
  missing: string[];
}

/**
 * Config fields of the Mappings tab's config, found by name: each key's field id (null when the project lacks it) and its value as text
 * ('' when unset; objects, which text fields holding JSON decode to, are stringified back).
 */
export async function configFieldsByName<K extends string>(env: RefoldEnv, names: Record<K, string>) {
  const v = await resolveMappingConfig(env);
  if (v.error) throw new RefoldError(502, v.error.code as never, v.error.message);
  const ids = {} as Record<K, string | null>;
  const saved = {} as Record<K, string>;
  for (const [k, name] of Object.entries(names) as Array<[K, string]>) {
    const f = v.fields.find((x) => normName(x.name) === normName(name));
    ids[k] = f?.id ?? null;
    saved[k] = f?.value == null ? '' : typeof f.value === 'object' ? JSON.stringify(f.value) : String(f.value);
  }
  return { v, ids, saved };
}
const configFields = (env: RefoldEnv) => configFieldsByName<FieldKey>(env, STRUCTURE_FIELDS);

/** The screen's starting point: the config in use and the five saved values. */
export async function getStructure(env: RefoldEnv): Promise<StructureView> {
  const [{ v, ids, saved }, ctx] = await Promise.all([configFields(env), context(env)]);
  const missing = [
    ...(Object.entries(ids) as Array<[FieldKey, string | null]>).filter(([, id]) => !id).map(([k]) => `config field "${STRUCTURE_FIELDS[k]}"`),
    ...(Object.entries(ctx.workflows) as Array<[keyof typeof STRUCTURE_WORKFLOWS, unknown]>).filter(([, w]) => !w).map(([k]) => `workflow "${STRUCTURE_WORKFLOWS[k]}"`),
  ];
  return { configId: v.configId, resolvedBy: v.resolvedBy, projectName: v.project?.name ?? null, saved: { space: saved.space, project: saved.project, phase: saved.phase, task: saved.task, subtask: saved.subtask }, missing };
}

// ---------------------------------------------------------------- save
export type SaveStructureResult = { valid: false; errors: string[] } | ({ valid: true } & StructureView);

/** Section 3: validate with "Jira Structure Validate API"; only when valid, write the five values (as text) to the config. */
export async function saveStructure(env: RefoldEnv, body: unknown): Promise<SaveStructureResult> {
  const b = (body ?? {}) as Record<string, unknown>;
  const str = (k: string) => { const x = b[k]; if (typeof x !== 'string' || !x.trim()) throw badRequest(`${k} is required`, k); return x.trim(); };
  const payload = { space_id: str('space_id'), project: str('project'), phase: str('phase'), task: str('task'), subtask: str('subtask') };
  const ctx = await context(env);
  const w = need(ctx, 'validate');
  const out = await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, payload) as { valid?: unknown; errors?: unknown } | null;
  if (!out || typeof out.valid !== 'boolean') throw bad(w.name, 'no validation result');
  if (!out.valid) return { valid: false, errors: Array.isArray(out.errors) && out.errors.length ? out.errors.map(String) : ['The structure is not valid'] };

  const { v, ids } = await configFields(env);
  const missing = (Object.entries(ids) as Array<[FieldKey, string | null]>).filter(([, id]) => !id).map(([k]) => STRUCTURE_FIELDS[k]);
  if (missing.length) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `The Refold project has no config field ${missing.map((m) => `"${m}"`).join(', ')}`);
  const value: Record<FieldKey, string> = { space: payload.space_id, project: payload.project, phase: payload.phase, task: payload.task, subtask: payload.subtask };
  await updateProjectConfig(env, { configId: v.configId, fields: Object.fromEntries((Object.keys(value) as FieldKey[]).map((k) => [ids[k]!, value[k]])) });
  return { valid: true, ...(await getStructure(env)) };
}
