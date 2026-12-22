import { badRequest } from '../lib/errors.js';
import { RefoldError } from './errors.js';
import { cached } from './jira-actions.js';
import { needClient, type RefoldEnv } from './env.js';
import { decodeValue, encodeValue, normaliseField, normName } from './project-model.js';
import type { ProjectConfig, ProjectConfigField, RefoldBackend, RefoldProject, RefoldSettings } from './types.js';

/**
 * The Refold Project that holds the Jira block's config fields and workflows (docs/refold-jira-mapping.md).
 * Prototype concepts are bound to the project's fields / workflows by NAME, so the admin builds the project in Refold and nothing else
 * has to be configured here.
 */
export const CONCEPT_BINDINGS = [
  { key: 'setup_mode', kind: 'field', label: 'Setup mode', expectedName: 'Setup Mode' },
  { key: 'jira_space', kind: 'field', label: 'Jira space', expectedName: 'Jira Space' },
  { key: 'structure_mapping', kind: 'field', label: 'Structure mapping', expectedName: 'Structure Mapping' },
  { key: 'field_mappings', kind: 'field', label: 'Field mappings', expectedName: 'Field Mappings' },
  { key: 'value_mappings', kind: 'field', label: 'Value mappings', expectedName: 'Value Mappings' },
  { key: 'rocketlane_project_id', kind: 'field', label: 'Rocketlane project ID', expectedName: 'Rocketlane Project ID' },
  { key: 'rocketlane_to_jira', kind: 'workflow', label: 'Rocketlane to Jira', expectedName: 'Rocketlane to Jira' },
  { key: 'jira_to_rocketlane', kind: 'workflow', label: 'Jira to Rocketlane', expectedName: 'Jira to Rocketlane' },
] as const satisfies ReadonlyArray<{ key: string; kind: 'field' | 'workflow'; label: string; expectedName: string }>;
export type ConceptKey = (typeof CONCEPT_BINDINGS)[number]['key'];
export const WORKFLOW_RULES_NAME = 'Rules';

export interface BindingView { key: string; kind: 'field' | 'workflow'; label: string; expectedName: string; boundId: string | null; boundName: string | null }

const matches = (key: string, expected: string, x: { id: string; name: string }) => normName(x.name) === normName(expected) || x.id === key;

/** Which of the given fields / workflows each concept is bound to. */
export function bindConcepts(fields: Array<{ id: string; name: string }>, workflows: Array<{ id: string; name: string }>): BindingView[] {
  return CONCEPT_BINDINGS.map((c) => {
    const hit = (c.kind === 'field' ? fields : workflows).find((x) => matches(c.key, c.expectedName, x));
    return { key: c.key, kind: c.kind, label: c.label, expectedName: c.expectedName, boundId: hit?.id ?? null, boundName: hit?.name ?? null };
  });
}

// ---------------------------------------------------------------- finding the project
const PROJECT_TTL = 5 * 60_000;
class NotFound extends Error {}

/** The configured project: by id when set, else the first project whose name equals `projectName` (trimmed, case-insensitive). Id cached 5 min. */
export async function lookupProject(s: RefoldSettings, client: RefoldBackend): Promise<RefoldProject> {
  const missing = (m: string) => new RefoldError(404, 'PROJECT_NOT_FOUND', m);
  if (s.projectId) {
    try { return await client.getProject(s.linkedAccountId, s.projectId); } catch (e) {
      if (e instanceof RefoldError && e.refoldCode === 'REFOLD_NOT_FOUND') throw missing(`Refold has no project with id "${s.projectId}"`);
      throw e;
    }
  }
  const name = s.projectName.trim();
  const same = (p: RefoldProject) => p.project_name.trim().toLowerCase() === name.toLowerCase();
  const key = `${s.baseUrl}|${s.linkedAccountId}|project-id|${name.toLowerCase()}`;
  let found: RefoldProject | undefined;
  try {
    const id = await cached(key, PROJECT_TTL, async () => {
      found = (await client.listProjects(s.linkedAccountId, { search: name })).find(same);
      if (!found) throw new NotFound();
      return found._id;
    });
    return found ?? (await client.getProject(s.linkedAccountId, id));
  } catch (e) {
    if (e instanceof NotFound) throw missing(`Refold has no project named "${name}"`);
    throw e;
  }
}

