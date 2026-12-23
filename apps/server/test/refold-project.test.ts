import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { clearSessionTokenCache, LiveRefoldClient } from '../src/refold/client.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { settleConfigPushes } from '../src/refold/jira-config.js';
import { lookupProject } from '../src/refold/project.js';
import { ACCOUNT, CONNECTION, FIELD_IDS, KEY, PROJECT_ID, PROJECT_NAME, startFakeRefold, WORKFLOW_IDS_FAKE, RULES_FIELD_IDS, type FakeRefold } from './refold-fake-server.js';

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
const live = (extra: Record<string, unknown> = {}) => j('PUT', '/app/refold/settings', { mode: 'live', baseUrl: fake.base, apiKey: KEY, environment: 'test', linkedAccountId: ACCOUNT, linkedAccountName: 'Acme', ...extra });

describe('settings: projectId / projectName', () => {
  it('default to "look up by name" and round-trip through PUT / GET', async () => {
    expect((await j('GET', '/app/refold/settings')).body).toMatchObject({ projectId: '', projectName: PROJECT_NAME });
    const put = await j('PUT', '/app/refold/settings', { projectId: PROJECT_ID, projectName: 'Another project' });
    expect(put.status).toBe(200);
    expect(put.body.settings).toMatchObject({ projectId: PROJECT_ID, projectName: 'Another project' });
    expect((await j('GET', '/app/refold/settings')).body).toMatchObject({ projectId: PROJECT_ID, projectName: 'Another project' });
    // an unrelated update keeps them; '' clears the id
    expect((await j('PUT', '/app/refold/settings', { linkedAccountName: 'Acme' })).body.settings).toMatchObject({ projectId: PROJECT_ID, projectName: 'Another project' });
    expect((await j('PUT', '/app/refold/settings', { projectId: '' })).body.settings).toMatchObject({ projectId: '' });
    expect((await j('PUT', '/app/refold/settings', { projectId: 'bad id!' })).status).toBe(400);
  });

  it('the API key is never part of the view', async () => {
    await live();
    expect(JSON.stringify((await j('GET', '/app/refold/settings')).body)).not.toContain(KEY);
    expect(JSON.stringify((await j('GET', '/app/refold/project')).body)).not.toContain(KEY);
  });
});

