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
    expect(list.filter((a) => a.connected).map((a) => a.slug).sort()).toEqual(['hubspot', 'slack']);
    expect(list.find((a) => a.slug === 'hubspot')).toMatchObject({ has_multi_auth_enabled: true });
    const t = (await j('POST', '/app/refold/test')).body;
    expect(t).toMatchObject({ ok: true, applicationCount: 8 });
  });

  it('connect -> hosted page -> authorize -> connected; code is single-use; disconnect', async () => {
    const c = await j('POST', '/app/refold/applications/jira/connect', { returnUrl: 'http://localhost:5173/settings/integrations' });
    expect(c.status).toBe(200);
    const hosted = pathOf(c.body.hostedUrl);
    expect(hosted).toMatch(/^\/__refold\/connect\/.{20,}/);

    const page = await j('GET', hosted);
    expect(page.status).toBe(200);
    expect(page.body).toContain('Connect Jira');
    const sid = /\/__refold\/authorize\/([^"]+)"/.exec(page.body)![1]!;

    const reuse = await j('GET', hosted);
    expect(reuse.status).toBe(410);

    const auth = await app.inject({ method: 'POST', url: `/__refold/authorize/${sid}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: '' });   // the hosted page posts an HTML form
    expect(auth.statusCode).toBe(302);
    expect(auth.headers.location).toBe('/settings/integrations?connected=jira');
    expect((await app.inject({ method: 'POST', url: `/__refold/authorize/${sid}` })).statusCode).toBe(410);

    const jira = (await apps()).find((a) => a.slug === 'jira');
    expect(jira.connected).toBe(true);
    expect(jira.connected_accounts[0]).toMatchObject({ auth_type: 'oauth2' });

    expect((await j('DELETE', '/app/refold/applications/jira/connections')).status).toBe(200);   // connectionId is optional
    expect((await apps()).find((a) => a.slug === 'jira').connected).toBe(false);
  });

  it('multi-auth apps take several connections, removed one by one by connection_id', async () => {
    const c = await j('POST', '/app/refold/applications/hubspot/connect', {});
    const hosted = pathOf(c.body.hostedUrl);
    const sid = /authorize\/([^"]+)"/.exec((await j('GET', hosted)).body)![1]!;
    await app.inject({ method: 'POST', url: `/__refold/authorize/${sid}` });
    const hub = (await apps()).find((a) => a.slug === 'hubspot');
    expect(hub.connected_accounts).toHaveLength(2);
    const ids = hub.connected_accounts.map((x: any) => x.connection_id);
    expect((await j('DELETE', '/app/refold/applications/hubspot/connections/')).status).toBe(400);
    expect((await j('DELETE', `/app/refold/applications/hubspot/connections/${ids[0]}`)).status).toBe(200);
    expect((await apps()).find((a) => a.slug === 'hubspot').connected_accounts).toHaveLength(1);
  });

  it('an expired code is rejected, unknown apps 404, and /__admin/reset clears mock state', async () => {
    expect((await j('GET', '/__refold/connect/not-a-code')).status).toBe(410);
    expect((await j('POST', '/app/refold/applications/nope/connect', {})).status).toBe(404);
    await j('POST', '/app/refold/applications/zendesk/connect', {}); // leave state behind
    const r = await app.inject({ method: 'POST', url: '/__admin/reset', headers: { 'x-admin-token': 'dev-admin-token' } });
    expect(r.statusCode).toBe(200);
    expect((await j('GET', '/app/refold/settings')).body).toMatchObject({ mode: 'mock', apiKeySet: false });
    expect((await apps()).filter((a) => a.connected).map((a) => a.slug).sort()).toEqual(['hubspot', 'slack']);
  });
});