// ---------------------------------------------------------------- config helpers
/** Everything the config holds right now, in the shape PUT /config needs (it replaces the whole set). */
export function currentSets(cfg: ProjectConfig) {
  const values = (fs: ProjectConfigField[]) => Object.fromEntries(fs.filter((f) => f.value !== undefined).map((f) => [f.id, f.value]));
  return {
    fields: values(cfg.fields),
    workflows: cfg.workflows.map((w) => ({ id: w.id, enabled: w.enabled, fields: values(w.fields) })),
  };
}

export async function getConfigOrNull(client: RefoldBackend, accountId: string, projectId: string, configId: string): Promise<ProjectConfig | null> {
  try { return await client.getProjectConfig(accountId, projectId, configId); } catch (e) {
    if (e instanceof RefoldError && e.refoldCode === 'REFOLD_NOT_FOUND') return null;
    throw e;
  }
}

// ---------------------------------------------------------------- the view
export interface ProjectField { id: string; name: string; type: string; required: boolean; hidden: boolean; helpText?: string; page?: string; multiple: boolean; options: Array<{ value: string; label: string }>; value: unknown; managedBy?: string }
export interface RefoldProjectView {
  mode: 'mock' | 'live';
  lookup: { projectId: string | null; projectName: string };
  found: boolean;
  project: { id: string; name: string; slug: string; environment: string; accessType: string; isPublished: boolean; pages: string[]; updatedAt: string | null } | null;
  configId: string;
  configExists: boolean;
  configIds: string[];
  apps: Array<{ slug: string; name: string; icon?: string; authType?: string; connected: boolean;
    connections: Array<{ connectionId: string; identifier?: string; profileName?: string; status?: string; connectedAt?: string }>;
    selectedConnectionId: string | null; authProfileId: string | null }>;
  fields: ProjectField[];
  workflows: Array<{ id: string; name: string; description?: string; enabled: boolean; associatedApps: string[]; fields: ProjectField[] }>;
  bindings: BindingView[];
  error?: { code: string; message: string };
}

const pageName = (p: unknown) => (typeof p === 'string' ? p : p && typeof p === 'object' ? String((p as Record<string, unknown>).name ?? (p as Record<string, unknown>)._id ?? '') : String(p));
const toField = (f: ProjectConfigField, managedBy?: string): ProjectField => ({
  id: f.id, name: f.name, type: f.field_type, required: f.required, hidden: f.hidden, ...(f.help_text ? { helpText: f.help_text } : {}), ...(f.associated_page ? { page: f.associated_page } : {}),
  multiple: f.multiple, options: f.options, value: decodeValue(f.field_type, f.value), ...(managedBy ? { managedBy } : {}),
});
const errorOf = (e: unknown) => (e instanceof RefoldError ? { code: e.refoldCode as string, message: e.message } : { code: 'SERVER_ERROR', message: (e as Error).message });

/**
 * `lite`: only what the Mappings / Field mapping screens read (the config's fields and workflows): the config ids, the applications'
 * connections and, when the config exists, the project's workflow list are not fetched (apps and configIds come back empty).
 */