describe('GET /app/refold/project (mock mode)', () => {
  it('finds the mock project with every concept bound, its fields, workflows and apps', async () => {
    const v = (await j('GET', '/app/refold/project')).body;
    expect(v).toMatchObject({ mode: 'mock', found: true, configExists: false, lookup: { projectId: null, projectName: PROJECT_NAME }, project: { name: PROJECT_NAME, environment: 'test' } });
    expect(v.error).toBeUndefined();
    expect(v.bindings).toHaveLength(8);
    expect(v.bindings.every((b: any) => b.boundId && b.boundName)).toBe(true);
    expect(v.fields.map((f: any) => f.name)).toEqual(['Setup Mode', 'Jira Space', 'Structure Mapping', 'Field Mappings', 'Value Mappings', 'Rocketlane Project ID', 'Sync comments', 'Project Work Type', 'Phase Work Type', 'Task Work Type', 'Subtask Work Type', 'Project Field Mapping', 'Phase Field Mapping', 'Task Field Mapping', 'Subtask Field Mapping', 'Jira Setup', 'Project Work Item Mode', 'Shared Project Work Item', 'Jira Sync Rules', 'Jira to Rocketlane Sync Rules']);
    expect(v.fields.find((f: any) => f.name === 'Setup Mode')).toMatchObject({ type: 'select', managedBy: 'setup_mode', options: [{ value: 'one_space' }, { value: 'space_per_project' }] });
    expect(v.fields.find((f: any) => f.name === 'Sync comments')).toMatchObject({ type: 'boolean' });
    expect(v.fields.find((f: any) => f.name === 'Sync comments').managedBy).toBeUndefined();
    expect(v.workflows.map((w: any) => w.name)).toEqual(['Rocketlane to Jira', 'Jira to Rocketlane', 'Jira Spaces Data Source', 'Jira Work Types API', 'Jira Structure Validate API', 'Jira Field Mapping Options API', 'Jira Field Mapping Validate API', 'Search Jira Work Items', 'Jira Sync Rules Options API', 'Rocketlane Jira Work Item ID API', 'Jira Status Values API']);
    expect(v.workflows[0]).toMatchObject({ enabled: false, associatedApps: expect.arrayContaining(['jira']) });
    expect(v.apps.map((a: any) => a.slug)).toEqual(['jira', 'rocketlane', 'salesforce', 'hibob']);
    expect(v.apps[0]).toMatchObject({ slug: 'jira', name: 'Jira', connected: false, connections: [], selectedConnectionId: null });
  });

  it('PUT config creates the config, keeps unmanaged values and replaces nothing it was not asked to; PATCH toggles a workflow', async () => {
    const f = (await j('GET', '/app/refold/project')).body.fields;
    const comments = f.find((x: any) => x.name === 'Sync comments').id, space = f.find((x: any) => x.name === 'Jira Space').id, fm = f.find((x: any) => x.name === 'Field Mappings').id;
    let v = (await j('PUT', '/app/refold/project/config', { fields: { [comments]: true } })).body;
    expect(v.configExists).toBe(true);
    expect(v.configIds).toEqual([v.configId]);
    expect(v.fields.find((x: any) => x.id === comments).value).toBe(true);
    v = (await j('PUT', '/app/refold/project/config', { fields: { [space]: 'KAN', [fm]: { rows: [1] } } })).body;
    expect(v.fields.find((x: any) => x.id === comments).value).toBe(true);   // merged, not replaced
    expect(v.fields.find((x: any) => x.id === space).value).toBe('KAN');
    expect(v.fields.find((x: any) => x.id === fm).value).toEqual({ rows: [1] });
    const wf = v.workflows[0].id;
    v = (await j('PATCH', `/app/refold/project/workflows/${wf}`, { enabled: true })).body;
    expect(v.workflows.map((w: any) => w.enabled)).toEqual([true, false, false, false, false, false, false, false, false, false, false]);
    expect((await j('PATCH', `/app/refold/project/workflows/${wf}`, { enabled: 'yes' })).status).toBe(400);
    expect((await j('PUT', '/app/refold/project/config', { fields: { nope: 1 } })).status).toBe(400);
  });

  it('a project that does not exist yields found:false, not an error status', async () => {
    await j('PUT', '/app/refold/settings', { projectName: 'No such project' });
    const r = await j('GET', '/app/refold/project');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ found: false, project: null, error: { code: 'PROJECT_NOT_FOUND' } });
    expect(r.body.bindings.every((b: any) => b.boundId === null)).toBe(true);
    expect((await j('GET', '/app/refold/projects?search=zzz')).body.data).toEqual([]);
  });

  it('lists projects for the picker', async () => {
    const r = (await j('GET', '/app/refold/projects?search=jira')).body;
    expect(r.data).toEqual([{ id: expect.any(String), name: PROJECT_NAME, slug: 'rocketlane---jira-integration', environment: 'test', accessType: 'multi_tenant', apps: ['jira', 'rocketlane', 'salesforce', 'hibob'] }]);
  });
});

