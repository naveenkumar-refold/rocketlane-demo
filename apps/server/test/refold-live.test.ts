import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { clearSessionTokenCache } from '../src/refold/client.js';

interface Seen { method: string; path: string; query: Record<string, string>; headers: http.IncomingHttpHeaders; body: any }
let fake: http.Server; let seen: Seen[]; let base: string;
/** Per-test override: return a response for a request, or undefined to use the default. */
let override: ((r: Seen, res: http.ServerResponse) => boolean) | null = null;
let tokenSeq = 0;

const KEY = 'tk_fake_live_key_9999';
const APPS = [{ slug: 'jira', name: 'Jira', icon: 'https://x/jira.png', auth_type: 'oauth2', connected: true, connected_accounts: [{ identifier: 'acme' }] }, { slug: 'slack', name: 'Slack', auth_type: 'oauth2', connected: false, connected_accounts: [] }];

const JIRA_SCHEMA = {
  slug: 'jira', name: 'Jira', supported_auth_types: ['oauth2'],
  auth_types: { oauth2: [{
    grant_type: 'authorization_code',
    profile_fields: [{ name: 'client_id', label: 'Client ID', type: 'text', required: true }, { name: 'client_secret', label: 'Client Secret', type: 'password', required: true },
      { name: 'callback_url', label: 'Callback URL', type: 'text', required: false, disabled: true, value: 'https://refold.example.test/api/v1/jira/callback' }],
    connection_fields: [{ name: 'site_name', label: 'Site Name', type: 'text', required: true }, { name: 'fixed', label: 'Fixed', type: 'text', required: false, disabled: true, value: 'x' }],
  }] },
};
const HIBOB_SCHEMA = {
  slug: 'hibob', name: 'HiBob', supported_auth_types: ['keybased'],
  auth_types: { keybased: { connection_fields: [{ name: 'service_user_id', label: 'Service User ID', type: 'text', required: true }, { name: 'token', label: 'Token', type: 'password', required: true }] } },
};
const PROFILES = [
  { _id: 'prof_shared', name: 'Shared', linked_account_id: null, is_default: false, auth_type: 'oauth2', oauth2: { grant_type: 'authorization_code', client_id: 'fake-client-id', client_secret: 'fake-client-secret' } },
  { _id: 'prof_own', name: 'Own', linked_account_id: 'rocketlane-acme', is_default: true, auth_type: 'oauth2', oauth2: { client_secret: 'fake-client-secret' } },
  { _id: 'prof_other', name: 'Someone else', linked_account_id: '0001', is_default: false, auth_type: 'oauth2' },
  { _id: 'prof_key', name: 'Wrong type', linked_account_id: null, is_default: false, auth_type: 'keybased' },
];

beforeAll(async () => {
  fake = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const u = new URL(req.url!, 'http://x');
      const raw = Buffer.concat(chunks).toString();
      const s: Seen = { method: req.method!, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: req.headers, body: raw ? JSON.parse(raw) : undefined };
      seen.push(s);
      if (override?.(s, res)) return;
      const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (s.path === '/api/v2/public/linked-account' && s.method === 'PUT') return send(200, { account_id: s.body.account_id, name: s.body.name, new_account: true });
      if (s.path.startsWith('/api/v2/public/linked-account/integration/') && s.method === 'DELETE') return send(200, { account_id: s.query.linked_account_id });
      if (s.path === '/api/v2/public/application') return send(200, s.query.slug ? APPS.find((a) => a.slug === s.query.slug) : APPS);
      if (s.path === '/api/v2/public/auth-schema/jira') return send(200, JIRA_SCHEMA);
      if (s.path === '/api/v2/public/auth-schema/hibob') return send(200, HIBOB_SCHEMA);
      if (s.path === '/api/v2/public/auth-profile') return send(200, { docs: PROFILES });
      if (s.path === '/api/v2/f-sdk/application/jira') return send(200, { auth_type_options: { oauth2: [{ name: 'site_name', label: 'Site Name', placeholder: 'Please enter the site name', required: true, type: 'text' }] } });
      if (s.path === '/api/v1/jira/integrate') return send(200, { auth_url: 'https://auth.example.test/authorize?state=fake-state' });
      if (s.path === '/api/v2/app/hibob/save') return send(200, { success: true });
      if (s.path === '/api/v2/public/session-token') return send(200, { token: `session-${++tokenSeq}`, expires_in: 604800 });
      send(404, { error: 'nope' });
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
});
afterAll(() => { fake.close(); });