export async function buildProjectView(env: RefoldEnv, requestedConfigId?: string, o: { lite?: boolean } = {}): Promise<RefoldProjectView> {
  const s = env.settings;
  const configId = requestedConfigId || s.linkedAccountId;
  const view: RefoldProjectView = {
    mode: s.mode, lookup: { projectId: s.projectId || null, projectName: s.projectName }, found: false, project: null, configId, configExists: false, configIds: [],
    apps: [], fields: [], workflows: [], bindings: bindConcepts([], []),
  };
  const client = env.client();
  if (!client) return { ...view, error: { code: 'REFOLD_NOT_CONFIGURED', message: 'Live mode needs a Refold Org API key. Open Configure and add one.' } };
  try {
    const project = await lookupProject(s, client);
    const acct = s.linkedAccountId;
    const cfgP = getConfigOrNull(client, acct, project._id, configId);
    const [configIds, cfg, wfDefs, apps] = await Promise.all([
      o.lite ? [] as string[] : client.listProjectConfigIds(acct, project._id).catch(() => [] as string[]),
      cfgP,
      // Lite: the workflows come with the config; listed only when there is no config.
      o.lite ? cfgP.then((c) => (c ? [] : client.listProjectWorkflows(acct, project._id).catch(() => []))) : client.listProjectWorkflows(acct, project._id).catch(() => []),
      o.lite ? [] : Promise.all((project.allowed_applications ?? []).map(async (slug) => {
        const a = await client.getApplication(acct, slug).catch(() => null);
        return { slug, a };
      })),
    ]);
    const declared = (project.project_config_settings?.config_fields ?? []).map(normaliseField);
    const fieldDefs = cfg ? cfg.fields : declared;
    const workflowDefs = cfg ? cfg.workflows : wfDefs.map((w) => ({ id: w.id, name: w.name, description: w.description, enabled: w.enabled, associated_app_slugs: w.associatedApps, fields: w.fields ?? ([] as ProjectConfigField[]) }));
    const bindings = bindConcepts(fieldDefs, workflowDefs);
    const managedField = new Map(bindings.filter((b) => b.kind === 'field' && b.boundId).map((b) => [b.boundId!, b.key]));
    const managedWorkflow = new Map(bindings.filter((b) => b.kind === 'workflow' && b.boundId).map((b) => [b.boundId!, b.key]));
    return {
      ...view, found: true, configExists: cfg !== null, configIds: [...new Set([acct, ...configIds])], bindings,
      project: {
        id: project._id, name: project.project_name, slug: project.project_slug ?? '', environment: project.environment ?? '', accessType: project.access_type ?? '',
        isPublished: Boolean(project.is_published), pages: (project.pages ?? []).map(pageName), updatedAt: project.updatedAt ?? null,
      },
      apps: apps.map(({ slug, a }) => ({
        slug, name: a?.name ?? slug.charAt(0).toUpperCase() + slug.slice(1), ...(a?.icon ? { icon: a.icon } : {}), ...(a?.auth_type ? { authType: a.auth_type } : {}),
        connected: Boolean(a?.connected),
        connections: (a?.connected_accounts ?? []).filter((c) => c.connection_id).map((c) => ({
          connectionId: c.connection_id!, ...(c.identifier ? { identifier: c.identifier } : {}), ...(c.auth_profile_name ? { profileName: c.auth_profile_name } : {}),
          ...(c.status ? { status: c.status } : {}), ...(c.connectedAt ? { connectedAt: c.connectedAt } : {}),
        })),
        selectedConnectionId: cfg?.connections?.[slug] ?? null, authProfileId: project.app_auth_profiles?.[slug] ?? null,
      })),
      fields: fieldDefs.map((f) => toField(f, managedField.get(f.id))),
      workflows: workflowDefs.map((w) => ({
        id: w.id, name: w.name, ...(w.description ? { description: w.description } : {}), enabled: w.enabled, associatedApps: w.associated_app_slugs,
        fields: w.fields.map((f) => toField(f, managedWorkflow.has(w.id) && normName(f.name) === normName(WORKFLOW_RULES_NAME) ? managedWorkflow.get(w.id) : undefined)),
      })),
    };
  } catch (e) {
    if (e instanceof RefoldError) return { ...view, error: errorOf(e) };
    throw e;
  }
}

// ---------------------------------------------------------------- writes
export interface ProjectConfigUpdate {
  configId?: string;
  fields?: Record<string, unknown>;
  workflows?: Array<{ id: string; enabled?: boolean; fields?: Record<string, unknown> }>;
  connections?: Record<string, string | null>;
}

