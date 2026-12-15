import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { clearSessionTokenCache } from '../src/refold/client.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { MOCK_JIRA_ACTIONS } from '../src/refold/mock.js';
import { settleConfigPushes } from '../src/refold/jira-config.js';
import { projectId, prov } from './jira-sync-helpers.js';
import { ACCOUNT, KEY, startFakeRefold, type FakeRefold } from './refold-fake-server.js';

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
const goLive = () => j('PUT', '/app/refold/settings', { mode: 'live', baseUrl: fake.base, apiKey: KEY, environment: 'test', linkedAccountId: ACCOUNT, linkedAccountName: 'Acme' });
const form = (path: string) => app.inject({ method: 'POST', url: path, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: '' });

/** Connect Jira through the Refold mock the way the UI does: connect -> consent page -> Authorize. */
async function connectJiraInMock(site = 'acme', connectionId?: string) {
  const c = await j('POST', '/app/refold/applications/jira/connect', { fields: { site_name: site }, authProfileId: 'prof_jira_shared', ...(connectionId ? { connectionId } : {}) });
  expect(c.status).toBe(200);
  const page = await j('GET', c.body.authUrl);
  const sid = /\/__refold\/oauth\/([^/"]+)\/authorize"/.exec(page.body)![1]!;
  expect((await form(`/__refold/oauth/${sid}/authorize`)).statusCode).toBe(200);
}

/** Saves a workspace mapping for a space of whichever Jira is active (the connection comes from Refold). */
async function saveMapping(space: string) {
  const p = prov(app);
  await p.setSetup('single');
  const m = await p.defaultMapping('workspace', space);
  if (space === 'KAN') {
    m.structure = { project: 'none', phase: 'phase', task: 'Task', subtask: 'skip' };
    delete m.fieldMaps.project; delete m.fieldMaps.phase; delete m.fieldMaps.subtask; delete m.valueMaps['subtask:status'];
  }
  m.rules.in = { enabled: false, mode: 'all', root: { logic: 'and', items: [] }, targetPhase: null };
  const r = await p.saveWorkspaceMapping(m);
  await settleConfigPushes();
  return r.mapping;
}

describe('Jira connection follows the Refold Jira connection (mock mode)', () => {
  it('connecting through the Refold mock connects the fake Jira with site <site_name>.atlassian.net; disconnecting clears it', async () => {
    expect(await prov(app).getConnection()).toBeNull();
    await connectJiraInMock('acme');
    const conn = (await prov(app).getConnection())!;
    expect(conn).toMatchObject({ site: 'acme.atlassian.net', status: 'connected', permissionsOk: true });
    expect(conn.accountEmail).toBe('mock-user@acme');
    expect((await prov(app).listSpaces()).length).toBeGreaterThan(0);   // the fake Jira's data is served for any site name

    const overview = (await j('GET', '/app/refold/jira/overview')).body;
    const connId = overview.connection.connectionId;
    expect(connId).toMatch(/^conn_jira_/);

    // Provider disconnect deletes the Refold connection...
    await prov(app).disconnect();
    expect(await prov(app).getConnection()).toBeNull();
    expect((await j('GET', '/app/refold/applications/jira')).body.connected).toBe(false);

    // ...and so does disconnecting in Settings → Integrations; reconnecting brings back the same row (mappings are kept).
    await connectJiraInMock('acme');
    const again = (await prov(app).getConnection())!;
    expect(again.id).toBe(conn.id);
    const id2 = (await j('GET', '/app/refold/jira/overview')).body.connection.connectionId;
    expect((await j('DELETE', `/app/refold/applications/jira/connections/${id2}`)).status).toBe(200);
    expect(await prov(app).getConnection()).toBeNull();
  });

  it('the fake connect flow still works without Refold (existing behaviour)', async () => {
    await prov(app).completeConnect('safwaan-rl-jira');
    expect(await prov(app).getConnection()).toMatchObject({ site: 'safwaan-rl-jira.atlassian.net', status: 'connected' });
    await prov(app).disconnect();
    expect(await prov(app).getConnection()).toMatchObject({ status: 'disconnected' });
  });
});

describe('config mirror', () => {
  it('mock: saves are mirrored and show synced; the mock template declares every field and both workflows', async () => {
    await connectJiraInMock('acme');
    await saveMapping('SCRUM');
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'skip' });
    const o = (await j('GET', '/app/refold/jira/overview')).body;
    expect(o.configs).toEqual([
      expect.objectContaining({ scope: 'workspace', pushStatus: 'synced', missingFields: [] }),
      expect.objectContaining({ configId: `rl-project-${pid}`, scope: 'project', projectId: pid, projectName: 'Acme Onboarding', pushStatus: 'synced', missingFields: [] }),
    ]);
    expect(o.configs[0].lastPushedAt).toEqual(expect.any(Number));
    const { MockRefold } = await import('../src/refold/mock.js');
    const cfg = await new MockRefold(app).getConfig(o.configs[0].configId, 'jira', o.configs[0].configId);
    expect(cfg.fields.find((f) => f.id === 'setup_mode')!.value).toBe('single');
    expect(cfg.fields.find((f) => f.id === 'jira_space')!.value).toBe('SCRUM');
    expect(cfg.fields.find((f) => f.id === 'structure_mapping')!.value).toMatchObject({ project: 'Epic', task: 'Story' });
    expect((cfg.fields.find((f) => f.id === 'field_mappings')!.value as any).rows[0]).toMatchObject({ level: expect.any(String), lhs: { id: expect.any(String) }, rhs: { id: expect.any(String) } });
    expect(cfg.workflows.map((w) => [w.id, w.enabled])).toEqual([['rocketlane_to_jira', true], ['jira_to_rocketlane', false]]);
    const projCfg = await new MockRefold(app).getConfig(o.configs[0].configId, 'jira', `rl-project-${pid}`);
    expect(projCfg.fields.find((f) => f.id === 'rocketlane_project_id')!.value).toBe(String(pid));
  });

  it('live: undeclared fields are reported as missing (local-only) with the exact requests made', async () => {
    await goLive();
    fake.opts.declared = ['setup_mode', 'jira_space', 'workflow:rocketlane_to_jira', 'workflow:rocketlane_to_jira.rules'];
    clearJiraCaches();
    await saveMapping('KAN');
    fake.seen.length = 0;
    const r = (await j('POST', '/app/refold/jira/push')).body;
    const c = r.configs[0];
    expect(c).toMatchObject({ pushStatus: 'local-only', configId: ACCOUNT });
    expect(c.missingFields).toEqual(['structure_mapping', 'field_mappings', 'value_mappings', 'workflow:jira_to_rocketlane']);
    const get = fake.seen.find((s) => s.method === 'POST' && s.path === '/api/v2/public/config')!;
    expect(get.body).toEqual({ slug: 'jira', config_id: ACCOUNT });
    expect(get.headers).toMatchObject({ 'x-api-key': KEY, linked_account_id: ACCOUNT, disable_field_options: 'true' });
    const put = fake.seen.find((s) => s.method === 'PUT' && s.path === '/api/v2/public/config')!;
    expect(put.body).toMatchObject({ slug: 'jira', config_id: ACCOUNT, fields: { setup_mode: 'single', jira_space: 'KAN' } });
    expect(put.body.workflows.map((w: any) => w.id)).toEqual(['rocketlane_to_jira', 'jira_to_rocketlane']);
    expect(fake.seen.some((s) => s.method === 'GET' && s.path === `/api/v2/public/slug/jira/config/${ACCOUNT}`)).toBe(true);
    expect(JSON.stringify(fake.seen.map((s) => s.body))).not.toContain(KEY);
  });

  it('live: when the template declares everything the config is synced', async () => {
    await goLive();
    await saveMapping('KAN');
    const o = (await j('GET', '/app/refold/jira/overview')).body;
    expect(o.configs[0]).toMatchObject({ pushStatus: 'synced', missingFields: [] });
  });

  it('live: a failing PUT is recorded as an error and the save still succeeds', async () => {
    await goLive();
    fake.opts.putStatus = 500;
    const m = await saveMapping('KAN');
    expect(m.id).not.toBeNull();
    await settleConfigPushes();
    const o = (await j('GET', '/app/refold/jira/overview')).body;
    expect(o.configs[0]).toMatchObject({ pushStatus: 'error', missingFields: [] });
    expect(o.configs[0].error).toMatch(/Refold/);
    expect(o.configs[0].error).not.toContain(KEY);
    expect((await prov(app).getWorkspaceMapping())!.id).toBe(m.id);   // local database stays authoritative
  });
});

