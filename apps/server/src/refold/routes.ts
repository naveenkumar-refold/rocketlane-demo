import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sessionAuth } from '../app-api/session.js';
import { badRequest } from '../lib/errors.js';
import { LiveRefoldClient } from './client.js';
import { envFromDb } from './db-env.js';
import { checkSlug, connectApplication, deleteConnection, getApplicationView, getConnectFormView, listApplicationsView } from './applications.js';
import { RefoldError } from './errors.js';
import { connectedPage, consentPage, deniedPage, expiredPage, finishOAuthSession, MockRefold, openOAuthCode } from './mock.js';
import { jiraRefoldRoutes } from './jira-routes.js';
import { onJiraConnectionChanged } from './jira-connection.js';
import { buildProjectView, listProjectsView, setWorkflowEnabled, updateProjectConfig } from './project.js';
import { resolveMappingConfig } from './mapping-config.js';
import { getStructure, listJiraSpaces, listJiraWorkTypes, saveJiraSpace, saveStructure, searchJiraWorkItems } from './jira-structure.js';
import { getFieldMappingOptions, getFieldMappingView, getStatusValues, saveFieldMapping, saveFieldMappings } from './jira-field-mapping.js';
import { getSyncRulesPreviewTasks, getSyncRulesView, saveSyncRules } from './jira-sync-rules.js';
import { loadSettings, loadStoredSettings, saveSettings, toView, withEnv } from './settings.js';
import type { RefoldBackend, RefoldSettings } from './types.js';
import { getFieldMappingScreen, getMappingsScreen } from './jira-screens.js';

const ACCOUNT_ID = /^[A-Za-z0-9._:@-]{1,120}$/;

function backendFor(s: RefoldSettings, req: FastifyRequest): RefoldBackend {
  if (s.mode === 'mock') return new MockRefold(req.server);
  if (!s.apiKey) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');
  return new LiveRefoldClient({ baseUrl: s.baseUrl, apiKey: s.apiKey });
}

function validate(s: RefoldSettings) {
  if (s.mode !== 'mock' && s.mode !== 'live') throw badRequest('mode must be "mock" or "live"', 'mode');
  if (s.environment !== 'test' && s.environment !== 'production') throw badRequest('environment must be "test" or "production"', 'environment');
  try { const u = new URL(s.baseUrl); if (!/^https?:$/.test(u.protocol)) throw new Error(); } catch { throw badRequest('baseUrl must be an http(s) URL', 'baseUrl'); }
  if (!ACCOUNT_ID.test(s.linkedAccountId)) throw badRequest('linkedAccountId may only contain letters, digits and . _ : @ -', 'linkedAccountId');
  if (!/^[A-Za-z0-9_-]{0,80}$/.test(s.projectId)) throw badRequest('projectId may only contain letters, digits, _ and -', 'projectId');
  if (!s.linkedAccountName.trim()) throw badRequest('linkedAccountName is required', 'linkedAccountName');
  if (s.apiKey) {
    if (!/^(pk|tk)/.test(s.apiKey)) throw badRequest('API keys start with "pk" (production) or "tk" (test)', 'apiKey');
    if ((s.apiKey.startsWith('pk') ? 'production' : 'test') !== s.environment) throw badRequest(`This is a ${s.apiKey.startsWith('pk') ? 'production' : 'test'} key but the environment is ${s.environment}`, 'environment');
  }
  if (s.mode === 'live' && !s.apiKey) throw badRequest('Live mode needs an Org API key', 'apiKey');
}

/** Merge a (partial) request body over settings. A blank/absent apiKey keeps the current one. */
function merge(base: RefoldSettings, body: Record<string, unknown> | undefined): RefoldSettings {
  const b = body ?? {};
  const str = (k: keyof RefoldSettings) => (typeof b[k] === 'string' ? (b[k] as string).trim() : undefined);
  return {
    mode: (str('mode') ?? base.mode) as RefoldSettings['mode'],
    baseUrl: (str('baseUrl') || base.baseUrl).replace(/\/+$/, ''),
    apiKey: str('apiKey') || base.apiKey,
    environment: (str('environment') ?? base.environment) as RefoldSettings['environment'],
    linkedAccountId: str('linkedAccountId') || base.linkedAccountId,
    linkedAccountName: str('linkedAccountName') || base.linkedAccountName,
    projectId: str('projectId') ?? base.projectId,   // '' clears it: look the project up by name
    projectName: str('projectName') || base.projectName,
  };
}

