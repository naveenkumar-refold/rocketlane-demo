import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sessionAuth } from '../app-api/session.js';
import { badRequest, RlError } from '../lib/errors.js';
import { LiveRefoldClient } from './client.js';
import { RefoldError } from './errors.js';
import { connectedPage, consentPage, deniedPage, expiredPage, finishOAuthSession, MockRefold, openOAuthCode } from './mock.js';
import { jiraRefoldRoutes } from './jira-routes.js';
import { onJiraConnectionChanged } from './jira-connection.js';
import { buildProjectView, listProjectsView, setWorkflowEnabled, updateProjectConfig } from './project.js';
import { resolveMappingConfig } from './mapping-config.js';
import { getStructure, listJiraSpaces, listJiraWorkTypes, saveStructure } from './jira-structure.js';
import { getFieldMappingOptions, getFieldMappingView, saveFieldMapping } from './jira-field-mapping.js';
import { loadSettings, loadStoredSettings, saveSettings, toView, withEnv } from './settings.js';
import type { ConnectForm, RefoldBackend, RefoldSettings } from './types.js';

const SLUG = /^[A-Za-z0-9._-]{1,80}$/;
const ACCOUNT_ID = /^[A-Za-z0-9._:@-]{1,120}$/;

function backendFor(s: RefoldSettings, req: FastifyRequest): RefoldBackend {
  if (s.mode === 'mock') return new MockRefold(req.server);
  if (!s.apiKey) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');
  return new LiveRefoldClient({ baseUrl: s.baseUrl, apiKey: s.apiKey });
}

const fieldError = (message: string, field: string) => new RlError(400, 'BAD_REQUEST', message, field);

/** Checks a connect request against the app's own form. Messages name fields, never their values (they can be secrets). */
function checkConnect(form: ConnectForm, body: Record<string, unknown> | undefined) {
  const raw = body?.fields ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw) || raw === null) throw badRequest('fields must be an object', 'fields');
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!form.fields.some((f) => f.name === k)) throw fieldError(`Unknown field "${k}"`, `fields.${k}`);
    if (typeof v !== 'string') throw fieldError(`${k} must be text`, `fields.${k}`);
    if (v.trim()) values[k] = v.trim();
  }
  for (const f of form.fields) {
    if (f.required && !values[f.name]) throw fieldError(`${f.label} is required`, `fields.${f.name}`);
    if (f.type === 'select' && values[f.name] && !f.options?.some((o) => o.value === values[f.name])) throw fieldError(`${f.label} has an unknown option`, `fields.${f.name}`);
  }
  const optional = (k: string) => { const v = body?.[k]; if (v == null || v === '') return undefined; if (typeof v !== 'string') throw badRequest(`${k} must be text`, k); return v.trim() || undefined; };
  const authProfileId = optional('authProfileId');
  if (authProfileId && !form.profiles.some((p) => p.id === authProfileId)) throw badRequest('authProfileId is not available for this application', 'authProfileId');
  return { fields: values, authProfileId, connectionId: optional('connectionId') };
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

    r.get('/app/refold/applications', async (req) => {
      const s = await loadSettings(app);
      const apps = await backendFor(s, req).listApplications(s.linkedAccountId);
      return { mode: s.mode, linkedAccountId: s.linkedAccountId, data: apps };
    });

    const slugOf = (req: FastifyRequest) => {
      const { slug } = req.params as { slug: string };
      if (!SLUG.test(slug)) throw badRequest('invalid application slug', 'slug');
      return slug;
    };

    r.get('/app/refold/applications/:slug', async (req) => {
      const s = await loadSettings(app);
      return backendFor(s, req).getApplication(s.linkedAccountId, slugOf(req));
    });

    r.get<{ Querystring: { authType?: string } }>('/app/refold/applications/:slug/connect-form', async (req) => {
      const s = await loadSettings(app);
      return backendFor(s, req).getConnectForm(s.linkedAccountId, slugOf(req), req.query.authType || undefined);
    });

    /** Starts a connection: `{authUrl}` to open in a popup, or `{connected}` when Refold saved it directly. */
    r.post<{ Body: Record<string, unknown> | undefined }>('/app/refold/applications/:slug/connect', async (req) => {
      const slug = slugOf(req);
      const authType = typeof req.body?.authType === 'string' && req.body.authType ? req.body.authType : undefined;
      const s = await loadSettings(app);
      const backend = backendFor(s, req);
      const form = await backend.getConnectForm(s.linkedAccountId, slug, authType);
      const result = await backend.connect(s.linkedAccountId, form, checkConnect(form, req.body));
      if (slug === 'jira' && 'connected' in result) await onJiraConnectionChanged(app.db);
      return result;
    });

    r.delete<{ Params: { slug: string; connectionId?: string } }>('/app/refold/applications/:slug/connections/:connectionId?', async (req) => {
      if (!SLUG.test(req.params.slug)) throw badRequest('invalid application slug', 'slug');
      const s = await loadSettings(app);
      await backendFor(s, req).deleteIntegration(s.linkedAccountId, req.params.slug, { connectionId: req.params.connectionId });
      if (req.params.slug === 'jira') await onJiraConnectionChanged(app.db);
      return { ok: true };
    });

    // ---- the Refold project behind the Jira block
    r.get<{ Querystring: { search?: string } }>('/app/refold/projects', async (req) => listProjectsView(app.db, await loadSettings(app), req.query.search));
    r.get<{ Querystring: { configId?: string } }>('/app/refold/project', async (req) => buildProjectView(app.db, await loadSettings(app), req.query.configId || undefined));
    r.put<{ Body: Record<string, unknown> | undefined }>('/app/refold/project/config', async (req) => updateProjectConfig(app.db, await loadSettings(app), req.body));
    r.patch<{ Params: { workflowId: string }; Body: Record<string, unknown> | undefined }>('/app/refold/project/workflows/:workflowId', async (req) => {
      const configId = typeof req.body?.configId === 'string' ? req.body.configId.trim() || undefined : undefined;
      return setWorkflowEnabled(app.db, await loadSettings(app), req.params.workflowId, req.body?.enabled, configId);
    });

    /** The Jira page's Mappings tab: the stored / existing / newly created project config, with its fields. */
    r.get('/app/refold/jira/mapping-config', async () => resolveMappingConfig(app.db, await loadSettings(app)));
    // Mappings tab, Jira Space + Structure: Refold workflows run on demand; Save validates, then writes five config fields.
    r.get('/app/refold/jira/structure', async () => getStructure(app.db, await loadSettings(app)));
    r.get('/app/refold/jira/spaces', async () => listJiraSpaces(app.db, await loadSettings(app)));
    r.get('/app/refold/jira/work-types', async (req: FastifyRequest<{ Querystring: { space_id?: string } }>) => listJiraWorkTypes(app.db, await loadSettings(app), req.query.space_id));
    r.post('/app/refold/jira/structure', async (req) => saveStructure(app.db, await loadSettings(app), req.body));
    // Mappings tab, Field Mapping: one tab per level mapped to a Jira work type; Save validates, then writes "<Level> Field Mapping".
    r.get('/app/refold/jira/field-mapping', async () => getFieldMappingView(app.db, await loadSettings(app)));
    r.get('/app/refold/jira/field-mapping/options', async (req) => getFieldMappingOptions(app.db, await loadSettings(app), req.query));
    r.post('/app/refold/jira/field-mapping', async (req) => saveFieldMapping(app.db, await loadSettings(app), req.body));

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
