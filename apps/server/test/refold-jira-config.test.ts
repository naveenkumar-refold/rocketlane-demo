import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { clearSessionTokenCache } from '../src/refold/client.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { MOCK_JIRA_ACTIONS } from '../src/refold/mock.js';
import { settleConfigPushes } from '../src/refold/jira-config.js';
import { projectId, prov } from './jira-sync-helpers.js';
import { ACCOUNT, CONNECTION, FIELD_IDS, KEY, PROJECT_ID, RULES_FIELD_IDS, startFakeRefold, WORKFLOW_IDS_FAKE, type FakeRefold } from './refold-fake-server.js';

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
    const refoldProjectId = o.project.id;
    const cfg = await new MockRefold(app).getProjectConfig(o.configs[0].configId, refoldProjectId, o.configs[0].configId);
    const val = (name: string) => cfg.fields.find((f) => f.name === name)!.value;
    expect(val('Setup Mode')).toBe('one_space');
    expect(val('Jira Space')).toBe('SCRUM');
    expect(JSON.parse(val('Structure Mapping') as string)).toMatchObject({ project: 'Epic', task: 'Story' });
    expect(JSON.parse(val('Field Mappings') as string).rows[0]).toMatchObject({ level: expect.any(String), lhs: { id: expect.any(String) }, rhs: { id: expect.any(String) } });
    expect(cfg.workflows.map((w) => [w.name, w.enabled])).toEqual([['Rocketlane to Jira', true], ['Jira to Rocketlane', false], ['Jira Spaces Data Source', false], ['Jira Work Types API', false], ['Jira Structure Validate API', false], ['Jira Field Mapping Options API', false], ['Jira Field Mapping Validate API', false], ['Search Jira Work Items', false], ['Jira Sync Rules Options API', false], ['Rocketlane Jira Work Item ID API', false], ['Jira Status Values API', false]]);
    const projCfg = await new MockRefold(app).getProjectConfig(o.configs[0].configId, refoldProjectId, `rl-project-${pid}`);
    expect(projCfg.fields.find((f) => f.name === 'Rocketlane Project ID')!.value).toBe(String(pid));
    expect(cfg.fields.find((f) => f.name === 'Sync comments')!.value).toBeUndefined();   // not managed: untouched
  });

  it('live: unbound concepts are reported as missing by expected name; the PUT sends the full set', async () => {
    await goLive();
    fake.opts.omitFields = ['Structure Mapping', 'Field Mappings', 'Value Mappings'];
    fake.opts.omitWorkflows = ['Jira to Rocketlane'];
    clearJiraCaches();
    await saveMapping('KAN');
    fake.seen.length = 0;
    const r = (await j('POST', '/app/refold/jira/push')).body;
    const c = r.configs[0];
    expect(c).toMatchObject({ pushStatus: 'local-only', configId: ACCOUNT });
    expect(c.missingFields).toEqual(['Structure Mapping', 'Field Mappings', 'Value Mappings', 'workflow:Jira to Rocketlane']);
    const get = fake.seen.find((s) => s.method === 'POST' && s.path === '/api/v2/public/config')!;
    expect(get.body).toEqual({ project_id: PROJECT_ID, config_id: ACCOUNT });
    expect(get.headers).toMatchObject({ 'x-api-key': KEY, linked_account_id: ACCOUNT });
    const put = fake.seen.find((s) => s.method === 'PUT' && s.path === '/api/v2/public/config')!;
    expect(put.body).toEqual({
      project_id: PROJECT_ID, config_id: ACCOUNT,
      fields: { [FIELD_IDS.setup_mode]: 'one_space', [FIELD_IDS.jira_space]: 'KAN' },
      workflows: [{ id: WORKFLOW_IDS_FAKE.rocketlane_to_jira, enabled: true, fields: { [RULES_FIELD_IDS.rocketlane_to_jira]: expect.any(String) } }],
    });
    expect(fake.seen.some((s) => s.method === 'GET' && s.path === `/api/v2/workflow-service/public/projects/${PROJECT_ID}/config`)).toBe(true);
    expect(JSON.stringify(fake.seen.map((s) => s.body))).not.toContain(KEY);
  });

  it('live: a project with none of the expected fields or workflows gets no write at all (no config created, no PUT)', async () => {
    await goLive();
    fake.opts.omitFields = ['Setup Mode', 'Jira Space', 'Structure Mapping', 'Field Mappings', 'Value Mappings', 'Rocketlane Project ID'];
    fake.opts.omitWorkflows = ['Rocketlane to Jira', 'Jira to Rocketlane'];
    clearJiraCaches();
    await saveMapping('KAN');
    fake.seen.length = 0;
    const c = (await j('POST', '/app/refold/jira/push')).body.configs[0];
    expect(c.pushStatus).toBe('local-only');
    expect(c.missingFields).toEqual(expect.arrayContaining(['Setup Mode', 'Field Mappings', 'workflow:Rocketlane to Jira', 'workflow:Jira to Rocketlane']));
    expect(fake.seen.filter((s) => s.method !== 'GET')).toEqual([]);
  });

  it('live: the PUT merges with what the project config already holds (other fields and workflows are re-sent)', async () => {
    await goLive();
    fake.configs.set(ACCOUNT, { fields: { [FIELD_IDS.sync_comments]: true }, workflows: { [WORKFLOW_IDS_FAKE.jira_to_rocketlane]: { enabled: true, fields: {} } }, connections: { jira: CONNECTION } });
    await saveMapping('KAN');
    fake.seen.length = 0;
    await j('POST', '/app/refold/jira/push');
    const put = fake.seen.find((s) => s.method === 'PUT')!;
    expect(put.body.fields).toMatchObject({ [FIELD_IDS.sync_comments]: true, [FIELD_IDS.jira_space]: 'KAN' });
    expect(put.body.connections).toEqual({ jira: CONNECTION });
    expect(put.body.workflows.map((w: any) => w.id)).toEqual([WORKFLOW_IDS_FAKE.rocketlane_to_jira, WORKFLOW_IDS_FAKE.jira_to_rocketlane]);
  });

  it('live: text-typed bound fields receive JSON strings and read back as objects', async () => {
    await goLive();
    await saveMapping('KAN');
    const stored = fake.configs.get(ACCOUNT)!;
    expect(typeof stored.fields[FIELD_IDS.structure_mapping]).toBe('string');
    expect(JSON.parse(stored.fields[FIELD_IDS.field_mappings] as string).rows.length).toBeGreaterThan(0);
    expect(stored.fields[FIELD_IDS.setup_mode]).toBe('one_space');   // select: a plain string
    expect(typeof stored.workflows[WORKFLOW_IDS_FAKE.rocketlane_to_jira]!.fields[RULES_FIELD_IDS.rocketlane_to_jira]).toBe('string');
    const o = (await j('GET', '/app/refold/jira/overview')).body;
    expect(o.configs[0]).toMatchObject({ pushStatus: 'synced', missingFields: [] });
    const view = (await j('GET', '/app/refold/project')).body;
    expect(view.fields.find((f: any) => f.name === 'Structure Mapping').value).toMatchObject({ project: 'none', phase: 'phase' });   // decoded for the UI
  });

  it('live: when the project declares everything the config is synced', async () => {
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
    expect(o.concepts[0]).toEqual({ key: 'connection', prototype: expect.any(String), refold: expect.any(String), location: expect.any(String), bindingKeys: [] });
    expect(o.concepts.find((c: any) => c.key === 'sync_rules').bindingKeys).toEqual(['rocketlane_to_jira', 'jira_to_rocketlane']);
    expect(o.concepts.find((c: any) => c.key === 'field_mappings').location).toBe('project "Rocketlane - Jira Integration" · config field "Field Mappings"');
    expect(o.project).toMatchObject({ name: 'Rocketlane - Jira Integration' });
    expect(o.bindings).toHaveLength(8);
    expect(o.bindings.every((b: any) => b.boundId)).toBe(true);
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
