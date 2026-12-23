import { badRequest, notFound, RlError, serverError } from '../lib/errors.js';
import { connectApplication, deleteConnection, getApplicationView, getConnectFormView, listApplicationsView } from '../refold/applications.js';
import type { RefoldEnv } from '../refold/env.js';
import { RefoldError } from '../refold/errors.js';
import { clearJiraCaches } from '../refold/jira-actions.js';
import { deriveJiraConnection, liveSiteOf, mockSiteOf } from '../refold/jira-connection-state.js';
import { getFieldMappingOptions, getFieldMappingView, getStatusValues, saveFieldMapping, saveFieldMappings } from '../refold/jira-field-mapping.js';
import { getSyncRulesPreviewTasks, getSyncRulesView, saveSyncRules } from '../refold/jira-sync-rules.js';
import { getFieldMappingScreen, getMappingsScreen } from '../refold/jira-screens.js';
import { getStructure, listJiraSpaces, listJiraWorkTypes, saveJiraSpace, saveStructure, searchJiraWorkItems } from '../refold/jira-structure.js';
import { readSetupField, writeSetupField } from '../refold/jira-setup.js';
import { getProjectLink, linkProject, resolveMappingConfig } from '../refold/mapping-config.js';
import { getProjectWorkItem, refoldWorkflowFieldStore, setProjectWorkItem, type ProjectFieldStore } from '../refold/project-work-item.js';
import { forgetLookups } from '../refold/request-cache.js';
import { ensureWebhookFor } from './webhook.js';
import { envFrom, KV, kvGet, kvSet, log, param, PARAMS, type EnvOptions } from './env.js';
import type { ConnectionView, JiraApiRequest, JiraApiResponse, RliArgs, RliCore, SetupMode } from './types.js';

/**
 * The `jiraApi` server action: one request of the Jira settings page, routed to the same code as the Fastify routes
 * (/app/refold/jira/*, /app/refold/applications*) plus two app-only routes (/app/rl/*). Never throws for expected errors: they come
 * back as `{ status, body }` with the Fastify app's error envelope `{ errors: [{ errorCode, errorMessage, field? }] }`.
 */

type Query = Record<string, string>;
interface Req { env: () => Promise<RefoldEnv>; /** The project's Rocketlane field "Jira Work Item ID". */ projectFields: (env: RefoldEnv) => ProjectFieldStore; /** The Rocketlane project of a project-tab request (query rl_project), else null. */ rlProject: string | null; r: RliCore; args: RliArgs | undefined; params: Record<string, string>; query: Query; body: unknown; onJiraChanged: () => Promise<void> }
/** shared: with rl_project, also answered when the workspace uses one space for all projects (on the workspace's config). */
interface Route { method: string; pattern: RegExp; keys: string[]; run: (q: Req) => Promise<unknown>; shared?: boolean }

const routes: Route[] = [];
/** `:name` segments and an optional trailing `:name?`, as in Fastify. */
function route(method: string, path: string, run: Route['run'], o: { shared?: boolean } = {}) {
  const keys: string[] = [];
  const src = path.replace(/\/:([A-Za-z]+)(\?)?/g, (_m, k: string, opt: string | undefined) => { keys.push(k); return opt ? '(?:/([^/]+))?' : '/([^/]+)'; });
  routes.push({ method, pattern: new RegExp(`^${src}/?$`), keys, run, ...o });
}

const SETUPS: SetupMode[] = ['single', 'per_project'];

// ---- the Mappings tab (same handlers as apps/server/src/refold/routes.ts)
route('GET', '/app/refold/jira/mapping-config', async (q) => resolveMappingConfig(await q.env()));
route('GET', '/app/refold/jira/mappings', async (q) => getMappingsScreen(await q.env()));
route('GET', '/app/refold/jira/structure', async (q) => getStructure(await q.env()));
route('GET', '/app/refold/jira/spaces', async (q) => listJiraSpaces(await q.env()));
route('GET', '/app/refold/jira/work-types', async (q) => listJiraWorkTypes(await q.env(), q.query.space_id), { shared: true });
route('POST', '/app/refold/jira/space', async (q) => saveJiraSpace(await q.env(), q.body));
route('POST', '/app/refold/jira/structure', async (q) => saveStructure(await q.env(), q.body));
route('GET', '/app/refold/jira/work-items', async (q) => searchJiraWorkItems(await q.env(), q.query), { shared: true });
route('GET', '/app/refold/jira/field-mapping', async (q) => getFieldMappingView(await q.env()));
route('GET', '/app/refold/jira/field-mapping/screen', async (q) => getFieldMappingScreen(await q.env()));
route('GET', '/app/refold/jira/field-mapping/options', async (q) => getFieldMappingOptions(await q.env(), q.query));
route('GET', '/app/refold/jira/field-mapping/status-values', async (q) => getStatusValues(await q.env(), q.query));
route('POST', '/app/refold/jira/field-mapping', async (q) => saveFieldMapping(await q.env(), q.body));
route('POST', '/app/refold/jira/field-mapping/batch', async (q) => saveFieldMappings(await q.env(), q.body));
// Sync rules: with rl_project (shared), a project's own rules; see refold/jira-sync-rules.ts.
route('GET', '/app/refold/jira/sync-rules', async (q) => getSyncRulesView(await q.env(), q.rlProject), { shared: true });
route('PUT', '/app/refold/jira/sync-rules', async (q) => saveSyncRules(await q.env(), q.body, q.rlProject), { shared: true });
route('GET', '/app/refold/jira/sync-rules/options', async (q) => getSyncRulesView(await q.env(), q.rlProject, true), { shared: true });
route('GET', '/app/refold/jira/sync-rules/preview', async (q) => getSyncRulesPreviewTasks(await q.env(), q.rlProject ?? q.query.project_id ?? null), { shared: true });
// ---- Refold applications (connect / disconnect Jira)
route('GET', '/app/refold/applications', async (q) => listApplicationsView(await q.env()));
route('GET', '/app/refold/applications/:slug', async (q) => getApplicationView(await q.env(), q.params.slug));
route('GET', '/app/refold/applications/:slug/connect-form', async (q) => getConnectFormView(await q.env(), q.params.slug, q.query.authType || undefined));
route('POST', '/app/refold/applications/:slug/connect', async (q) =>
  connectApplication(await q.env(), q.params.slug, (q.body && typeof q.body === 'object' ? q.body : undefined) as Record<string, unknown> | undefined, q.onJiraChanged));