describe('GET /app/refold/jira/actions-check', () => {
  it('every parameter name we send is declared by the action schemas (mock mode: not checked)', async () => {
    expect((await j('GET', '/app/refold/jira/actions-check')).body).toMatchObject({ checked: false });
    await goLive();
    expect((await j('GET', '/app/refold/jira/actions-check')).body).toEqual({ checked: true, unknownParams: {} });
  });
});

describe('GET /app/refold/jira/overview', () => {
  it('mock mode: fake backend, the concept table and the action list', async () => {
    const o = (await j('GET', '/app/refold/jira/overview')).body;
    expect(o).toMatchObject({ mode: 'mock', backend: 'fake', connection: null, configs: [] });
    expect(o.actionsAvailable).toEqual(MOCK_JIRA_ACTIONS.map((a) => a.action_id));
    expect(o.actionsAvailable).toEqual(expect.arrayContaining(['list_projects', 'create_issue', 'transition_issue', 'httprequest']));
    expect(o.concepts).toHaveLength(13);
    expect(o.concepts[0]).toEqual({ key: 'connection', prototype: expect.any(String), refold: expect.any(String), location: expect.any(String) });
    expect(o.concepts.find((c: any) => c.key === 'field_mappings').location).toBe('config <linked account id> · field field_mappings');
    await connectJiraInMock('globex');
    expect((await j('GET', '/app/refold/jira/overview')).body.connection).toMatchObject({ site: 'globex.atlassian.net', status: 'connected', identifier: 'mock-user@globex', profileName: expect.any(String), connectedAt: expect.any(Number) });
    expect((await j('POST', '/app/refold/jira/push')).status).toBe(200);
  });

  it('live mode: Refold backend, connection and actions from Refold', async () => {
    await goLive();
    const o = (await j('GET', '/app/refold/jira/overview')).body;
    expect(o).toMatchObject({ mode: 'live', backend: 'refold', connection: { connectionId: 'conn_jira_test_1', site: 'acme-test.atlassian.net', identifier: 'fake-admin@acme-test.example', profileName: 'Shared', status: 'connected' } });
    expect(o.actionsAvailable).toEqual(['httprequest', 'list_projects', 'get_issue', 'create_issue', 'update_issue']);
    fake.opts.connected = false;
    clearJiraCaches();
    expect((await j('GET', '/app/refold/jira/overview')).body.connection).toBeNull();
    expect(await prov(app).getConnection()).toBeNull();
  });
});