let app: FastifyInstance;
beforeEach(async () => { seen = []; override = null; tokenSeq = 0; clearSessionTokenCache(); app = await testApp(); });
afterEach(async () => { await app.close(); delete process.env.REFOLD_TIMEOUT_MS; delete process.env.REFOLD_BASE_URL; delete process.env.REFOLD_API_KEY; delete process.env.REFOLD_LINKED_ACCOUNT_ID; });

const j = async (method: string, url: string, body?: unknown) => {
  const r = await app.inject({ method: method as any, url, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, payload: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : undefined };
};
const goLive = (extra: Record<string, unknown> = {}) => j('PUT', '/app/refold/settings', { mode: 'live', baseUrl: base, apiKey: KEY, environment: 'test', linkedAccountId: 'rocketlane-acme', linkedAccountName: 'Acme', ...extra });

describe('Refold live mode (fake HTTP server)', () => {
  it('saving live settings upserts the linked account with the Org API key', async () => {
    const r = await goLive();
    expect(r.status).toBe(200);
    expect(r.body.settings).toMatchObject({ mode: 'live', apiKeySet: true, apiKeyLast4: '9999', linkedAccountId: 'rocketlane-acme' });
    expect(JSON.stringify(r.body)).not.toContain(KEY);
    expect(r.body.linkedAccount).toMatchObject({ account_id: 'rocketlane-acme', name: 'Acme' });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: 'PUT', path: '/api/v2/public/linked-account', body: { account_id: 'rocketlane-acme', name: 'Acme' } });
    expect(seen[0]!.headers['x-api-key']).toBe(KEY);
    expect(seen[0]!.headers.authorization).toBeUndefined();
  });

  it('lists applications with x-api-key and the linked_account_id header; test endpoint reports the count', async () => {
    await goLive(); seen = [];
    const r = await j('GET', '/app/refold/applications');
    expect(r.body.data).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: 'GET', path: '/api/v2/public/application' });
    expect(seen[0]!.headers['x-api-key']).toBe(KEY);
    expect(seen[0]!.headers['linked_account_id']).toBe('rocketlane-acme');
    const t = await j('POST', '/app/refold/test');
    expect(t.body).toMatchObject({ ok: true, mode: 'live', applicationCount: 2, connectedCount: 1 });
  });

  it('status endpoint sends ?slug= and returns the single application', async () => {
    await goLive(); seen = [];
    const r = await j('GET', '/app/refold/applications/jira');
    expect(r.body).toMatchObject({ slug: 'jira', connected: true });
    expect(seen[0]).toMatchObject({ method: 'GET', path: '/api/v2/public/application', query: { slug: 'jira' } });
    expect(seen[0]!.headers['linked_account_id']).toBe('rocketlane-acme');
  });

  describe('in-app connect', () => {
    it('connect-form maps the auth schema: connection fields only, disabled dropped, placeholder merged, profiles filtered without secrets', async () => {
      await goLive(); seen = [];
      const r = await j('GET', '/app/refold/applications/jira/connect-form');
      expect(r.status).toBe(200);
      expect(r.body).toEqual({
        slug: 'jira', name: 'Jira', authType: 'oauth2', grantType: 'authorization_code', flow: 'oauth',
        fields: [{ name: 'site_name', label: 'Site Name', type: 'text', required: true, placeholder: 'Please enter the site name' }],
        profiles: [{ id: 'prof_shared', name: 'Shared', isDefault: false }, { id: 'prof_own', name: 'Own', isDefault: true }],
      });
      expect(JSON.stringify(r.body)).not.toMatch(/fake-client|callback|client_secret/);
      const schema = seen.find((s) => s.path === '/api/v2/public/auth-schema/jira')!;
      expect(schema.headers['x-api-key']).toBe(KEY);
      const prof = seen.find((s) => s.path === '/api/v2/public/auth-profile')!;
      expect(prof.query).toEqual({ application_slug: 'jira', product: 'embedded', limit: '100' });
      expect(prof.headers['x-api-key']).toBe(KEY);
      expect(seen.find((s) => s.path === '/api/v2/f-sdk/application/jira')!.headers.authorization).toBe('Bearer session-1');
    });

    it('placeholder and profile 404 failures degrade quietly', async () => {
      await goLive();
      override = (s, res) => {
        if (s.path === '/api/v2/f-sdk/application/jira' || s.path === '/api/v2/public/auth-profile') { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"message":"nope"}'); return true; }
        return false;
      };
      const r = await j('GET', '/app/refold/applications/jira/connect-form');
      expect(r.status).toBe(200);
      expect(r.body.fields).toEqual([{ name: 'site_name', label: 'Site Name', type: 'text', required: true }]);
      expect(r.body.profiles).toEqual([]);
    });

    it('an app with no auth schema (404) gets its form from the SDK application auth_type_options; secret-named fields are masked', async () => {
      await goLive();
      override = (s, res) => {
        const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); return true; };
        if (s.path === '/api/v2/public/auth-schema/hibob') return send(404, { error: 'SERVER_ERROR', message: 'No auth schema for application hibob' });
        if (s.path === '/api/v2/f-sdk/application/hibob') return send(200, { slug: 'hibob', name: 'HiBob', auth_type: 'keybased', auth_type_options: { keybased: [
          { name: 'service_id', label: 'Service ID', placeholder: 'Please enter the Service ID', required: true, type: 'text' },
          { name: 'service_token', label: 'Service Token', placeholder: 'Please enter the Service Token', required: true, type: 'text' }] } });
        if (s.path === '/api/v2/public/auth-profile') return send(200, { docs: [] });
        return false;
      };
      const r = await j('GET', '/app/refold/applications/hibob/connect-form');
      expect(r.status).toBe(200);
      expect(r.body).toEqual({
        slug: 'hibob', name: 'HiBob', authType: 'keybased', flow: 'credentials', profiles: [],
        fields: [
          { name: 'service_id', label: 'Service ID', type: 'text', required: true, placeholder: 'Please enter the Service ID' },
          { name: 'service_token', label: 'Service Token', type: 'password', required: true, placeholder: 'Please enter the Service Token' },
        ],
      });
    });

    it('OAuth connect: session token, then POST /api/v1/jira/integrate with Bearer and the exact body; connection_id only on reconnect', async () => {
      await goLive(); seen = [];
      const r = await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: '  acme  ' }, authProfileId: 'prof_own' });
      expect(r.body).toEqual({ authUrl: 'https://auth.example.test/authorize?state=fake-state' });
      const integrate = seen.filter((s) => s.path === '/api/v1/jira/integrate');
      expect(integrate).toHaveLength(1);
      expect(integrate[0]).toMatchObject({ method: 'POST', body: { pre_requisite_fields: { site_name: 'acme' }, auth_profile_id: 'prof_own' } });
      expect(integrate[0]!.body.connection_id).toBeUndefined();
      expect(integrate[0]!.headers.authorization).toBe('Bearer session-1');
      expect(integrate[0]!.headers['x-api-key']).toBeUndefined();
      expect(seen.find((s) => s.path === '/api/v2/public/session-token')!.body).toEqual({ linked_account_id: 'rocketlane-acme' });
      seen = [];
      await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'acme' }, authProfileId: 'prof_shared', connectionId: 'conn_fake_1' });
      expect(seen.find((s) => s.path === '/api/v1/jira/integrate')!.body).toEqual({ pre_requisite_fields: { site_name: 'acme' }, auth_profile_id: 'prof_shared', connection_id: 'conn_fake_1' });
      expect(seen.some((s) => s.path === '/api/v2/public/session-token')).toBe(false);   // cached
    });

    it('key-based apps are saved with POST /api/v2/app/{slug}/save (no auth_type for keybased)', async () => {
      await goLive(); seen = [];
      const r = await j('POST', '/app/refold/applications/hibob/connect', { fields: { service_user_id: 'svc', token: 'fake-token-value' } });
      expect(r.body).toEqual({ connected: true });
      const save = seen.find((s) => s.path === '/api/v2/app/hibob/save')!;
      expect(save.body).toEqual({ service_user_id: 'svc', token: 'fake-token-value' });
      expect(save.headers.authorization).toMatch(/^Bearer session-/);
    });

    it('passes {connected} through when Refold returns no URL', async () => {
      await goLive();
      override = (s, res) => { if (s.path === '/api/v1/jira/integrate') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"connected":true}'); return true; } return false; };
      expect((await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'acme' } })).body).toEqual({ connected: true });
    });

    it('validates against the form: required, unknown field and foreign profile are 400s that never echo values', async () => {
      await goLive(); seen = [];
      const missing = await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: '   ' } });
      expect(missing.status).toBe(400);
      expect(missing.body.errors[0]).toMatchObject({ errorCode: 'BAD_REQUEST', errorMessage: 'Site Name is required', field: 'fields.site_name' });
      const unknown = await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'a', evil: 'secret-value' } });
      expect(unknown.status).toBe(400);
      expect(JSON.stringify(unknown.body)).not.toContain('secret-value');
      expect((await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'a' }, authProfileId: 'prof_other' })).status).toBe(400);
      expect(seen.some((s) => s.path === '/api/v1/jira/integrate')).toBe(false);
    });

    it('a rejected cached session token is refreshed once with force_refresh=true on integrate', async () => {
      await goLive();
      await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'acme' } });
      seen = [];
      let first = true;
      override = (s, res) => {
        if (s.path === '/api/v1/jira/integrate' && first) { first = false; res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":"expired"}'); return true; }
        return false;
      };
      const r = await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'acme' } });
      expect(r.status).toBe(200);
      const trail = seen.filter((s) => /integrate|session-token/.test(s.path)).map((s) => `${s.path}${s.query.force_refresh ? '?force' : ''}`);
      expect(trail).toEqual(['/api/v1/jira/integrate', '/api/v2/public/session-token?force', '/api/v1/jira/integrate']);
      expect(seen.filter((s) => s.path === '/api/v1/jira/integrate')[1]!.headers.authorization).toBe('Bearer session-2');
    });

    it('surfaces the message of a Refold 500 (e.g. no OAuth client credentials)', async () => {
      await goLive();
      override = (s, res) => { if (s.path === '/api/v1/jira/integrate') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"SERVER_ERROR","message":"No OAuth client credentials for this org"}'); return true; } return false; };
      const r = await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'acme' } });
      expect(r.status).toBe(502);
      expect(r.body.errors[0].errorMessage).toContain('No OAuth client credentials for this org');
    });
  });

  it('disconnect: DELETE integration/{slug} with linked_account_id (+ connection_id) in the query', async () => {
    await goLive(); seen = [];
    expect((await j('DELETE', '/app/refold/applications/jira/connections/conn_9')).status).toBe(200);
    expect(seen[0]).toMatchObject({ method: 'DELETE', path: '/api/v2/public/linked-account/integration/jira', query: { linked_account_id: 'rocketlane-acme', connection_id: 'conn_9' } });
    expect(seen[0]!.headers['x-api-key']).toBe(KEY);
    seen = [];
    await j('DELETE', '/app/refold/applications/slack/connections');
    expect(seen[0]!.query).toEqual({ linked_account_id: 'rocketlane-acme' });
  });

  it('env vars override stored values and are never written back', async () => {
    process.env.REFOLD_BASE_URL = base; process.env.REFOLD_API_KEY = KEY; process.env.REFOLD_LINKED_ACCOUNT_ID = 'from-env';
    const r = await j('PUT', '/app/refold/settings', { mode: 'live', environment: 'test', linkedAccountName: 'Env' });
    expect(r.status).toBe(200);
    expect(r.body.settings).toMatchObject({ linkedAccountId: 'from-env', baseUrl: base, apiKeySet: true });
    expect(r.body.settings.envOverrides.sort()).toEqual(['apiKey', 'baseUrl', 'linkedAccountId']);
    expect(seen[0]!.body.account_id).toBe('from-env');
    delete process.env.REFOLD_API_KEY; delete process.env.REFOLD_BASE_URL; delete process.env.REFOLD_LINKED_ACCOUNT_ID;
    expect((await j('GET', '/app/refold/settings')).body).toMatchObject({ apiKeySet: false, baseUrl: 'https://rocketlane.refold.ai' });
  });

  describe('error mapping', () => {
    const fail = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      override = (_s, res) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); return true; };
    };

    it('401 -> REFOLD_UNAUTHORIZED, shown inline by /test and as an error by the list', async () => {
      await goLive(); fail(401, { error: 'Invalid API Key' });
      const t = await j('POST', '/app/refold/test');
      expect(t.body).toMatchObject({ ok: false, error: { errorCode: 'REFOLD_UNAUTHORIZED' } });
      const l = await j('GET', '/app/refold/applications');
      expect(l.status).toBe(401);
      expect(l.body.errors[0]).toMatchObject({ errorCode: 'REFOLD_UNAUTHORIZED' });
      expect(l.body.errors[0].errorMessage).toContain('Invalid API Key');
    });

    it('400 "Invalid API Key" is also unauthorized', async () => {
      await goLive(); fail(400, { error: 'Invalid API Key' });
      expect((await j('GET', '/app/refold/applications')).body.errors[0].errorCode).toBe('REFOLD_UNAUTHORIZED');
    });

    it('Refold\'s real 400 shape (error: SERVER_ERROR, message: Invalid API Key) reports the message as unauthorized', async () => {
      await goLive(); fail(400, { status_code: 400, http_error_type: 'BAD_REQUEST', error: 'SERVER_ERROR', message: 'Invalid API Key' });
      const t = await j('POST', '/app/refold/test');
      expect(t.body).toMatchObject({ ok: false, error: { errorCode: 'REFOLD_UNAUTHORIZED' } });
      expect(t.body.error.errorMessage).toContain('Invalid API Key');
      expect(t.body.error.errorMessage).not.toContain('SERVER_ERROR');
    });

    it('404 -> REFOLD_NOT_FOUND', async () => {
      await goLive(); fail(404, { error: 'Linked account not found' });
      const l = await j('GET', '/app/refold/applications');
      expect(l.status).toBe(404);
      expect(l.body.errors[0].errorCode).toBe('REFOLD_NOT_FOUND');
    });

    it('429 with Retry-After -> REFOLD_RATE_LIMITED carrying the seconds', async () => {
      await goLive(); fail(429, { error: 'slow down' }, { 'retry-after': '42' });
      const l = await j('GET', '/app/refold/applications/jira/connect-form');
      expect(l.status).toBe(429);
      expect(l.body.errors[0]).toMatchObject({ errorCode: 'REFOLD_RATE_LIMITED', retryAfter: 42 });
      expect(l.body.errors[0].errorMessage).toContain('Try again in 42 s');
    });

    it('5xx -> REFOLD_UNAVAILABLE', async () => {
      await goLive(); fail(502, 'bad gateway');
      const l = await j('GET', '/app/refold/applications');
      expect(l.status).toBe(503);
      expect(l.body.errors[0].errorCode).toBe('REFOLD_UNAVAILABLE');
    });

    it('timeout -> REFOLD_UNAVAILABLE', async () => {
      await goLive();
      process.env.REFOLD_TIMEOUT_MS = '250';
      override = () => true;   // never answers
      const t0 = Date.now();
      const l = await j('GET', '/app/refold/applications');
      expect(Date.now() - t0).toBeLessThan(3000);
      expect(l.status).toBe(504);
      expect(l.body.errors[0]).toMatchObject({ errorCode: 'REFOLD_UNAVAILABLE' });
      expect(l.body.errors[0].errorMessage).toMatch(/did not answer/);
    });

    it('connection refused -> REFOLD_UNAVAILABLE', async () => {
      const dead = http.createServer(); await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r));
      const port = (dead.address() as AddressInfo).port; await new Promise((r) => dead.close(r));
      await goLive();
      await j('PUT', '/app/refold/settings', { mode: 'mock' });   // leave live temporarily to change the URL without an upsert round trip
      const r = await j('PUT', '/app/refold/settings', { mode: 'live', baseUrl: `http://127.0.0.1:${port}` });
      expect(r.status).toBe(503);
      expect(r.body.errors[0]).toMatchObject({ errorCode: 'REFOLD_UNAVAILABLE' });
      expect(r.body.errors[0].errorMessage).toContain('Could not reach Refold');
    });

    it('live mode without a key -> REFOLD_NOT_CONFIGURED is prevented at save time', async () => {
      const r = await j('PUT', '/app/refold/settings', { mode: 'live', environment: 'test' });
      expect(r.status).toBe(400);
    });
  });
});
