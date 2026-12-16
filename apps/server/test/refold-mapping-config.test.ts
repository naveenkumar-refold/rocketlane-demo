import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { clearSessionTokenCache } from '../src/refold/client.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { settleConfigPushes } from '../src/refold/jira-config.js';
import { MAPPING_CONFIG_KEY } from '../src/refold/mapping-config.js';
import { ACCOUNT, FIELD_IDS, KEY, PROJECT_ID, startFakeRefold, type FakeRefold } from './refold-fake-server.js';

let fake: FakeRefold;
let app: FastifyInstance;
beforeAll(async () => { fake = await startFakeRefold(); });
afterAll(async () => { await fake.close(); });
beforeEach(async () => { fake.reset(); clearJiraCaches(); clearSessionTokenCache(); app = await testApp(); });
afterEach(async () => { await settleConfigPushes(); await app.close(); });

const j = async (method: string, url: string, body?: unknown) => {
  const r = await app.inject({ method: method as any, url, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, payload: body !== undefined ? JSON.stringify(body) : undefined });
  let parsed: any = r.body; try { parsed = JSON.parse(r.body); } catch { /* html */ }
  return { status: r.statusCode, body: parsed };
};
const live = () => j('PUT', '/app/refold/settings', { mode: 'live', baseUrl: fake.base, apiKey: KEY, environment: 'test', linkedAccountId: ACCOUNT, linkedAccountName: 'Acme' });
const stored = async () => (await app.db.query.settings.findMany()).find((r) => r.key === MAPPING_CONFIG_KEY)?.value as any;
const posts = () => fake.seen.filter((s) => s.method === 'POST' && s.path === '/api/v2/public/config');

describe('GET /app/refold/jira/mapping-config (live client, fake Refold)', () => {
  it('no config yet: creates one for the project, stores its id and returns its fields', async () => {
    await live();
    fake.seen.length = 0;
    const r = await j('GET', '/app/refold/jira/mapping-config');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ resolvedBy: 'created', configId: ACCOUNT, configExists: true, found: true });
    expect(r.body.fields.map((f: any) => f.id)).toContain(FIELD_IDS.jira_space);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.body).toEqual({ project_id: PROJECT_ID, config_id: ACCOUNT });
    expect(await stored()).toMatchObject({ projectId: PROJECT_ID, configId: ACCOUNT, linkedAccountId: ACCOUNT });
    expect(JSON.stringify(r.body)).not.toContain(KEY);
  });

  it('an existing config is used without creating anything', async () => {
    await live();
    fake.configs.set('cfg-existing', { fields: { [FIELD_IDS.jira_space]: 'KAN' }, workflows: {}, connections: {} });
    fake.seen.length = 0;
    const r = await j('GET', '/app/refold/jira/mapping-config');
    expect(r.body).toMatchObject({ resolvedBy: 'existing', configId: 'cfg-existing' });
    expect(r.body.fields.find((f: any) => f.id === FIELD_IDS.jira_space).value).toBe('KAN');
    expect(posts()).toHaveLength(0);
    expect((await stored()).configId).toBe('cfg-existing');
  });

  it('the stored id wins on later reads, even when other configs exist', async () => {
    await live();
    fake.configs.set('cfg-mine', { fields: {}, workflows: {}, connections: {} });
    expect((await j('GET', '/app/refold/jira/mapping-config')).body.configId).toBe('cfg-mine');
    fake.configs.set(ACCOUNT, { fields: {}, workflows: {}, connections: {} });   // the default appears later
    fake.seen.length = 0;
    const r = await j('GET', '/app/refold/jira/mapping-config');
    expect(r.body).toMatchObject({ resolvedBy: 'stored', configId: 'cfg-mine' });
    expect(posts()).toHaveLength(0);
  });

  it('a stored id Refold no longer has is replaced', async () => {
    await live();
    fake.configs.set('cfg-old', { fields: {}, workflows: {}, connections: {} });
    await j('GET', '/app/refold/jira/mapping-config');
    fake.configs.delete('cfg-old');
    const r = await j('GET', '/app/refold/jira/mapping-config');
    expect(r.body).toMatchObject({ resolvedBy: 'created', configId: ACCOUNT });
    expect((await stored()).configId).toBe(ACCOUNT);
  });

  it('saving a field goes to the resolved config', async () => {
    await live();
    const { body } = await j('GET', '/app/refold/jira/mapping-config');
    const put = await j('PUT', '/app/refold/project/config', { configId: body.configId, fields: { [FIELD_IDS.jira_space]: 'SCRUM' } });
    expect(put.status).toBe(200);
    expect((await j('GET', '/app/refold/jira/mapping-config')).body.fields.find((f: any) => f.id === FIELD_IDS.jira_space).value).toBe('SCRUM');
  });
});

describe('GET /app/refold/jira/mapping-config (mock mode)', () => {
  it('creates the default config in the mock once, then reuses it', async () => {
    const a = (await j('GET', '/app/refold/jira/mapping-config')).body;
    expect(a).toMatchObject({ found: true, configExists: true });
    expect(['created', 'existing']).toContain(a.resolvedBy);
    const b = (await j('GET', '/app/refold/jira/mapping-config')).body;
    expect(b).toMatchObject({ resolvedBy: 'stored', configId: a.configId });
    expect(b.fields.length).toBeGreaterThan(0);
  });
});