route('DELETE', '/app/refold/applications/:slug/connections/:connectionId?', async (q) => deleteConnection(await q.env(), q.params.slug, q.params.connectionId, q.onJiraChanged));
// ---- app only
route('GET', '/app/rl/connection', async (q) => connectionView(q));
// ---- the project tab ("Each project connects to its own space"): rl_project in the query names the Rocketlane project
route('GET', '/app/rl/project', async (q) => getProjectLink(await q.env(), needProject(q)));
route('POST', '/app/rl/project/link', async (q) => linkProject(await q.env(), needProject(q)));
// ---- one space for all projects: the project's own Jira work item (Rocketlane project field "Jira Work Item ID")
route('GET', '/app/rl/project/work-item', async (q) => { const env = await q.env(); return getProjectWorkItem(env, q.projectFields(env), needProject(q)); }, { shared: true });
route('PUT', '/app/rl/project/work-item', async (q) => { const env = await q.env(); return setProjectWorkItem(env, q.projectFields(env), needProject(q), q.body); }, { shared: true });
route('PUT', '/app/rl/setup', async (q) => {
  const setup = (q.body as { setup?: unknown } | null)?.setup;
  if (typeof setup !== 'string' || !SETUPS.includes(setup as SetupMode)) throw badRequest('setup must be "single" or "per_project"', 'setup');
  // Refold's workflows read the choice from the config field "Jira Setup" (default config): save it there first, then in the app's kv.
  const env = await q.env();
  if (env.client() && !(await writeSetupField(env, setup as SetupMode))) log(q.r, `the Refold config has no "Jira Setup" field: the setup is kept in the app only`);
  await kvSet(q.r, KV.setup, setup);
  return connectionView(q);
});

/**
 * The workspace's setup: the "Jira Setup" field of the linked account's default config in Refold when it holds a value (kept in kv
 * too), else the app's kv. A kv value saved before the field existed is written to Refold. Refold being unreachable falls back to kv.
 */
async function currentSetup(r: RliCore, env: RefoldEnv): Promise<SetupMode | null> {
  const stored = await kvGet<unknown>(r, KV.setup);
  const kvMode = SETUPS.includes(stored as SetupMode) ? (stored as SetupMode) : null;
  try {
    const field = await readSetupField(env);
    if (field?.value) {
      if (field.value !== kvMode) await kvSet(r, KV.setup, field.value).catch(() => undefined);
      return field.value;
    }
    if (field && kvMode) await writeSetupField(env, kvMode);
  } catch (e) {
    if (!(e instanceof RlError)) throw e;
    log(r, `reading "Jira Setup" from Refold failed: ${e.message}`);
  }
  return kvMode;
}

function needProject(q: Req): string {
  if (!q.rlProject) throw badRequest('rl_project is required', 'rl_project');
  return q.rlProject;
}
/** Rocketlane project ids are numbers; allow ids up to 64 letters, digits, - and _. */
const RL_PROJECT = /^[A-Za-z0-9_-]{1,64}$/;
export const PER_PROJECT_OFF = 'Jira is set up once for all projects in this workspace, so projects are not linked one by one.';

