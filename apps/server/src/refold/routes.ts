import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sessionAuth } from '../app-api/session.js';
import { badRequest } from '../lib/errors.js';
import { LiveRefoldClient } from './client.js';
import { RefoldError } from './errors.js';
import { authorizeHostedSession, expiredPage, hostedPage, MockRefold, openHostedCode, sessionReturnPath } from './mock.js';
import { loadSettings, loadStoredSettings, saveSettings, toView, withEnv } from './settings.js';
import type { RefoldBackend, RefoldSettings } from './types.js';

const SLUG = /^[A-Za-z0-9._-]{1,80}$/;
const ACCOUNT_ID = /^[A-Za-z0-9._:@-]{1,120}$/;

const originOf = (req: FastifyRequest) => `${(req.headers['x-forwarded-proto'] as string) ?? req.protocol}://${(req.headers['x-forwarded-host'] as string) ?? req.headers.host}`;

/** The mock hosted page is served by this server but must be reached through the origin the browser is on (the Vite proxy in dev). */
function browserOrigin(req: FastifyRequest, returnUrl?: string): string {
  try { const u = new URL(returnUrl ?? ''); if (/^https?:$/.test(u.protocol)) return u.origin; } catch { /* fall through */ }
  return originOf(req);
}

function backendFor(s: RefoldSettings, req: FastifyRequest, origin = originOf(req)): RefoldBackend {
  if (s.mode === 'mock') return new MockRefold(req.server, origin);
  if (!s.apiKey) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key. Open Configure and add one.');
  return new LiveRefoldClient({ baseUrl: s.baseUrl, apiKey: s.apiKey });
}

function validate(s: RefoldSettings) {
  if (s.mode !== 'mock' && s.mode !== 'live') throw badRequest('mode must be "mock" or "live"', 'mode');
  if (s.environment !== 'test' && s.environment !== 'production') throw badRequest('environment must be "test" or "production"', 'environment');
  try { const u = new URL(s.baseUrl); if (!/^https?:$/.test(u.protocol)) throw new Error(); } catch { throw badRequest('baseUrl must be an http(s) URL', 'baseUrl'); }
  if (!ACCOUNT_ID.test(s.linkedAccountId)) throw badRequest('linkedAccountId may only contain letters, digits and . _ : @ -', 'linkedAccountId');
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
  };
}

const errorBody = (e: unknown) => (e instanceof RefoldError ? e.toBody().errors[0]! : { errorCode: 'SERVER_ERROR', errorMessage: (e as Error).message });

/** Refold integrations: /app/refold/* (session auth) and the mock hosted Connect pages /__refold/* (public, like Refold's own). */
export async function refoldPlugin(app: FastifyInstance) {
  // The mock hosted page posts a plain HTML form (this plugin's scope only).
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

    r.post<{ Params: { slug: string }; Body: { returnUrl?: string } | undefined }>('/app/refold/applications/:slug/connect', async (req) => {
      const { slug } = req.params;
      if (!SLUG.test(slug)) throw badRequest('invalid application slug', 'slug');
      const s = await loadSettings(app);
      // Properties are stored on the Connect session and returned to the hosted page by GET /hosted-properties.
      const returnUrl = req.body?.returnUrl ?? `${originOf(req)}/settings/integrations`;
      const r2 = await backendFor(s, req, browserOrigin(req, returnUrl)).createConnectUrl(s.linkedAccountId, { slug, return_url: returnUrl });
      return { hostedUrl: r2.hosted_url };   // single-use, 5 minutes: returned to the caller, never stored
    });

    r.delete<{ Params: { slug: string; connectionId?: string } }>('/app/refold/applications/:slug/connections/:connectionId?', async (req) => {
      if (!SLUG.test(req.params.slug)) throw badRequest('invalid application slug', 'slug');
      const s = await loadSettings(app);
      await backendFor(s, req).deleteIntegration(s.linkedAccountId, req.params.slug, { connectionId: req.params.connectionId });
      return { ok: true };
    });
  });

  // ---- mock hosted Connect page (served only meaningfully in mock mode, but harmless otherwise: codes only exist in mock state)
  app.get<{ Params: { code: string } }>('/__refold/connect/:code', async (req, reply) => {
    const o = await openHostedCode(app, req.params.code);
    return reply.code(o.ok ? 200 : 410).type('text/html; charset=utf-8').header('cache-control', 'no-store').send(o.ok ? hostedPage(o) : expiredPage());
  });
  app.post<{ Params: { sid: string } }>('/__refold/authorize/:sid', async (req, reply) => {
    const r = await authorizeHostedSession(app, req.params.sid);
    if (!r) return reply.code(410).type('text/html; charset=utf-8').send(expiredPage());
    return reply.redirect(`${r.returnPath}${r.returnPath.includes('?') ? '&' : '?'}connected=${encodeURIComponent(r.slug)}`);
  });
  app.get<{ Params: { sid: string } }>('/__refold/cancel/:sid', async (req, reply) => reply.redirect((await sessionReturnPath(app, req.params.sid)) ?? '/settings/integrations'));
}