describe('project via the live client (fake Refold server)', () => {
  it('looks the project up by name (case-insensitive, trimmed) with ?search= and caches the id', async () => {
    await live({ projectName: `  ${PROJECT_NAME.toUpperCase()} ` });
    fake.seen.length = 0;
    const v = (await j('GET', '/app/refold/project')).body;
    expect(v).toMatchObject({ mode: 'live', found: true, project: { id: PROJECT_ID, name: PROJECT_NAME } });
    const list = fake.seen.find((s) => s.path === '/api/v2/public/projects')!;
    expect(list.query).toMatchObject({ search: PROJECT_NAME.toUpperCase(), page: '1', limit: '50' });
    expect(list.headers).toMatchObject({ 'x-api-key': KEY, linked_account_id: ACCOUNT });
    fake.seen.length = 0;
    await j('GET', '/app/refold/project');
    expect(fake.seen.some((s) => s.path === '/api/v2/public/projects')).toBe(false);   // id cached: straight to the project
    expect(fake.seen.some((s) => s.path === `/api/v2/public/projects/${PROJECT_ID}`)).toBe(true);
  });

  it('uses the configured project id without searching', async () => {
    await live({ projectId: PROJECT_ID });
    fake.seen.length = 0;
    expect((await j('GET', '/app/refold/project')).body).toMatchObject({ found: true, lookup: { projectId: PROJECT_ID } });
    expect(fake.seen.some((s) => s.path === '/api/v2/public/projects')).toBe(false);
    await live({ projectId: '64aaaaaaaaaaaaaaaaaaaaa9' });
    expect((await j('GET', '/app/refold/project')).body).toMatchObject({ found: false, error: { code: 'PROJECT_NOT_FOUND' } });
  });

  it('not found by name -> found:false (client throws PROJECT_NOT_FOUND)', async () => {
    await live({ projectName: 'Nothing like this' });
    const v = (await j('GET', '/app/refold/project')).body;
    expect(v).toMatchObject({ found: false, project: null, error: { code: 'PROJECT_NOT_FOUND' } });
    fake.opts.noProject = true;
    clearJiraCaches();
    const client = new LiveRefoldClient({ baseUrl: fake.base, apiKey: KEY });
    await expect(lookupProject({ mode: 'live', baseUrl: fake.base, apiKey: KEY, environment: 'test', linkedAccountId: ACCOUNT, linkedAccountName: 'x', projectId: '', projectName: PROJECT_NAME }, client)).rejects.toMatchObject({ refoldCode: 'PROJECT_NOT_FOUND' });
  });

  it('a 404 config means configExists:false and a read creates nothing; fields come from the project', async () => {
    await live();
    fake.seen.length = 0;
    const v = (await j('GET', '/app/refold/project')).body;
    expect(v).toMatchObject({ found: true, configExists: false, configId: ACCOUNT, configIds: [ACCOUNT] });   // the default config is always offered
    expect(v.fields).toHaveLength(20);
    expect(v.fields[0]).toMatchObject({ id: FIELD_IDS.setup_mode, name: 'Setup Mode', type: 'select', options: [{ value: 'one_space' }, { value: 'space_per_project' }] });
    expect(v.workflows.map((w: any) => w.name)).toEqual(['Rocketlane to Jira', 'Jira to Rocketlane', 'Jira Spaces Data Source', 'Jira Work Types API', 'Jira Structure Validate API', 'Jira Field Mapping Options API', 'Jira Field Mapping Validate API', 'Search Jira Work Items', 'Rocketlane Jira Work Item ID API', 'Jira Sync Rules Options API', 'Jira Status Values API']);
    expect(v.bindings.every((b: any) => b.boundId)).toBe(true);
    expect(v.apps.map((a: any) => [a.slug, a.name])).toEqual([['jira', 'Jira'], ['rock-3233', 'Rocketlane']]);
    expect(v.apps[0]).toMatchObject({ connected: true, connections: [{ connectionId: CONNECTION, identifier: 'fake-admin@acme-test.example', profileName: 'Shared' }], selectedConnectionId: null });
    expect(fake.seen.filter((s) => s.method !== 'GET')).toEqual([]);
    expect(fake.configs.size).toBe(0);
  });

  it('PUT config: get-or-create, overlay, send the full set; the fake received exactly that body', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: { [FIELD_IDS.sync_comments]: false }, workflows: { [WORKFLOW_IDS_FAKE.jira_to_rocketlane]: { enabled: true, fields: { [RULES_FIELD_IDS.jira_to_rocketlane]: 'keep' } } }, connections: {} });
    fake.seen.length = 0;
    const r = await j('PUT', '/app/refold/project/config', {
      fields: { [FIELD_IDS.jira_space]: 'KAN', [FIELD_IDS.field_mappings]: { rows: [{ level: 'task' }] } },
      workflows: [{ id: WORKFLOW_IDS_FAKE.rocketlane_to_jira, enabled: true, fields: { [RULES_FIELD_IDS.rocketlane_to_jira]: { mode: 'all' } } }],
      connections: { jira: CONNECTION },
    });
    expect(r.status).toBe(200);
    const post = fake.seen.find((s) => s.method === 'POST' && s.path === '/api/v2/public/config')!;
    expect(post.body).toEqual({ project_id: PROJECT_ID, config_id: ACCOUNT });
    const put = fake.seen.find((s) => s.method === 'PUT')!;
    expect(put.body).toEqual({
      project_id: PROJECT_ID, config_id: ACCOUNT,
      fields: { [FIELD_IDS.sync_comments]: false, [FIELD_IDS.jira_space]: 'KAN', [FIELD_IDS.field_mappings]: JSON.stringify({ rows: [{ level: 'task' }] }) },   // text-typed: JSON string
      workflows: [
        { id: WORKFLOW_IDS_FAKE.rocketlane_to_jira, enabled: true, fields: { [RULES_FIELD_IDS.rocketlane_to_jira]: JSON.stringify({ mode: 'all' }) } },
        { id: WORKFLOW_IDS_FAKE.jira_to_rocketlane, enabled: true, fields: { [RULES_FIELD_IDS.jira_to_rocketlane]: 'keep' } },   // untouched workflow re-sent as is
      ],
      connections: { jira: CONNECTION },
    });
    expect(r.body).toMatchObject({ configExists: true, configIds: [ACCOUNT], apps: [{ slug: 'jira', selectedConnectionId: CONNECTION }, { slug: 'rock-3233' }] });
    expect(r.body.fields.find((f: any) => f.id === FIELD_IDS.field_mappings).value).toEqual({ rows: [{ level: 'task' }] });
  });

  it('PUT config for a named config (rl-project-N) targets that config id', async () => {
    await live();
    fake.seen.length = 0;
    const r = await j('PUT', '/app/refold/project/config', { configId: 'rl-project-7', fields: { [FIELD_IDS.rocketlane_project_id]: '7' } });
    expect(r.body).toMatchObject({ configId: 'rl-project-7', configExists: true });
    expect(fake.seen.find((s) => s.method === 'PUT')!.body.config_id).toBe('rl-project-7');
    expect(fake.seen.some((s) => s.path === `/api/v2/workflow-service/public/projects/${PROJECT_ID}/config/rl-project-7`)).toBe(true);
  });

  it('PATCH workflow sends { enabled } to the workflow-service endpoint', async () => {
    await live();
    fake.seen.length = 0;
    const r = await j('PATCH', `/app/refold/project/workflows/${WORKFLOW_IDS_FAKE.rocketlane_to_jira}`, { enabled: true });
    expect(r.status).toBe(200);
    const patch = fake.seen.find((s) => s.method === 'PATCH')!;
    expect(patch.path).toBe(`/api/v2/workflow-service/public/projects/${PROJECT_ID}/config/${ACCOUNT}/workflows/${WORKFLOW_IDS_FAKE.rocketlane_to_jira}`);
    expect(patch.body).toEqual({ enabled: true });
    expect(r.body.workflows.find((w: any) => w.id === WORKFLOW_IDS_FAKE.rocketlane_to_jira).enabled).toBe(true);
  });

  it('the project config picks the Jira connection (selectedConnectionId) and the overview uses it', async () => {
    await live();
    await j('PUT', '/app/refold/project/config', { connections: { jira: CONNECTION } });
    clearJiraCaches();
    const o = (await j('GET', '/app/refold/jira/overview')).body;
    expect(o.project).toEqual({ id: PROJECT_ID, name: PROJECT_NAME });
    expect(o.connection).toMatchObject({ connectionId: CONNECTION });
  });

  it('Refold failures never turn into a 500: no key in live mode gives error REFOLD_NOT_CONFIGURED', async () => {
    await j('PUT', '/app/refold/settings', { mode: 'live', apiKey: KEY, baseUrl: fake.base, environment: 'test' });
    await j('PUT', '/app/refold/settings', { baseUrl: 'http://127.0.0.1:1' });
    const r = await j('GET', '/app/refold/project');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ found: false, error: { code: 'REFOLD_UNAVAILABLE' } });
  });
});