const errorBody = (e: unknown) => (e instanceof RefoldError ? e.toBody().errors[0]! : { errorCode: 'SERVER_ERROR', errorMessage: (e as Error).message });

/** Refold integrations: /app/refold/* (session auth) and the mock OAuth consent pages /__refold/oauth/* (public, like a provider's own). */
export async function refoldPlugin(app: FastifyInstance) {
  // The mock consent page posts a plain HTML form (this plugin's scope only).
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => done(null, body));
  const dbEnv = async () => envFromDb(app.db, await loadSettings(app));
  await app.register(async (r) => {
    r.addHook('preHandler', sessionAuth(app));

    r.get('/app/refold/settings', async () => toView(await loadSettings(app)));

    r.put<{ Body: Record<string, unknown> }>('/app/refold/settings', async (req) => {
      const next = merge(await loadStoredSettings(app), req.body);
      validate(withEnv(next));
      await saveSettings(app, next);
      const effective = await loadSettings(app);
      const linkedAccount = await backendFor(effective, req).upsertLinkedAccount(effective.linkedAccountId, effective.linkedAccountName);
      return { settings: toView(effective), linkedAccount };
    });

    /** Optional body overrides (unsaved drawer values) for the check only. */
    r.post<{ Body: Record<string, unknown> | undefined }>('/app/refold/test', async (req) => {
      const s = merge(await loadSettings(app), req.body);
      try {
        validate(s);
        const apps = await backendFor(s, req).listApplications(s.linkedAccountId);
        return { ok: true, mode: s.mode, applicationCount: apps.length, connectedCount: apps.filter((a) => a.connected).length };
      } catch (e) {
        if (e instanceof RefoldError || (e as { statusCode?: number }).statusCode === 400) return { ok: false, mode: s.mode, error: errorBody(e) };
        throw e;
      }
    });

    r.get('/app/refold/applications', async () => listApplicationsView(await dbEnv()));
    r.get<{ Params: { slug: string } }>('/app/refold/applications/:slug', async (req) => getApplicationView(await dbEnv(), req.params.slug));
    r.get<{ Params: { slug: string }; Querystring: { authType?: string } }>('/app/refold/applications/:slug/connect-form', async (req) =>
      getConnectFormView(await dbEnv(), req.params.slug, req.query.authType || undefined));
    /** Starts a connection: `{authUrl}` to open in a popup, or `{connected}` when Refold saved it directly. */
    r.post<{ Params: { slug: string }; Body: Record<string, unknown> | undefined }>('/app/refold/applications/:slug/connect', async (req) => {
      checkSlug(req.params.slug);
      return connectApplication(await dbEnv(), req.params.slug, req.body, () => onJiraConnectionChanged(app.db));
    });
    r.delete<{ Params: { slug: string; connectionId?: string } }>('/app/refold/applications/:slug/connections/:connectionId?', async (req) => {
      checkSlug(req.params.slug);
      return deleteConnection(await dbEnv(), req.params.slug, req.params.connectionId, () => onJiraConnectionChanged(app.db));
    });

    // ---- the Refold project behind the Jira block
    r.get<{ Querystring: { search?: string } }>('/app/refold/projects', async (req) => listProjectsView(await dbEnv(), req.query.search));
    r.get<{ Querystring: { configId?: string } }>('/app/refold/project', async (req) => buildProjectView(await dbEnv(), req.query.configId || undefined));
    r.put<{ Body: Record<string, unknown> | undefined }>('/app/refold/project/config', async (req) => updateProjectConfig(await dbEnv(), req.body));
    r.patch<{ Params: { workflowId: string }; Body: Record<string, unknown> | undefined }>('/app/refold/project/workflows/:workflowId', async (req) => {
      const configId = typeof req.body?.configId === 'string' ? req.body.configId.trim() || undefined : undefined;
      return setWorkflowEnabled(await dbEnv(), req.params.workflowId, req.body?.enabled, configId);
    });

    /** The Jira page's Mappings tab: the stored / existing / newly created project config, with its fields. */
    r.get('/app/refold/jira/mapping-config', async () => resolveMappingConfig(await dbEnv()));
    // Mappings tab, Jira Space + Structure: Refold workflows run on demand; Save validates, then writes five config fields.
    r.get('/app/refold/jira/mappings', async () => getMappingsScreen(await dbEnv()));
    r.get('/app/refold/jira/structure', async () => getStructure(await dbEnv()));
    r.get('/app/refold/jira/spaces', async () => listJiraSpaces(await dbEnv()));
    r.get('/app/refold/jira/work-types', async (req: FastifyRequest<{ Querystring: { space_id?: string } }>) => listJiraWorkTypes(await dbEnv(), req.query.space_id));
    r.post('/app/refold/jira/space', async (req) => saveJiraSpace(await dbEnv(), req.body));
    r.post('/app/refold/jira/structure', async (req) => saveStructure(await dbEnv(), req.body));
    r.get('/app/refold/jira/work-items', async (req) => searchJiraWorkItems(await dbEnv(), req.query as Record<string, unknown>));
    // Mappings tab, Field Mapping: one tab per level mapped to a Jira work type; Save validates, then writes "<Level> Field Mapping".
    r.get('/app/refold/jira/field-mapping', async () => getFieldMappingView(await dbEnv()));
    r.get('/app/refold/jira/field-mapping/screen', async () => getFieldMappingScreen(await dbEnv()));
    r.get('/app/refold/jira/field-mapping/options', async (req) => getFieldMappingOptions(await dbEnv(), req.query));
    r.get('/app/refold/jira/field-mapping/status-values', async (req) => getStatusValues(await dbEnv(), req.query));
    r.post('/app/refold/jira/field-mapping', async (req) => saveFieldMapping(await dbEnv(), req.body));
    r.post('/app/refold/jira/field-mapping/batch', async (req) => saveFieldMappings(await dbEnv(), req.body));
    // Sync rules (rl_project: a project's override of the workspace rules)
    type RuleQ = FastifyRequest<{ Querystring: { rl_project?: string; project_id?: string } }>;
    const rlp = (req: RuleQ) => (req.query.rl_project && /^\d{1,20}$/.test(req.query.rl_project) ? req.query.rl_project : null);
    r.get('/app/refold/jira/sync-rules', async (req: RuleQ) => getSyncRulesView(await dbEnv(), rlp(req)));
    r.put('/app/refold/jira/sync-rules', async (req: RuleQ) => saveSyncRules(await dbEnv(), req.body, rlp(req)));
    r.get('/app/refold/jira/sync-rules/options', async (req: RuleQ) => getSyncRulesView(await dbEnv(), rlp(req), true));
    r.get('/app/refold/jira/sync-rules/preview', async (req: RuleQ) => getSyncRulesPreviewTasks(await dbEnv(), rlp(req) ?? req.query.project_id ?? null));

    await jiraRefoldRoutes(r);
  });

  // ---- mock OAuth consent page (codes only exist in mock state, so these are inert in live mode)
  const html = (reply: import('fastify').FastifyReply, code: number, page: string) => reply.code(code).type('text/html; charset=utf-8').header('cache-control', 'no-store').send(page);
  app.get<{ Params: { code: string } }>('/__refold/oauth/:code', async (req, reply) => {
    const o = await openOAuthCode(app, req.params.code);
    return o.ok ? html(reply, 200, consentPage(o)) : html(reply, 410, expiredPage());
  });
  app.post<{ Params: { sid: string } }>('/__refold/oauth/:sid/authorize', async (req, reply) =>
    (await finishOAuthSession(app, req.params.sid, true)) ? html(reply, 200, connectedPage()) : html(reply, 410, expiredPage()));
  app.post<{ Params: { sid: string } }>('/__refold/oauth/:sid/deny', async (req, reply) =>
    (await finishOAuthSession(app, req.params.sid, false)) ? html(reply, 200, deniedPage()) : html(reply, 410, expiredPage()));
}
