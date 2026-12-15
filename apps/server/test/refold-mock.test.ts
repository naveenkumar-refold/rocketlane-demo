import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });

const j = async (method: string, url: string, body?: unknown) => {
  const r = await app.inject({ method: method as any, url, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, payload: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.statusCode, body: r.body ? (r.headers['content-type']?.toString().includes('json') ? JSON.parse(r.body) : r.body) : undefined, headers: r.headers };
};
const apps = async () => (await j('GET', '/app/refold/applications')).body.data as any[];
const pathOf = (u: string) => new URL(u).pathname;

describe('Refold mock mode', () => {
  it('has mock defaults and never returns the API key', async () => {
    const s = (await j('GET', '/app/refold/settings')).body;
    expect(s).toMatchObject({ mode: 'mock', baseUrl: 'https://rocketlane.refold.ai', apiKeySet: false, apiKeyLast4: null });
    expect(s.linkedAccountId).toMatch(/^rocketlane-[a-z0-9-]+$/);
    const put = await j('PUT', '/app/refold/settings', { mode: 'mock', environment: 'test', apiKey: 'tk_secret_value_1234' });
    expect(put.status).toBe(200);
    const after = await j('GET', '/app/refold/settings');
    expect(after.body).toMatchObject({ apiKeySet: true, apiKeyLast4: '1234' });
    expect(JSON.stringify([put.body, after.body])).not.toContain('secret_value');
    expect(after.body.apiKey).toBeUndefined();
  });

  it('rejects invalid settings', async () => {
    expect((await j('PUT', '/app/refold/settings', { mode: 'live', apiKey: '' , baseUrl: 'ftp://x' })).status).toBe(400);
    expect((await j('PUT', '/app/refold/settings', { apiKey: 'pk_prod', environment: 'test' })).status).toBe(400);
  });

  it('lists the catalog and tests the connection', async () => {
    const list = await apps();
    expect(list).toHaveLength(8);
    expect(list.find((a) => a.slug === 'hubspot').connected_accounts.map((c: any) => c.status)).toEqual(['active', 'expired']);
    expect(list.filter((a) => a.connected).map((a) => a.slug).sort()).toEqual(['hubspot', 'slack']);
    expect(list.find((a) => a.slug === 'hubspot')).toMatchObject({ has_multi_auth_enabled: true });
    expect(list.find((a) => a.slug === 'hibob')).toMatchObject({ auth_type: 'keybased' });
    const t = (await j('POST', '/app/refold/test')).body;
    expect(t).toMatchObject({ ok: true, applicationCount: 8 });
  });

  const form = (path: string, body = '') => app.inject({ method: 'POST', url: path, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: body });
  const start = async (slug: string, body: Record<string, unknown>) => {
    const c = await j('POST', `/app/refold/applications/${slug}/connect`, body);
    expect(c.status).toBe(200);
    return pathOf(`http://x${c.body.authUrl}`);
  };
  const open = async (path: string) => {
    const page = await j('GET', path);
    expect(page.status).toBe(200);
    return /\/__refold\/oauth\/([^/"]+)\/authorize"/.exec(page.body)![1]!;
  };

  it('connect form: fields, placeholder and profiles come from the catalog', async () => {
    const jira = (await j('GET', '/app/refold/applications/jira/connect-form')).body;
    expect(jira).toMatchObject({ slug: 'jira', authType: 'oauth2', flow: 'oauth', fields: [{ name: 'site_name', label: 'Site Name', required: true, placeholder: 'Please enter the site name' }], profiles: [{ isDefault: true }] });
    expect((await j('GET', '/app/refold/applications/hibob/connect-form')).body).toMatchObject({ flow: 'credentials', authType: 'keybased', fields: [{ type: 'text' }, { name: 'token', type: 'password' }] });
    expect((await j('GET', '/app/refold/applications/slack/connect-form')).body.fields).toEqual([]);
    expect((await j('GET', '/app/refold/applications/nope/connect-form')).status).toBe(404);
  });

  it('OAuth connect -> consent page -> Authorize -> connected; the code is single-use; disconnect', async () => {
    expect((await j('POST', '/app/refold/applications/jira/connect', { fields: {} })).body.errors[0]).toMatchObject({ errorMessage: 'Site Name is required', field: 'fields.site_name' });
    const consent = await start('jira', { fields: { site_name: 'acme' }, authProfileId: 'prof_jira_shared' });
    expect(consent).toMatch(/^\/__refold\/oauth\/.{20,}/);
    const sid = await open(consent);
    expect((await j('GET', consent)).status).toBe(410);   // single-use
    const done = await form(`/__refold/oauth/${sid}/authorize`);
    expect(done.statusCode).toBe(200);
    expect(done.body).toContain('Connected — you can close this window.');
    expect((await form(`/__refold/oauth/${sid}/authorize`)).statusCode).toBe(410);

    const jira = (await j('GET', '/app/refold/applications/jira')).body;
    expect(jira.connected).toBe(true);
    expect(jira.connected_accounts[0]).toMatchObject({ auth_type: 'oauth2', identifier: 'mock-user@acme', status: 'active', auth_profile_name: 'Jira shared profile' });
    expect((await j('DELETE', `/app/refold/applications/jira/connections/${jira.connected_accounts[0].connection_id}`)).status).toBe(200);
    expect((await apps()).find((a) => a.slug === 'jira').connected).toBe(false);
  });

  it('Deny leaves the app unconnected', async () => {
    const sid = await open(await start('netsuite', {}));
    const r = await form(`/__refold/oauth/${sid}/deny`);
    expect(r.body).toContain('Authorization denied');
    expect((await apps()).find((a) => a.slug === 'netsuite').connected).toBe(false);
  });

  it('Reconnect refreshes the same connection, expired -> active', async () => {
    const hub = (await apps()).find((a) => a.slug === 'hubspot');
    const expired = hub.connected_accounts.find((c: any) => c.status === 'expired');
    expect(expired).toBeTruthy();
    const sid = await open(await start('hubspot', { fields: {}, connectionId: expired.connection_id }));
    await form(`/__refold/oauth/${sid}/authorize`);
    const after = (await apps()).find((a) => a.slug === 'hubspot');
    expect(after.connected_accounts).toHaveLength(hub.connected_accounts.length);
    const same = after.connected_accounts.find((c: any) => c.connection_id === expired.connection_id);
    expect(same.status).toBe('active');
    expect(Date.parse(same.connectedAt)).toBeGreaterThan(Date.parse(expired.connectedAt));
    expect((await j('POST', '/app/refold/applications/hubspot/connect', { fields: {}, connectionId: 'conn_missing' })).status).toBe(404);
  });

  it('key-based apps validate their fields and connect immediately', async () => {
    const bad = await j('POST', '/app/refold/applications/hibob/connect', { fields: { service_user_id: 'svc' } });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toMatchObject({ errorMessage: 'Token is required', field: 'fields.token' });
    const ok = await j('POST', '/app/refold/applications/hibob/connect', { fields: { service_user_id: 'svc', token: 'fake-token-value' } });
    expect(ok.body).toEqual({ connected: true });
    const bob = (await j('GET', '/app/refold/applications/hibob')).body;
    expect(bob.connected).toBe(true);
    expect(JSON.stringify(bob)).not.toContain('fake-token-value');
    expect((await j('POST', '/app/refold/applications/hibob/connect', { fields: { service_user_id: 'a', token: 'b', extra: 'c' } })).status).toBe(400);
  });

  it('multi-auth apps take several connections, removed one by one by connection_id', async () => {
    const sid = await open(await start('hubspot', { fields: {} }));
    await form(`/__refold/oauth/${sid}/authorize`);
    const hub = (await apps()).find((a) => a.slug === 'hubspot');
    expect(hub.connected_accounts).toHaveLength(3);
    const ids = hub.connected_accounts.map((x: any) => x.connection_id);
    expect((await j('DELETE', '/app/refold/applications/hubspot/connections/')).status).toBe(400);
    expect((await j('DELETE', `/app/refold/applications/hubspot/connections/${ids[0]}`)).status).toBe(200);
    expect((await apps()).find((a) => a.slug === 'hubspot').connected_accounts).toHaveLength(2);
  });

  it('an unknown code is rejected, unknown apps 404, and /__admin/reset clears mock state', async () => {
    expect((await j('GET', '/__refold/oauth/not-a-code')).status).toBe(410);
    expect((await j('POST', '/app/refold/applications/nope/connect', {})).status).toBe(404);
    const r = await app.inject({ method: 'POST', url: '/__admin/reset', headers: { 'x-admin-token': 'dev-admin-token' } });
    expect(r.statusCode).toBe(200);
    expect((await j('GET', '/app/refold/settings')).body).toMatchObject({ mode: 'mock', apiKeySet: false });
    expect((await apps()).filter((a) => a.connected).map((a) => a.slug).sort()).toEqual(['hubspot', 'slack']);
  });
});