/** The linked account, whether Refold is usable, the Jira connection Refold holds for it, and the chosen setup. */
async function connectionView(q: Req): Promise<ConnectionView> {
  const env = await q.env();
  const s = env.settings;
  const view: ConnectionView = {
    linkedAccountId: s.linkedAccountId,
    refold: { configured: false, error: null },
    jira: { status: 'not_connected', site: null, account: null, connectionId: null },
    setup: await currentSetup(q.r, env),
    webhook: { status: 'not_connected', url: null, jql: null, id: null, error: null },
  };
  const client = env.client();
  if (!client) return view;
  view.refold.configured = true;
  try {
    const c = await deriveJiraConnection(s, client, async (a) => (s.mode === 'mock' ? mockSiteOf(a.site_name) : liveSiteOf(client, s, a.connection_id)));
    if (c) view.jira = { status: c.status === 'connected' ? 'connected' : 'disconnected', site: c.site || null, account: c.identifier || null, connectionId: c.connectionId };
  } catch (e) {
    if (!(e instanceof RefoldError)) throw e;
    view.refold.error = e.message;
  }
  // The first page load after Jira is connected creates the linked account's Jira webhook (later loads only read its record).
  if (view.jira.status === 'connected') view.webhook = await ensureWebhookFor(q.r, env, { light: true, site: view.jira.site });
  return view;
}

/** An error as the Fastify error handler would answer it. */
export function errorResponse(r: RliCore, e: unknown): JiraApiResponse {
  let err: RlError;
  if (e instanceof RlError) err = e;
  else if ((e as { statusCode?: number })?.statusCode === 400) err = badRequest((e as Error).message);
  else {
    log(r, `jiraApi: unexpected error: ${(e as Error)?.message ?? String(e)}`);
    err = serverError();
  }
  return { status: err.statusCode, body: err.toBody() };
}

export interface JiraApiOptions extends EnvOptions {
  /** Replaces the Rocketlane API for the project field "Jira Work Item ID" (the dev route: this server's database). */
  projectFields?: ProjectFieldStore;
  /** Runs after the Jira connection changed (connect finished, deleted). Default: clear the Jira caches. */
  onJiraChanged?: () => Promise<void>;
}

/** The server action. `opts` is for the local dev route only. */
export async function jiraApi(r: RliCore, args?: RliArgs, opts: JiraApiOptions = {}): Promise<JiraApiResponse> {
  const raw = (args && typeof args === 'object' && 'payload' in args ? args.payload : args) as Partial<JiraApiRequest> | undefined;
  const method = typeof raw?.method === 'string' ? raw.method.toUpperCase() : '';
  const path = typeof raw?.path === 'string' ? raw.path : '';
  if (!method || !path.startsWith('/')) return errorResponse(r, badRequest('payload needs a method and a path', !method ? 'method' : 'path'));

  const url = new URL(path, 'http://app.invalid');
  const query: Query = {};
  url.searchParams.forEach((v, k) => { if (!(k in query)) query[k] = v; });

  let match: { route: Route; params: Record<string, string> } | null = null;
  for (const rt of routes) {
    if (rt.method !== method) continue;
    const m = rt.pattern.exec(url.pathname);
    if (!m) continue;
    const params: Record<string, string> = {};
    rt.keys.forEach((k, i) => { if (m[i + 1] !== undefined) params[k] = decodeURIComponent(m[i + 1]!); });
    match = { route: rt, params };
    break;
  }
  if (!match) {
    log(r, `jiraApi ${method} ${url.pathname} -> 404`);
    return { status: 404, body: notFound().toBody() };
  }

  const rlProject = query.rl_project ?? null;
  if (rlProject !== null && !RL_PROJECT.test(rlProject)) return errorResponse(r, badRequest('rl_project must be a Rocketlane project id', 'rl_project'));
  let env: Promise<RefoldEnv> | null = null;
  // A project-tab request works on that project's own Refold config, and only while the workspace uses per-project setup.
  const scopedEnv = async (): Promise<RefoldEnv> => {
    const e = await envFrom(r, args, opts);
    if (!rlProject) return e;
    if ((await currentSetup(r, e)) !== 'per_project') {
      if (match!.route.shared) return e;
      throw new RlError(409, 'PER_PROJECT_OFF', PER_PROJECT_OFF);
    }
    return { ...e, scope: { kind: 'project', rlProjectId: rlProject } };
  };
  const q: Req = {
    env: () => (env ??= scopedEnv()), rlProject,
    projectFields: (env) => opts.projectFields ?? refoldWorkflowFieldStore(env), r, args, params: match.params, query, body: raw?.body,
    onJiraChanged: opts.onJiraChanged ?? (async () => clearJiraCaches()),
  };
  try {
    const body = await match.route.run(q);
    log(r, `jiraApi ${method} ${url.pathname} -> 200`);
    return { status: 200, body: body ?? null };
  } catch (e) {
    // Refold could not find the project or a workflow: the kept lookups may be out of date, so the next request reads them again.
    const made = env as Promise<RefoldEnv> | null;   // set by q.env() during the route, if it ran
    if (e instanceof RefoldError && (e.refoldCode === 'REFOLD_NOT_FOUND' || e.refoldCode === 'PROJECT_NOT_FOUND') && made) {
      await made.then((x) => forgetLookups(x.client())).catch(() => undefined);
    }
    const res = errorResponse(r, e);
    log(r, `jiraApi ${method} ${url.pathname} -> ${res.status}`);
    return res;
  }
}