function parseUpdate(body: unknown): ProjectConfigUpdate {
  const b = (body ?? {}) as Record<string, unknown>;
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (b.configId != null && (typeof b.configId !== 'string' || !b.configId.trim())) throw badRequest('configId must be text', 'configId');
  if (b.fields != null && !isObj(b.fields)) throw badRequest('fields must be an object', 'fields');
  if (b.workflows != null && !Array.isArray(b.workflows)) throw badRequest('workflows must be an array', 'workflows');
  if (b.connections != null && !isObj(b.connections)) throw badRequest('connections must be an object', 'connections');
  for (const [k, v] of Object.entries(b.connections ?? {})) if (v !== null && typeof v !== 'string') throw badRequest(`connections.${k} must be a connection id or null`, `connections.${k}`);
  const workflows = ((b.workflows as unknown[] | undefined) ?? []).map((w, i) => {
    if (!isObj(w) || typeof w.id !== 'string' || !w.id) throw badRequest('each workflow needs an id', `workflows.${i}.id`);
    if (w.enabled != null && typeof w.enabled !== 'boolean') throw badRequest('enabled must be true or false', `workflows.${i}.enabled`);
    if (w.fields != null && !isObj(w.fields)) throw badRequest('fields must be an object', `workflows.${i}.fields`);
    return { id: w.id, ...(typeof w.enabled === 'boolean' ? { enabled: w.enabled } : {}), ...(w.fields ? { fields: w.fields as Record<string, unknown> } : {}) };
  });
  return { configId: (b.configId as string | undefined)?.trim() || undefined, fields: b.fields as Record<string, unknown> | undefined, workflows, connections: b.connections as Record<string, string | null> | undefined };
}

/** Get-or-create the config, overlay the changes on its current values, PUT the full set, and return the fresh view. */
export async function updateProjectConfig(env: RefoldEnv, body: unknown): Promise<RefoldProjectView> {
  const s = env.settings;
  const upd = parseUpdate(body);
  const client = needClient(env);
  const project = await lookupProject(s, client);
  const configId = upd.configId ?? s.linkedAccountId;
  const cfg = await client.getOrCreateProjectConfig(s.linkedAccountId, project._id, { configId });
  const cur = currentSets(cfg);
  for (const [id, v] of Object.entries(upd.fields ?? {})) {
    const def = cfg.fields.find((f) => f.id === id);
    if (!def) throw badRequest(`Unknown config field "${id}"`, `fields.${id}`);
    cur.fields[id] = encodeValue(def.field_type, v);
  }
  for (const w of upd.workflows ?? []) {
    const def = cfg.workflows.find((x) => x.id === w.id);
    const target = cur.workflows.find((x) => x.id === w.id);
    if (!def || !target) throw badRequest(`Unknown workflow "${w.id}"`, 'workflows');
    if (w.enabled !== undefined) target.enabled = w.enabled;
    for (const [id, v] of Object.entries(w.fields ?? {})) {
      const fd = def.fields.find((f) => f.id === id);
      if (!fd) throw badRequest(`Unknown workflow field "${id}"`, `workflows.${w.id}.fields.${id}`);
      target.fields[id] = encodeValue(fd.field_type, v);
    }
  }
  const connections = { ...cfg.connections, ...(upd.connections ?? {}) };
  await client.putProjectConfig(s.linkedAccountId, { projectId: project._id, configId, fields: cur.fields, workflows: cur.workflows, ...(Object.keys(connections).length ? { connections } : {}) });
  return buildProjectView(env, configId);
}

export async function setWorkflowEnabled(env: RefoldEnv, workflowId: string, enabled: unknown, configId?: string): Promise<RefoldProjectView> {
  const s = env.settings;
  if (typeof enabled !== 'boolean') throw badRequest('enabled must be true or false', 'enabled');
  const client = needClient(env);
  const project = await lookupProject(s, client);
  const cid = configId || s.linkedAccountId;
  await client.getOrCreateProjectConfig(s.linkedAccountId, project._id, { configId: cid });
  await client.setProjectWorkflowEnabled(s.linkedAccountId, project._id, cid, workflowId, enabled);
  return buildProjectView(env, cid);
}

export async function listProjectsView(env: RefoldEnv, search?: string) {
  const s = env.settings;
  const client = needClient(env);
  const docs = await client.listProjects(s.linkedAccountId, { search: search?.trim() || undefined });
  return { data: docs.map((p) => ({ id: p._id, name: p.project_name, slug: p.project_slug ?? '', environment: p.environment ?? '', accessType: p.access_type ?? '', apps: p.allowed_applications ?? [] })) };
}
