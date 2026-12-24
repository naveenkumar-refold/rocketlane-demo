import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { clearSessionTokenCache } from '../src/refold/client.js';
import { jiraApi, onAppInstall, onAppUninstall } from '../src/rl-app/index.js';
import { JIRA_WEBHOOK_EVENTS } from '../src/refold/jira-webhook.js';
import { NO_LINKED_ACCOUNT } from '../src/rl-app/env.js';
import type { ProjectFieldStore } from '../src/refold/project-work-item.js';
import type { RliArgs, RliCore } from '../src/rl-app/types.js';
import { ACCOUNT, CONNECTION, FAKE_JIRA_ADMIN, RUN_WORKFLOW_IDS, SYNC_RULE_FIELD_IDS, FAKE_SPACES, FIELD_MAPPING_FIELD_IDS, JIRA_SETUP_FIELD_ID, KEY, PROJECT_ITEM_FIELD_IDS, PROJECT_ID, SITE_URL, STRUCTURE_FIELD_IDS, startFakeRefold, type FakeRefold } from './refold-fake-server.js';

/**
 * The Rocketlane app's server side (src/rl-app): the jiraApi dispatcher with a fake runtime `r` (in-memory kv, installation params)
 * against the fake Refold server, the lifecycle handlers, the local dev route, and the esbuild bundle.
 */
let fake: FakeRefold;
beforeAll(async () => { fake = await startFakeRefold(); });
afterAll(async () => { await fake.close(); });
beforeEach(() => { fake.reset(); clearJiraCaches(); clearSessionTokenCache(); });

interface FakeRt { r: RliCore; kv: Map<string, unknown>; logs: string[] }
function fakeR(params: Record<string, unknown>, kvInit: Record<string, unknown> = {}): FakeRt {
  const kv = new Map(Object.entries(kvInit));
  const logs: string[] = [];
  const r: RliCore = {
    installationParams: params,
    logger: { log: (...a: unknown[]) => logs.push(a.map(String).join(' ')) },
    kv: {
      getAppValue: async (key) => (kv.has(key) ? { key, value: kv.get(key) } : null),
      setAppValue: async ({ key, value, setIf }) => { if (setIf === 'not_exist' && kv.has(key)) return; if (setIf === 'exist' && !kv.has(key)) return; kv.set(key, value); },
      deleteAppValue: async (key) => { kv.delete(key); },
    },
  };
  return { r, kv, logs };
}
/** Installation params as the platform passes them: the secure key as `{ key, value }`. */
const params = (o: Record<string, unknown> = {}) => ({ refoldApiKey: { key: 'refoldApiKey', value: KEY }, refoldBaseUrl: fake.base, refoldLinkedAccountId: ACCOUNT, ...o });
const ctx = (accountId?: string | number) => (accountId === undefined ? {} : { installation: { productAccountId: accountId } });
const call = (rt: FakeRt, method: string, p: string, body?: unknown, context: unknown = ctx('42')) =>
  jiraApi(rt.r, { payload: { method, path: p, ...(body !== undefined ? { body } : {}) }, context } as RliArgs) as Promise<{ status: number; body: any }>;
const errorOf = (res: { body: any }) => res.body.errors[0];

describe('jiraApi: the Mappings tab routes', () => {
  it('GET mapping-config creates the config, stores its id in kv (jira.*) and reuses it', async () => {
    const rt = fakeR(params());
    const a = await call(rt, 'GET', '/app/refold/jira/mapping-config');
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ mode: 'live', found: true, configId: ACCOUNT, resolvedBy: 'created', project: { id: PROJECT_ID } });
    expect(rt.kv.get('jira.refold-jira-mapping-config')).toMatchObject({ baseUrl: fake.base, linkedAccountId: ACCOUNT, projectId: PROJECT_ID, configId: ACCOUNT });
    expect((await call(rt, 'GET', '/app/refold/jira/mapping-config')).body.resolvedBy).toBe('stored');
  });

  it('structure, spaces, work types; POST structure validates then saves', async () => {
    const rt = fakeR(params());
    const st = await call(rt, 'GET', '/app/refold/jira/structure');
    expect(st.status).toBe(200);
    expect(st.body).toMatchObject({ configId: ACCOUNT, saved: { space: '', project: '', phase: '', task: '', subtask: '' }, missing: [] });
    expect(await call(rt, 'GET', '/app/refold/jira/spaces')).toEqual({ status: 200, body: { data: FAKE_SPACES } });
    const wt = await call(rt, 'GET', '/app/refold/jira/work-types?space_id=20001');
    expect(wt.status).toBe(200);
    expect(wt.body.spaceId).toBe('20001');
    expect(wt.body.workTypes.map((t: any) => t.id)).toEqual(['30006', '30008', '30009', '30007']);
    const missing = await call(rt, 'GET', '/app/refold/jira/work-types');
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ errors: [{ errorCode: 'BAD_REQUEST', errorMessage: 'Bad Request: space_id is required', field: 'space_id' }] });

    const saved = await call(rt, 'POST', '/app/refold/jira/structure', { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ valid: true, saved: { space: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' } });
    expect(fake.configs.get(ACCOUNT)!.fields[STRUCTURE_FIELD_IDS.task]).toBe('30009');

    fake.opts.validate = { valid: false, errors: ['Phase must be below Project'] };
    expect((await call(rt, 'POST', '/app/refold/jira/structure', { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' })).body)
      .toEqual({ valid: false, errors: ['Phase must be below Project'] });
    expect((await call(rt, 'POST', '/app/refold/jira/structure', { space_id: '20001' })).status).toBe(400);
  });

  it('field mapping: view, options, save', async () => {
    const rt = fakeR(params());
    const v = await call(rt, 'GET', '/app/refold/jira/field-mapping');
    expect(v.status).toBe(200);
    expect(v.body).toMatchObject({ configId: ACCOUNT, spaceId: '', tabs: [], mappingDirection: 'both' });
    const o = await call(rt, 'GET', '/app/refold/jira/field-mapping/options?level=task&space_id=20001&work_type_id=30009');
    expect(o.status).toBe(200);
    expect(o.body).toMatchObject({ level: 'task', mapped: true, work_type_id: '30009' });
    expect(errorOf(await call(rt, 'GET', '/app/refold/jira/field-mapping/options?level=nope&space_id=1&work_type_id=2'))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'level' });
    const s = await call(rt, 'POST', '/app/refold/jira/field-mapping', { level: 'task', space_id: '20001', work_type_id: '30009', mapping_direction: 'both', rows: [{ rl: 'taskName', jira: 'summary', direction: 'both' }] });
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ valid: true, saved: true, errors: [], view: { saved: { task: { version: 1, level: 'task', work_type_id: '30009' } } } });
  });
});

describe('jiraApi: the project work item (below the Project row)', () => {
  const sel = { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' };
  const fields = () => fake.configs.get(ACCOUNT)!.fields;

  it('defaults to create_per_project; saves the mode and, for one_for_all, the shared item id', async () => {
    const rt = fakeR(params());
    const st = await call(rt, 'GET', '/app/refold/jira/structure');
    expect(st.body.projectItem).toEqual({ available: true, mode: 'create_per_project', sharedId: '', search: true });

    expect(errorOf(await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'one_for_all' }))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'shared_project_work_item' });
    expect(errorOf(await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'nope' }))).toMatchObject({ field: 'project_item_mode' });

    const saved = await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'one_for_all', shared_project_work_item: '50001' });
    expect(saved.body).toMatchObject({ valid: true, projectItem: { mode: 'one_for_all', sharedId: '50001' } });
    expect(fields()[PROJECT_ITEM_FIELD_IDS.mode]).toBe('one_for_all');
    expect(fields()[PROJECT_ITEM_FIELD_IDS.shared]).toBe('50001');

    // Another mode keeps the stored item (it is ignored); a new Project Work Type clears it
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'owner_decides' });
    expect(fields()[PROJECT_ITEM_FIELD_IDS.shared]).toBe('50001');
    const retyped = await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project: '30008', phase: 'stays_phase', project_item_mode: 'link_existing' });
    expect(retyped.body).toMatchObject({ valid: true, projectItem: { mode: 'link_existing', sharedId: '' } });
  });

  it('a project that is not a work item leaves the mode alone', async () => {
    const rt = fakeR(params());
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'link_existing' });
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project: 'no_work_item', project_item_mode: 'one_for_all' });
    expect(fields()[PROJECT_ITEM_FIELD_IDS.mode]).toBe('link_existing');
  });

  it('GET work-items runs "Search Jira Work Items" with work_type_id and query', async () => {
    const rt = fakeR(params());
    const r = await call(rt, 'GET', '/app/refold/jira/work-items?work_type_id=30006&query=acme');
    expect(r).toEqual({ status: 200, body: { items: [{ id: '50002', key: 'ACME-2', summary: 'Acme onboarding', label: 'ACME-2 — Acme onboarding', work_type: 'Epic' }], has_more: false } });
    const run = fake.seen.filter((x) => x.method === 'POST' && /\/execute$/.test(x.path)).at(-1)!;
    expect(run.body).toEqual({ work_type_id: '30006', query: 'acme' });
    expect((await call(rt, 'GET', '/app/refold/jira/work-items')).body.items).toHaveLength(3);
  });
});

describe('the linked account\'s Jira admin webhook', () => {
  const URL_TEMPLATE = 'https://hooks.example.test/webhook-trigger/org-test/wf-1/{linkedAccountId}';
  const HOOK_URL = `https://hooks.example.test/webhook-trigger/org-test/wf-1/${ACCOUNT}`;
  const admin = () => ({ jiraAdminEmail: FAKE_JIRA_ADMIN.email, jiraAdminApiToken: { key: 'jiraAdminApiToken', value: FAKE_JIRA_ADMIN.token }, jiraSiteUrl: fake.base });
  const hookParams = (o: Record<string, unknown> = {}) => params({ jiraWebhookUrl: URL_TEMPLATE, ...admin(), ...o });
  const siteCalls = () => fake.seen.filter((x) => x.path.startsWith('/rest/webhooks/1.0/webhook'));
  const connection = async (rt: FakeRt) => (await call(rt, 'GET', '/app/rl/connection')).body;

  it('without a webhook URL nothing is created; without the Jira admin credentials it says what is missing', async () => {
    expect((await connection(fakeR(params()))).webhook).toMatchObject({ status: 'off' });
    expect((await connection(fakeR(params({ jiraWebhookUrl: URL_TEMPLATE })))).webhook).toMatchObject({ status: 'needs_admin' });
    expect(siteCalls()).toHaveLength(0);
  });

  it('the first page load with Jira connected creates it as the Jira admin: the account\'s URL, every event, every issue; later loads leave it', async () => {
    const rt = fakeR(hookParams());
    const v = await connection(rt);
    expect(v.webhook).toEqual({ status: 'active', url: HOOK_URL, jql: null, id: 70, error: null });
    expect(fake.webhooks).toEqual([{ id: 70, name: `Rocketlane sync (${ACCOUNT})`, url: HOOK_URL, events: [...JIRA_WEBHOOK_EVENTS], filters: {}, enabled: true, excludeBody: false }]);
    expect(siteCalls().map((x) => [x.method, x.path])).toEqual([['GET', '/rest/webhooks/1.0/webhook'], ['POST', '/rest/webhooks/1.0/webhook']]);
    expect(rt.kv.get('jira.jira-webhook')).toMatchObject({ linkedAccountId: ACCOUNT, url: HOOK_URL, id: 70, error: null });
    expect(JSON.stringify(rt.kv.get('jira.jira-webhook')) + JSON.stringify(v) + rt.logs.join('\n')).not.toContain(FAKE_JIRA_ADMIN.token);
    fake.seen.length = 0;
    expect((await connection(rt)).webhook.status).toBe('active');
    expect(siteCalls()).toHaveLength(0);
  });

  it('install creates it when the account\'s Jira is already connected; YOUR-LINKED-ACCOUNT-ID works as the placeholder', async () => {
    const rt = fakeR(hookParams({ jiraWebhookUrl: 'https://hooks.example.test/t/YOUR-LINKED-ACCOUNT-ID' }));
    expect(await onAppInstall(rt.r, { context: ctx('42') } as RliArgs)).toMatchObject({ source: 'param', webhook: 'active' });
    expect(fake.webhooks.map((w) => w.url)).toEqual([`https://hooks.example.test/t/${ACCOUNT}`]);
  });

  it('a webhook made by hand with the same URL is adopted and given every event, not doubled; a new JQL or URL updates it in place', async () => {
    fake.webhooks.push({ id: 5, name: 'manual', url: HOOK_URL, events: ['jira:issue_created'], filters: {}, enabled: true, excludeBody: false });
    const rt = fakeR(hookParams());
    expect((await connection(rt)).webhook).toMatchObject({ status: 'active', id: 5 });
    expect(fake.webhooks).toEqual([expect.objectContaining({ id: 5, url: HOOK_URL, events: [...JIRA_WEBHOOK_EVENTS] })]);

    const scoped = fakeR(hookParams({ jiraWebhookJql: 'project = KAN', jiraWebhookUrl: 'https://hooks.example.test/v2/{linkedAccountId}' }), Object.fromEntries(rt.kv));
    expect((await connection(scoped)).webhook).toMatchObject({ status: 'active', id: 5, jql: 'project = KAN', url: `https://hooks.example.test/v2/${ACCOUNT}` });
    expect(fake.webhooks).toEqual([expect.objectContaining({ id: 5, url: `https://hooks.example.test/v2/${ACCOUNT}`, filters: { 'issue-related-events-section': 'project = KAN' } })]);
  });

  it('a failure recorded by an older version is retried on the next page load, not an hour later', async () => {
    const rt = fakeR(hookParams(), { 'jira.jira-webhook': { linkedAccountId: ACCOUNT, url: HOOK_URL, jql: '', id: null, registeredAt: null, error: 'Jira answered 400', triedAt: new Date().toISOString() } });
    expect((await connection(rt)).webhook).toMatchObject({ status: 'active', error: null });
  });

  it('events the Jira site refuses are dropped and remembered; the webhook is made without them in the same load', async () => {
    fake.opts.invalidEvents = ['option_voting_changed', 'board_created'];
    const rt = fakeR(hookParams());
    const v = (await connection(rt)).webhook;
    expect(v).toMatchObject({ status: 'active', skipped: ['option_voting_changed', 'board_created'] });
    expect(fake.webhooks[0]!.events).toEqual(JIRA_WEBHOOK_EVENTS.filter((e) => !['option_voting_changed', 'board_created'].includes(e)));
    expect(JIRA_WEBHOOK_EVENTS).not.toContain('option_attachments_changed');
    // Next time they are left out from the start.
    fake.seen.length = 0;
    await onAppInstall(rt.r, { context: ctx('42') } as RliArgs);
    expect(siteCalls().filter((x) => x.method !== 'GET')).toHaveLength(0);
  });

  it('the update sends only the fields Jira documents', async () => {
    fake.webhooks.push({ id: 1, name: 'manual', url: HOOK_URL, events: ['jira:issue_created'], filters: {}, enabled: true, excludeBody: false });
    fake.opts.adminForbidden = false;
    const rt = fakeR(hookParams());
    expect((await connection(rt)).webhook).toMatchObject({ status: 'active', id: 1 });   // updated with the documented fields only
    const put = siteCalls().find((x) => x.method === 'PUT')!;
    expect(Object.keys(put.body).sort()).toEqual(['description', 'events', 'excludeBody', 'name', 'url']);
  });

  it('wrong credentials or a non-admin user: the page says why, retries after an hour at the earliest; install always tries', async () => {
    const wrong = fakeR(hookParams({ jiraAdminApiToken: { key: 'jiraAdminApiToken', value: 'not-the-token' } }));
    expect((await connection(wrong)).webhook).toMatchObject({ status: 'failed', error: 'Jira refused the Jira admin email and API token (check both in the app\'s settings)' });
    fake.seen.length = 0;
    await connection(wrong);
    expect(siteCalls()).toHaveLength(0);

    fake.opts.adminForbidden = true;
    const rt = fakeR(hookParams());
    expect((await connection(rt)).webhook.error).toBe('The Jira admin user needs the Jira Administrators permission to manage webhooks');
    fake.opts.adminForbidden = false;
    expect(await onAppInstall(rt.r, { context: ctx('42') } as RliArgs)).toMatchObject({ webhook: 'active' });
    expect(fake.webhooks).toHaveLength(1);
  });
});

describe('jiraApi: one request per screen, and fewer Refold calls', () => {
  const sel = { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' };
  const gets = () => fake.seen.filter((x) => x.method === 'GET').map((x) => `${x.path}?${new URLSearchParams(x.query)}`);
  const lookups = () => fake.seen.filter((x) => x.method === 'GET' && /^\/api\/v2\/public\/projects(\/[^/]+(\/workflows)?)?$/.test(x.path)).length;
  const runs = () => fake.seen.filter((x) => x.method === 'POST' && /\/workflow\/[^/]+\/execute$/.test(x.path));
  /** A fresh installation process: nothing in memory, only what the app's storage (kv) holds. */
  const newProcess = () => { clearJiraCaches(); fake.seen.length = 0; };

  it('GET mappings: the structure, the spaces and the saved space\'s work types in one request; the next one skips the lookups', async () => {
    await call(fakeR(params()), 'POST', '/app/refold/jira/structure', sel);
    const rt = fakeR(params());
    newProcess();
    const a = await call(rt, 'GET', '/app/refold/jira/mappings');
    expect(a.status).toBe(200);
    expect(a.body.structure.saved).toMatchObject({ space: '20001', task: '30009' });
    expect(a.body.spaces).toEqual({ value: { data: FAKE_SPACES }, error: null });
    expect(a.body.workTypes.value.workTypes.map((t: any) => t.name)).toEqual(['Epic', 'Feature', 'Task', 'Subtask']);
    // Each read once, though structure, spaces and work types all need the project, its workflows and the config.
    expect(gets().length).toBe(new Set(gets()).size);
    expect(lookups()).toBe(2);                                    // the project (by name) and its workflow list
    expect(runs().map((x) => x.headers.sync_execution)).toEqual(['true', 'true']);
    expect(fake.seen.filter((x) => x.path.startsWith('/api/v2/public/execution/'))).toHaveLength(0);
    expect(rt.kv.get('jira.refold-lookups')).toMatchObject({ v: 1, scope: `${fake.base}|${ACCOUNT}` });

    newProcess();
    const b = await call(rt, 'GET', '/app/refold/jira/mappings');
    expect([b.body.structure.saved, b.body.spaces, b.body.workTypes]).toEqual([a.body.structure.saved, a.body.spaces, a.body.workTypes]);
    expect(lookups()).toBe(0);                                    // kept in the app's storage
  });

  it('GET mappings: a part that fails comes back as an error; only the structure fails the request', async () => {
    await call(fakeR(params()), 'POST', '/app/refold/jira/structure', sel);
    fake.opts.failRun = ['Jira Spaces Data Source'];
    const r = await call(fakeR(params()), 'GET', '/app/refold/jira/mappings');
    expect(r.status).toBe(200);
    expect(r.body.spaces).toEqual({ value: null, error: expect.stringContaining('The Refold workflow "Jira Spaces Data Source" failed') });
    expect(r.body.workTypes.error).toBeNull();
  });

  it('GET field-mapping/screen: the view, every pill\'s options and the spaces in one request', async () => {
    await call(fakeR(params()), 'POST', '/app/refold/jira/structure', sel);
    newProcess();
    const r = await call(fakeR(params()), 'GET', '/app/refold/jira/field-mapping/screen');
    expect(r.status).toBe(200);
    expect(r.body.view.tabs.map((t: any) => t.level)).toEqual(['project', 'phase', 'task', 'subtask']);
    expect(r.body.options.map((o: any) => [o.level, o.workTypeId, o.spaceId, o.error, o.value.mapped])).toEqual([
      ['project', '30006', '20001', null, true], ['phase', '30008', '20001', null, true], ['task', '30009', '20001', null, true], ['subtask', '30007', '20001', null, true],
    ]);
    expect(r.body.spaces.value.data).toEqual(FAKE_SPACES);
    expect(lookups()).toBe(2);
    expect(gets().length).toBe(new Set(gets()).size);
  });

  it('a workflow the kept list lacks is looked up afresh on the next request', async () => {
    const rt = fakeR(params());
    fake.opts.omitWorkflows = ['Jira Spaces Data Source'];
    expect((await call(rt, 'GET', '/app/refold/jira/spaces')).status).toBe(404);
    expect(rt.kv.get('jira.refold-lookups') ?? null).toBeNull();   // forgotten
    fake.opts.omitWorkflows = [];                                 // added in Refold meanwhile
    newProcess();
    expect((await call(rt, 'GET', '/app/refold/jira/spaces')).body).toEqual({ data: FAKE_SPACES });
  });
});

describe('jiraApi: Save space, and the project owner\'s Jira work item', () => {
  const sel = { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' };
  const fields = () => fake.configs.get(ACCOUNT)!.fields;
  const memFields = () => { const m = new Map<string, string>(); const store: ProjectFieldStore = { read: async (id) => m.get(id) ?? null, write: async (id, v) => { if (v === null) m.delete(id); else m.set(id, v); } }; return { m, store }; };
  const callWith = (rt: FakeRt, store: ProjectFieldStore, method: string, p: string, body?: unknown) =>
    jiraApi(rt.r, { payload: { method, path: p, ...(body !== undefined ? { body } : {}) }, context: ctx('42') } as RliArgs, { projectFields: store }) as Promise<{ status: number; body: any }>;

  it('Save space writes only the space; a new space clears the work types and the shared item, keeps the mode', async () => {
    const rt = fakeR(params());
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'one_for_all', shared_project_work_item: '50001' });
    const puts = () => fake.seen.filter((x) => x.method === 'PUT' && x.path === '/api/v2/public/config').length;
    const before = puts();
    expect((await call(rt, 'POST', '/app/refold/jira/space', { space_id: '20001' })).body.saved.task).toBe('30009');   // same space: nothing written
    expect(puts()).toBe(before);
    const r = await call(rt, 'POST', '/app/refold/jira/space', { space_id: '20002' });
    expect(r.body).toMatchObject({ saved: { space: '20002', project: '', phase: '', task: '', subtask: '' }, projectItem: { mode: 'one_for_all', sharedId: '' } });
    expect(fields()[PROJECT_ITEM_FIELD_IDS.mode]).toBe('one_for_all');
    expect(errorOf(await call(rt, 'POST', '/app/refold/jira/space', {}))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'space_id' });
  });

  it('one space for all projects: the owner links, changes and unlinks the project\'s work item (field "Jira Work Item ID")', async () => {
    const rt = fakeR(params(), { 'jira.setup': 'single' });
    const { m, store } = memFields();
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'link_existing' });
    const P = '/app/rl/project/work-item?rl_project=77';
    expect((await callWith(rt, store, 'GET', P)).body).toEqual({ rlProjectId: '77', applies: true, mode: 'link_existing', ownerPicks: true, spaceId: '20001', workTypeId: '30006', sharedId: '', linkedId: null, fieldError: null });
    // The picker's search works from the project tab too (rl_project, one space for all)
    expect((await call(rt, 'GET', '/app/refold/jira/work-items?work_type_id=30006&rl_project=77')).status).toBe(200);

    expect((await callWith(rt, store, 'PUT', P, { id: '50002' })).body).toMatchObject({ linkedId: '50002' });
    expect(m.get('77')).toBe('50002');
    expect((await callWith(rt, store, 'GET', P)).body.linkedId).toBe('50002');
    expect((await callWith(rt, store, 'PUT', P, { id: null })).body.linkedId).toBeNull();
    expect(m.has('77')).toBe(false);
    expect(errorOf(await callWith(rt, store, 'PUT', P, { id: 'ACME-2' }))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'id' });

    // Another mode: nothing for the owner to pick
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'create_per_project' });
    expect((await callWith(rt, store, 'GET', P)).body).toMatchObject({ applies: true, ownerPicks: false, mode: 'create_per_project' });
    expect(errorOf(await callWith(rt, store, 'PUT', P, { id: '50002' }))).toMatchObject({ errorCode: 'CONFLICT' });
    // The field can't be read: the view still answers, with the reason
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'owner_decides' });
    const broken: ProjectFieldStore = { read: async () => { throw new (await import('../src/lib/errors.js')).RlError(409, 'CONFLICT', 'no field'); }, write: async () => undefined };
    expect((await callWith(rt, broken, 'GET', P)).body).toMatchObject({ ownerPicks: true, linkedId: null, fieldError: 'no field' });
  });

  it('the field goes through the Refold workflow "Rocketlane Jira Work Item ID API" (no Rocketlane API key)', async () => {
    const rt = fakeR(params(), { 'jira.setup': 'single' });
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, project_item_mode: 'link_existing' });
    const P = '/app/rl/project/work-item?rl_project=77';
    const runs = () => fake.seen.filter((x) => x.method === 'POST' && x.path === `/api/v2/public/workflow/${RUN_WORKFLOW_IDS.work_item}/execute`);
    expect((await call(rt, 'GET', P)).body).toMatchObject({ ownerPicks: true, linkedId: null, fieldError: null });
    expect((await call(rt, 'PUT', P, { id: '50002' })).body.linkedId).toBe('50002');
    expect(fake.projectItems.get('77')).toBe('50002');
    expect((await call(rt, 'GET', P)).body.linkedId).toBe('50002');
    expect((await call(rt, 'PUT', P, { id: null })).body.linkedId).toBeNull();
    expect(runs().filter((x) => x.body.action === 'set').map((x) => x.body)).toEqual([
      { action: 'set', project_id: '77', work_item_id: '50002' }, { action: 'set', project_id: '77', work_item_id: null },
    ]);
    expect(runs().filter((x) => x.body.action === 'get').every((x) => x.body.project_id === '77' && x.body.work_item_id === null)).toBe(true);
    expect(runs().every((x) => x.headers.sync_execution === 'true')).toBe(true);

    // The field missing in Rocketlane: the view says so; saving is refused with the same reason
    fake.opts.noWorkItemField = true;
    expect((await call(rt, 'GET', P)).body.fieldError).toMatch(/no project field "Jira Work Item ID"/);
    expect(errorOf(await call(rt, 'PUT', P, { id: '50002' }))).toMatchObject({ errorCode: 'CONFLICT' });
  });
});

describe('jiraApi: Save config (every field mapping at once)', () => {
  const fm = (level: string, work_type_id: string, rl = 'taskName') => ({ level, space_id: '20001', work_type_id, mapping_direction: 'both', rows: [{ rl, jira: 'summary', direction: 'both' }] });
  const batch = (rt: FakeRt, body: unknown) => call(rt, 'POST', '/app/refold/jira/field-mapping/batch', body);
  const puts = () => fake.seen.filter((x) => x.method === 'PUT' && x.path === '/api/v2/public/config').length;

  it('validates every level and writes them all in one config update', async () => {
    const rt = fakeR(params());
    await call(rt, 'GET', '/app/refold/jira/structure');
    const before = puts();
    const r = await batch(rt, { mappings: [fm('project', '30006', 'projectName'), fm('task', '30009'), fm('subtask', '30007')] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ saved: true, view: { configId: ACCOUNT } });
    expect(r.body.results.map((x: any) => [x.level, x.valid])).toEqual([['project', true], ['task', true], ['subtask', true]]);
    expect(puts() - before).toBe(1);
    const f = fake.configs.get(ACCOUNT)!.fields;
    expect(f[FIELD_MAPPING_FIELD_IDS.project]).toMatchObject({ version: 1, level: 'project', work_type_id: '30006' });
    expect(f[FIELD_MAPPING_FIELD_IDS.task]).toMatchObject({ version: 1, level: 'task', work_type_id: '30009' });
    expect(f[FIELD_MAPPING_FIELD_IDS.subtask]).toMatchObject({ version: 1, level: 'subtask', work_type_id: '30007' });
  });

  it('one rejected level saves nothing; warnings save only with force', async () => {
    const rt = fakeR(params());
    await call(rt, 'GET', '/app/refold/jira/structure');
    fake.opts.fieldValidate = (b: any) => (b.level === 'task' ? { valid: false, errors: ["Rocketlane field 'cf_gone' is no longer available"], warnings: [] } : { valid: true, errors: [], warnings: [] });
    const bad = await batch(rt, { mappings: [fm('project', '30006', 'projectName'), fm('task', '30009')] });
    expect(bad.body).toEqual({ saved: false, results: [
      { level: 'project', valid: true, errors: [], warnings: [] },
      { level: 'task', valid: false, errors: ["Rocketlane field 'cf_gone' is no longer available"], warnings: [] },
    ] });
    expect(fake.configs.get(ACCOUNT)!.fields[FIELD_MAPPING_FIELD_IDS.project]).toBeUndefined();

    fake.opts.fieldValidate = (b: any) => ({ valid: true, errors: [], warnings: b.level === 'task' ? ['Labels: spaces in values are replaced with hyphens'] : [] });
    expect((await batch(rt, { mappings: [fm('project', '30006', 'projectName'), fm('task', '30009')] })).body.saved).toBe(false);
    expect(fake.configs.get(ACCOUNT)!.fields[FIELD_MAPPING_FIELD_IDS.task]).toBeUndefined();
    const forced = await batch(rt, { mappings: [fm('project', '30006', 'projectName'), fm('task', '30009')], force: true });
    expect(forced.body.saved).toBe(true);
    expect(fake.configs.get(ACCOUNT)!.fields[FIELD_MAPPING_FIELD_IDS.task]).toMatchObject({ level: 'task' });
  });

  it('400 on an empty list, a bad mapping or a level listed twice', async () => {
    const rt = fakeR(params());
    expect(errorOf(await batch(rt, { mappings: [] }))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'mappings' });
    expect(errorOf(await batch(rt, { mappings: [{ ...fm('task', '30009'), level: 'nope' }] }))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'level' });
    expect(errorOf(await batch(rt, { mappings: [fm('task', '30009'), fm('task', '30009')] }))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'mappings' });
  });
});

describe('jiraApi: Status values', () => {
  it('GET field-mapping/status-values runs "Jira Status Values API" inside the app too', async () => {
    const rt = fakeR(params());
    const r = await call(rt, 'GET', '/app/refold/jira/field-mapping/status-values?level=task&space_id=20001&work_type_id=30009');
    expect(r.body.rocketlane.map((s: any) => s.id)).toEqual(['1', '2', '3', '7']);
    expect(r.body.jira.map((s: any) => [s.id, s.category])).toEqual([['1', 'todo'], ['3', 'in_progress'], ['5', 'done']]);
  });
});

describe('jiraApi: Sync rules', () => {
  const sel = { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' };
  const saved = (d: 'rl_to_jira' | 'jira_to_rl' = 'rl_to_jira', cfg = ACCOUNT): any => fake.configs.get(cfg)?.fields[SYNC_RULE_FIELD_IDS[d]];
  const R = '/app/refold/jira/sync-rules';
  const rule = (id: string, value = 'Build') => ({ id, name: `Rule ${id}`, enabled: true, condition: { op: 'OR', children: [{ field: 'phase.phaseName', operator: 'eq', value }] } });

  const runsOf = () => fake.seen.filter((x) => x.path === `/api/v2/public/workflow/${RUN_WORKFLOW_IDS.rule_options}/execute`).length;
  const opt = (v: any, item: string, path: string) => v.workItems[item].fields.find((f: any) => f.path === path);
  /** GET /options until the background run has finished (the fake answers "running" on the first check). */
  const lists = async (rt: any, path = `${R}/options`) => {
    for (let i = 0; i < 5; i++) { const v = (await call(rt, 'GET', path)).body; if (!v.pending) return v; }
    throw new Error('still pending');
  };

  it('the view: both settings at once; the field picker from Refold with /options (custom fields once a Task Work Type is saved)', async () => {
    const rt = fakeR(params());
    let v = (await call(rt, 'GET', R)).body;
    expect(v.settings.rl_to_jira).toEqual({ available: true, value: { version: 1, default: { rules: [] }, projects: {} }, unreadable: null });
    expect(v.missing).toEqual([]);
    expect(v.project).toBeNull();
    // The quick view runs no workflow: the built-in fields of each work item, typed values.
    expect(v.preview).toBe(false);
    expect(v.pending).toBe(false);
    expect(v.notes).toEqual([]);
    expect(Object.keys(v.workItems)).toEqual(['project', 'phase', 'task', 'subtask']);
    expect(opt(v, 'task', 'status.label').options).toBeUndefined();
    expect(opt(v, 'phase', 'phaseName')).toEqual({ path: 'phaseName', label: 'Name', kind: 'choice' });
    expect(opt(v, 'subtask', 'parent.taskName')).toBeTruthy();
    expect(v.fields.rl_to_jira).toEqual(v.workItems.task.fields);
    expect(runsOf()).toBe(0);

    // The options workflow runs in the background: the first answer is "pending", a later one has the lists.
    v = (await call(rt, 'GET', `${R}/options`)).body;
    expect(v.pending).toBe(true);
    expect(v.preview).toBe(true);
    expect(fake.seen.filter((x) => x.path === `/api/v2/public/workflow/${RUN_WORKFLOW_IDS.rule_options}/execute`).at(-1)!.headers.sync_execution).toBeUndefined();
    v = await lists(rt);
    expect(runsOf()).toBe(1);
    expect(v.projects).toEqual([{ id: '77', name: 'Acme' }]);
    expect(v.notes).toEqual(['Rocketlane custom fields appear once a Jira space and a Task Work Type are saved on the Mappings tab.']);
    // An older workflow (no schema): the built-in fields, with values from its flat lists.
    expect(opt(v, 'task', 'status.label').options).toEqual([{ value: 'To do', label: 'To do' }, { value: 'In progress', label: 'In progress' }, { value: 'Done', label: 'Done' }]);
    expect(opt(v, 'task', 'assignees.members.emailId').options).toEqual([{ value: 'ana@acme-test.example', label: 'ana@acme-test.example' }]);
    expect(opt(v, 'phase', 'phaseName').options.map((o: any) => o.value)).toEqual(['Kickoff', 'Build']);

    await call(rt, 'POST', '/app/refold/jira/structure', sel);
    v = (await call(rt, 'GET', `${R}/options`)).body;
    expect(runsOf()).toBe(1);   // the options workflow's lists are kept for 10 minutes
    expect(v.pending).toBe(false);
    expect(v.notes).toEqual([]);
    expect(opt(v, 'task', 'fields.1')).toEqual({ path: 'fields.1', label: 'At Risk', kind: 'yes_no', custom: true });
    expect(opt(v, 'subtask', 'fields.1')).toBeTruthy();
    expect(v.fields.jira_to_rl.find((f: any) => f.path === 'issuetype.name').options.length).toBeGreaterThan(0);
    // The structure saved a real Subtask Work Type: sub-task rules are on.
    expect(v.workItems.subtask.off).toBeNull();
  });

  it('the workflow\'s schema: each work item\'s fields, values and operators; sub-task rules are off while sub-tasks don\'t sync', async () => {
    fake.opts.ruleOptionsExtra = {
      users: [{ email: 'ana@acme-test.example', name: 'Ana' }],
      schema: {
        project: { label: 'Project', fields: [{ key: 'projectName', label: 'Name', type: 'text' }, { key: 'fields.9', label: 'Tier', type: 'single_choice', custom: true, options: [{ value: 'Gold', label: 'Gold' }] }] },
        phase: { label: 'Phase', fields: [{ key: 'phaseName', type: 'single_choice' }, { key: 'private', type: 'yes_no', options: [{ value: true, label: 'Yes' }, { value: false, label: 'No' }] }] },
        task: { label: 'Task', fields: ['...same as before...', { key: 'status.label', label: 'Status', type: 'single_choice' }, { key: 'assignees.members.emailId', label: 'Assignee', type: 'user' }] },
        subtask: { label: 'Sub-task', fields: [{ key: 'parent.taskName', label: 'Parent task', type: 'text' }] },
      },
      operators: { text: ['eq', 'contains', 'nonsense'], single_choice: ['eq', 'in'], yes_no: ['eq'], user: ['eq', 'in'] },
    };
    const rt = fakeR(params());
    await call(rt, 'POST', '/app/refold/jira/structure', { ...sel, subtask: 'dont_sync' });
    const v = await lists(rt);
    expect(v.workItems.project.fields).toEqual([
      { path: 'projectName', label: 'Name', kind: 'text', operators: ['eq', 'contains'] },
      { path: 'fields.9', label: 'Tier', kind: 'choice', options: [{ value: 'Gold', label: 'Gold' }], operators: ['eq', 'in'], custom: true },
    ]);
    // No label: one from the key; values the schema left out come from the flat lists.
    expect(opt(v, 'phase', 'phaseName')).toMatchObject({ label: 'Phase name', options: [{ value: 'Kickoff', label: 'Kickoff' }, { value: 'Build', label: 'Build' }] });
    expect(opt(v, 'phase', 'private')).toEqual({ path: 'private', label: 'Private', kind: 'yes_no', options: [{ value: true, label: 'Yes' }, { value: false, label: 'No' }], operators: ['eq'] });
    expect(opt(v, 'task', 'status.label').options.map((o: any) => o.value)).toEqual(['To do', 'In progress', 'Done']);
    expect(opt(v, 'task', 'assignees.members.emailId').options).toEqual([{ value: 'ana@acme-test.example', label: 'Ana (ana@acme-test.example)' }]);
    expect(v.workItems.task.fields).toHaveLength(2);   // entries that aren't fields are skipped; the schema replaces the built-in fields
    expect(v.workItems.subtask.off).toMatch(/Sub-tasks aren’t synced/);
    expect(v.workItems.phase.note).toBeNull();   // the phase is a Jira work type here, not "stays a phase"
    // A save checks each rule against its own work item's fields only for shape; a bad work item is refused.
    const bad = await call(rt, 'PUT', R, { direction: 'rl_to_jira', scope: 'default', rules: [{ ...rule('r_x'), work_item: 'epic' }] });
    expect(bad.body.issues).toEqual([{ path: 'rules.0.work_item', message: 'work_item must be project, phase, task or subtask' }]);
    const ok = await call(rt, 'PUT', R, { direction: 'rl_to_jira', scope: 'default', rules: [{ ...rule('r_p'), work_item: 'project', condition: { op: 'AND', children: [{ field: 'fields.9', operator: 'eq', value: 'Gold' }] } }] });
    expect(ok.body.saved).toBe(true);
    expect(saved().default.rules[0].work_item).toBe('project');
  });

  it('a failed background run is reported in the notes, and the next visit starts a new one', async () => {
    fake.opts.failRun = ['Jira Sync Rules Options API'];
    fake.opts.runningPolls = 0;
    const rt = fakeR(params());
    const v = (await call(rt, 'GET', `${R}/options`)).body;
    expect(v.pending).toBe(false);
    expect(v.notes.join(' ')).toMatch(/"Jira Sync Rules Options API" failed/);
    fake.opts.failRun = [];
    expect((await lists(rt)).workItems.task.fields.find((f: any) => f.path === 'status.label').options).toHaveLength(3);
    expect(runsOf()).toBe(2);
  });

  it('saves the workspace rules as a JSON object; a bad rule saves nothing and says where', async () => {
    const rt = fakeR(params());
    const r = await call(rt, 'PUT', R, { direction: 'rl_to_jira', scope: 'default', rules: [rule('r_a'), { ...rule('r_b'), condition: { op: 'AND', children: [{ field: 'dueDate', operator: 'is_empty', value: 'x' }] } }] });
    expect(r.body).toMatchObject({ saved: true, issues: [] });
    expect(saved()).toEqual({ version: 1, default: { rules: [rule('r_a'), { ...rule('r_b'), condition: { op: 'AND', children: [{ field: 'dueDate', operator: 'is_empty' }] } }] }, projects: {} });
    expect(saved('jira_to_rl')).toBeUndefined();

    const bad = await call(rt, 'PUT', R, { direction: 'rl_to_jira', scope: 'default', rules: [rule('r_a'), rule('r_a'), { ...rule('r_c'), condition: { op: 'AND', children: [] } }] });
    expect(bad.body).toEqual({ saved: false, issues: [
      { path: 'rules.1.id', message: 'Another rule has the id r_a' },
      { path: 'rules.2.condition', message: 'Add at least one condition: a rule with no conditions never matches' },
    ] });
    expect(saved().default.rules).toHaveLength(2);   // unchanged
    expect(errorOf(await call(rt, 'PUT', R, { direction: 'sideways', scope: 'default', rules: [] }))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'direction' });
    expect(errorOf(await call(rt, 'PUT', R, { direction: 'jira_to_rl', scope: 'default', rules: null }))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'rules' });
  });

  it('a project (one space for all): its own rules replace the workspace rules; "Use workspace rules" deletes them', async () => {
    const rt = fakeR(params());
    await call(rt, 'PUT', R, { direction: 'jira_to_rl', scope: 'default', rules: [rule('r_ws')] });
    const PR = `${R}?rl_project=77`;
    expect((await call(rt, 'GET', PR)).body.project).toEqual({ id: '77', mode: 'override' });
    expect((await call(rt, 'PUT', PR, { direction: 'jira_to_rl', scope: 'project', rules: [rule('r_p', 'Kickoff')] })).body.saved).toBe(true);
    expect(saved('jira_to_rl')).toEqual({ version: 1, default: { rules: [rule('r_ws')] }, projects: { 77: { rules: [rule('r_p', 'Kickoff')] } } });
    // An empty list is kept: the project syncs everything, whatever the workspace rules say
    await call(rt, 'PUT', PR, { direction: 'jira_to_rl', scope: 'project', rules: [] });
    expect(saved('jira_to_rl').projects).toEqual({ 77: { rules: [] } });
    await call(rt, 'PUT', PR, { direction: 'jira_to_rl', scope: 'project', rules: null });
    expect(saved('jira_to_rl')).toEqual({ version: 1, default: { rules: [rule('r_ws')] }, projects: {} });
    // Each page changes only its own part
    expect(errorOf(await call(rt, 'PUT', PR, { direction: 'jira_to_rl', scope: 'default', rules: [] })).errorCode).toBe('CONFLICT');
    expect(errorOf(await call(rt, 'PUT', R, { direction: 'jira_to_rl', scope: 'project', rules: [] })).errorCode).toBe('CONFLICT');
  });

  it('an unreadable saved value is reported, and a save replaces it with a valid one', async () => {
    const rt = fakeR(params());
    fake.configs.set(ACCOUNT, { fields: { [SYNC_RULE_FIELD_IDS.rl_to_jira]: '{oops' }, workflows: {}, connections: { jira: CONNECTION } });
    expect((await call(rt, 'GET', R)).body.settings.rl_to_jira).toMatchObject({ unreadable: 'The saved value is not valid JSON.', value: { default: { rules: [] } } });
    await call(rt, 'PUT', R, { direction: 'rl_to_jira', scope: 'default', rules: [rule('r_a')] });
    expect(saved()).toEqual({ version: 1, default: { rules: [rule('r_a')] }, projects: {} });
  });

  it('Preview gets a project\'s records from "Jira Sync Rules Options API" (in the background); without it, the view says how to get lists', async () => {
    fake.opts.ruleOptionsExtra = {
      project: { projectId: 77, projectName: 'Acme', status: { label: 'In progress' } },
      phase_records: [{ phaseId: 5, phaseName: 'Build' }, { phaseId: 6, phaseName: 'Kickoff' }],
      subtasks: [{ taskId: 3, taskName: 'Write tests', parent: { taskId: 1, taskName: 'Build API' } }],
    };
    const rt = fakeR(params());
    const first = await call(rt, 'GET', `${R}/preview?project_id=77`);
    expect(first.body).toEqual({ projectId: '77', pending: true, project: null, phases: [], tasks: [], subtasks: [] });
    const p = await call(rt, 'GET', `${R}/preview?project_id=77`);
    expect(p.body.pending).toBe(false);
    expect(p.body.tasks.map((t: any) => t.taskName)).toEqual(['Build API', 'Kickoff']);
    expect(p.body.subtasks.map((t: any) => t.taskName)).toEqual(['Write tests']);
    expect(p.body.project).toMatchObject({ projectName: 'Acme' });
    expect(p.body.phases.map((x: any) => x.phaseName)).toEqual(['Build', 'Kickoff']);
    expect(runsOf()).toBe(1);   // the second request checked the same run
    expect(fake.seen.filter((x) => x.path === `/api/v2/public/workflow/${RUN_WORKFLOW_IDS.rule_options}/execute`).at(-1)!.body).toEqual({ rl_project_id: '77', include_tasks: true });
    expect(errorOf(await call(rt, 'GET', `${R}/preview?project_id=abc`)).field).toBe('rl_project');

    fake.opts.omitWorkflows = ['Jira Sync Rules Options API'];
    const fresh = fakeR(params());   // the workflow list is kept for 10 minutes: a new installation reads it now
    const v = (await call(fresh, 'GET', `${R}/options`)).body;
    expect(v.preview).toBe(false);
    expect(v.notes).toContain('Statuses, phases and people are typed in: add the Refold workflow "Jira Sync Rules Options API" to pick them from lists.');
    expect(v.fields.rl_to_jira.find((f: any) => f.path === 'status.label').options).toBeUndefined();
    expect(errorOf(await call(fresh, 'GET', `${R}/preview?project_id=77`)).errorMessage).toMatch(/needs the Refold workflow/);
  });

  it('a project with its own Jira settings: its rules are its own config\'s default', async () => {
    const P = '5000000291';
    const rt = fakeR(params(), { 'jira.setup': 'per_project' });
    fake.configs.set(ACCOUNT, { fields: {}, workflows: {}, connections: { jira: CONNECTION } });
    await call(rt, 'POST', `/app/rl/project/link?rl_project=${P}`);
    expect((await call(rt, 'GET', `${R}?rl_project=${P}`)).body.project).toEqual({ id: P, mode: 'own' });
    expect((await call(rt, 'PUT', `${R}?rl_project=${P}`, { direction: 'rl_to_jira', scope: 'default', rules: [rule('r_own')] })).body.saved).toBe(true);
    expect(saved('rl_to_jira', `${ACCOUNT}-project-${P}`)).toEqual({ version: 1, default: { rules: [rule('r_own')] }, projects: {} });
    expect(saved()).toBeUndefined();
  });
});

describe('jiraApi: the project tab (each project its own space)', () => {
  const P = '5000000291';
  const PCFG = `${ACCOUNT}-project-${P}`;
  const perProject = () => fakeR(params(), { 'jira.setup': 'per_project' });
  const q = (path: string) => `${path}${path.includes('?') ? '&' : '?'}rl_project=${P}`;
  const sel = { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' };

  it('not linked: the status says so and the Mappings routes answer 409 PROJECT_NOT_LINKED; nothing is created', async () => {
    const rt = perProject();
    expect(await call(rt, 'GET', q('/app/rl/project'))).toEqual({ status: 200, body: { rlProjectId: P, configId: PCFG, linked: false, linkedAt: null } });
    const st = await call(rt, 'GET', q('/app/refold/jira/structure'));
    expect(st.status).toBe(409);
    expect(errorOf(st).errorCode).toBe('PROJECT_NOT_LINKED');
    expect(fake.configs.has(PCFG)).toBe(false);
  });

  it('Link to Jira creates the project config with the workspace connection; its Mappings and Field mapping are its own', async () => {
    const rt = perProject();
    fake.configs.set(ACCOUNT, { fields: {}, workflows: {}, connections: { jira: CONNECTION } });
    const linked = await call(rt, 'POST', q('/app/rl/project/link'));
    expect(linked.status).toBe(200);
    expect(linked.body).toMatchObject({ rlProjectId: P, configId: PCFG, linked: true, linkedAt: expect.any(String) });
    expect(fake.configs.get(PCFG)!.connections).toEqual({ jira: CONNECTION });
    expect((await call(rt, 'POST', q('/app/rl/project/link'))).body.linkedAt).toBe(linked.body.linkedAt);  // idempotent
    expect((await call(rt, 'GET', q('/app/rl/project'))).body).toMatchObject({ linked: true, linkedAt: linked.body.linkedAt });

    const st = await call(rt, 'GET', q('/app/refold/jira/structure'));
    expect(st.status).toBe(200);
    expect(st.body.configId).toBe(PCFG);
    const saved = await call(rt, 'POST', q('/app/refold/jira/structure'), sel);
    expect(saved.body).toMatchObject({ valid: true });
    expect(fake.configs.get(PCFG)!.fields[STRUCTURE_FIELD_IDS.task]).toBe('30009');
    expect(fake.configs.get(ACCOUNT)!.fields[STRUCTURE_FIELD_IDS.task]).toBeUndefined();  // the workspace config is untouched

    // Its workflow runs use the project's config.
    const runs = fake.seen.filter((x) => x.method === 'POST' && /\/workflow\/[^/]+\/execute$/.test(x.path));
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((x) => x.headers.config_id === PCFG)).toBe(true);

    const fm = await call(rt, 'GET', q('/app/refold/jira/field-mapping'));
    expect(fm.body).toMatchObject({ configId: PCFG, spaceId: '20001' });
    const fs2 = await call(rt, 'POST', q('/app/refold/jira/field-mapping'), { level: 'task', space_id: '20001', work_type_id: '30009', mapping_direction: 'both', rows: [{ rl: 'taskName', jira: 'summary', direction: 'both' }] });
    expect(fs2.body).toMatchObject({ valid: true, saved: true, view: { configId: PCFG } });
  });

  it('workspace requests (no rl_project) still use the workspace config and send no config_id', async () => {
    const rt = perProject();
    expect((await call(rt, 'GET', '/app/refold/jira/structure')).body.configId).toBe(ACCOUNT);
    await call(rt, 'GET', '/app/refold/jira/spaces');
    expect(fake.seen.filter((x) => /\/execute$/.test(x.path)).every((x) => x.headers.config_id === undefined)).toBe(true);
  });

  it('the link is stored under a URL-safe kv key; a storage failure does not fail Link to Jira', async () => {
    const rt = perProject();
    expect((await call(rt, 'POST', q('/app/rl/project/link'))).status).toBe(200);
    const keys = [...rt.kv.keys()];
    expect(keys).toContain(`jira.project-link.${P}`);
    expect(keys.every((k) => /^[A-Za-z0-9._-]+$/.test(k))).toBe(true);

    const P2 = '777';
    const broken = perProject();
    broken.r.kv!.setAppValue = async () => { throw Object.assign(new Error('Request failed with status code 400'), { response: { status: 400 } }); };
    const res = await call(broken, 'POST', `/app/rl/project/link?rl_project=${P2}`);
    expect(res).toMatchObject({ status: 200, body: { rlProjectId: P2, linked: true, linkedAt: null } });
    expect(fake.configs.has(`${ACCOUNT}-project-${P2}`)).toBe(true);
    // Elsewhere a storage failure is a readable 502, not a bare 500.
    const setup = await call(broken, 'PUT', '/app/rl/setup', { setup: 'single' });
    expect(setup.status).toBe(502);
    expect(errorOf(setup).errorMessage).toContain("Rocketlane's app storage could not save");
  });

  it('"Jira Setup" in Refold: Link to Jira sets per_project in the project config; an earlier link is repaired on open', async () => {
    const rt = perProject();
    await call(rt, 'POST', q('/app/rl/project/link'));
    expect(fake.configs.get(PCFG)!.fields[JIRA_SETUP_FIELD_ID]).toBe('per_project');

    const P3 = '888', C3 = `${ACCOUNT}-project-${P3}`;
    await call(rt, 'POST', `/app/rl/project/link?rl_project=${P3}`);
    fake.configs.get(C3)!.fields[JIRA_SETUP_FIELD_ID] = null;   // as linked by 0.3.1, before the field existed
    expect((await call(rt, 'GET', `/app/rl/project?rl_project=${P3}`)).body.linked).toBe(true);
    expect(fake.configs.get(C3)!.fields[JIRA_SETUP_FIELD_ID]).toBe('per_project');
  });

  it('the setup is read from Refold\'s "Jira Setup" (default config) before the app kv', async () => {
    const rt = fakeR(params(), { 'jira.setup': 'single' });
    await call(rt, 'GET', '/app/refold/jira/structure');   // creates the default config
    fake.configs.get(ACCOUNT)!.fields[JIRA_SETUP_FIELD_ID] = 'per_project';   // changed in Refold
    expect((await call(rt, 'GET', '/app/rl/connection')).body.setup).toBe('per_project');
    expect(rt.kv.get('jira.setup')).toBe('per_project');
    expect((await call(rt, 'GET', q('/app/rl/project'))).status).toBe(200);
  });

  it('per-project setup off: 409 PER_PROJECT_OFF; a bad project id: 400', async () => {
    const single = fakeR(params(), { 'jira.setup': 'single' });
    expect(errorOf(await call(single, 'POST', q('/app/rl/project/link')))).toMatchObject({ errorCode: 'PER_PROJECT_OFF' });
    expect(errorOf(await call(fakeR(params()), 'GET', q('/app/rl/project')))).toMatchObject({ errorCode: 'PER_PROJECT_OFF' });
    expect(fake.configs.has(PCFG)).toBe(false);
    expect(errorOf(await call(perProject(), 'GET', '/app/rl/project?rl_project=../x'))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'rl_project' });
    expect(errorOf(await call(perProject(), 'GET', '/app/rl/project'))).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'rl_project' });
  });
});

describe('jiraApi: Refold applications', () => {
  it('list, one, connect form, connect (OAuth URL), delete', async () => {
    const rt = fakeR(params());
    const list = await call(rt, 'GET', '/app/refold/applications');
    expect(list).toMatchObject({ status: 200, body: { mode: 'live', linkedAccountId: ACCOUNT, data: [{ slug: 'jira', connected: true }] } });
    expect((await call(rt, 'GET', '/app/refold/applications/jira')).body).toMatchObject({ slug: 'jira', connected_accounts: [{ connection_id: CONNECTION }] });
    const form = await call(rt, 'GET', '/app/refold/applications/jira/connect-form?authType=oauth2');
    expect(form).toMatchObject({ status: 200, body: { slug: 'jira', flow: 'oauth', authType: 'oauth2', fields: [{ name: 'site_name', required: true }], profiles: [{ id: 'prof_jira_shared' }] } });

    const c = await call(rt, 'POST', '/app/refold/applications/jira/connect', { fields: { site_name: 'acme' }, authProfileId: 'prof_jira_shared' });
    expect(c.status).toBe(200);
    expect(c.body.authUrl).toMatch(/^https:\/\/auth\.fake-refold\.test\/authorize/);
    const integrate = fake.seen.find((x) => x.path === '/api/v1/jira/integrate')!;
    expect(integrate.body).toEqual({ pre_requisite_fields: { site_name: 'acme' }, auth_profile_id: 'prof_jira_shared' });
    const bad = await call(rt, 'POST', '/app/refold/applications/jira/connect', { fields: { site_name: ' ' } });
    expect(bad.status).toBe(400);
    expect(errorOf(bad)).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'fields.site_name' });

    expect(await call(rt, 'DELETE', `/app/refold/applications/jira/connections/${CONNECTION}`)).toEqual({ status: 200, body: { ok: true } });
    const del = fake.seen.find((x) => x.method === 'DELETE')!;
    expect(del.query).toMatchObject({ linked_account_id: ACCOUNT, connection_id: CONNECTION });
    expect(await call(rt, 'DELETE', '/app/refold/applications/jira/connections')).toEqual({ status: 200, body: { ok: true } });
  });

  it('error mapping: invalid slug 400, Refold 404, Refold 5xx, unknown route 404', async () => {
    const rt = fakeR(params());
    expect(await call(rt, 'GET', '/app/refold/applications/bad%20slug')).toEqual({ status: 400, body: { errors: [{ errorCode: 'BAD_REQUEST', errorMessage: 'Bad Request: invalid application slug', field: 'slug' }] } });
    const nf = await call(rt, 'GET', '/app/refold/applications/nope');
    expect(nf.status).toBe(404);
    expect(errorOf(nf)).toMatchObject({ errorCode: 'REFOLD_NOT_FOUND' });
    fake.opts.putStatus = 500;
    const up = await call(rt, 'POST', '/app/refold/jira/structure', { space_id: '20001', project: '30006', phase: '30008', task: '30009', subtask: '30007' });
    expect(up.status).toBe(502);
    expect(errorOf(up)).toMatchObject({ errorCode: 'REFOLD_ERROR', errorMessage: expect.stringContaining('boom') });
    const notFound = { status: 404, body: { errors: [{ errorCode: 'NOT_FOUND', errorMessage: 'Not Found: Resource not found for given ID' }] } };
    expect(await call(rt, 'GET', '/app/refold/settings')).toEqual(notFound);
    expect(await call(rt, 'DELETE', '/app/refold/jira/structure')).toEqual(notFound);
    expect(await call(rt, 'GET', '/app/refold/project')).toEqual(notFound);
    const noPath = await jiraApi(rt.r, { payload: { method: 'GET' } });
    expect(noPath.status).toBe(400);
  });

  it('no API key: 401 REFOLD_NOT_CONFIGURED; never logs or returns the key', async () => {
    const none = fakeR(params({ refoldApiKey: { key: 'refoldApiKey', value: '' } }));
    const r = await call(none, 'GET', '/app/refold/applications');
    expect(r.status).toBe(401);
    expect(errorOf(r).errorCode).toBe('REFOLD_NOT_CONFIGURED');
    const rt = fakeR(params());
    await call(rt, 'GET', '/app/refold/jira/mapping-config');
    await call(rt, 'GET', '/app/rl/connection');
    expect(rt.logs.join('\n')).not.toContain(KEY);
    expect(JSON.stringify(await call(rt, 'GET', '/app/rl/connection'))).not.toContain(KEY);
  });
});

describe('installation params and the linked account', () => {
  it('unwraps a secure {key, value} param and accepts a plain string; base URL and project id or name', async () => {
    const plain = fakeR(params({ refoldApiKey: KEY, refoldProject: PROJECT_ID }));
    expect((await call(plain, 'GET', '/app/refold/jira/mapping-config')).body).toMatchObject({ lookup: { projectId: PROJECT_ID }, found: true });
    expect(fake.seen.some((s) => s.headers['x-api-key'] === KEY || s.headers['api-key'] === KEY || JSON.stringify(s.headers).includes(KEY))).toBe(true);
    const byName = fakeR(params({ refoldProject: 'No Such Project' }));
    const nf = await call(byName, 'GET', '/app/refold/jira/structure');
    expect(nf.status).toBe(404);
    expect(errorOf(nf)).toMatchObject({ errorCode: 'PROJECT_NOT_FOUND', errorMessage: expect.stringContaining('No Such Project') });
  });

  it('linked account: the param, else kv refold.linkedAccountId, else rl-<account id>; none is a 400', async () => {
    const acct = async (rt: FakeRt, context: unknown) => (await call(rt, 'GET', '/app/refold/applications', undefined, context)).body.linkedAccountId;
    expect(await acct(fakeR(params()), ctx('42'))).toBe(ACCOUNT);
    expect(await acct(fakeR(params({ refoldLinkedAccountId: '' }), { 'refold.linkedAccountId': 'from-kv' }), ctx('42'))).toBe('from-kv');
    expect(await acct(fakeR(params({ refoldLinkedAccountId: '' })), ctx(42))).toBe('rl-42');
    expect(await acct(fakeR(params({ refoldLinkedAccountId: '' })), { account: { accountId: 'a7' } })).toBe('rl-a7');
    expect(await acct(fakeR(params({ refoldLinkedAccountId: '' })), { account: { id: 9 } })).toBe('rl-9');
    const none = await call(fakeR(params({ refoldLinkedAccountId: '' })), 'GET', '/app/refold/applications', undefined, {});
    expect(none).toEqual({ status: 400, body: { errors: [{ errorCode: 'BAD_REQUEST', errorMessage: NO_LINKED_ACCOUNT }] } });
    expect((await call(fakeR(params({ refoldLinkedAccountId: '' })), 'GET', '/app/rl/connection', undefined, {})).status).toBe(400);
  });
});

describe('app-only routes', () => {
  it('GET /app/rl/connection: linked account, Refold state, the Jira connection and the setup', async () => {
    const rt = fakeR(params());
    expect(await call(rt, 'GET', '/app/rl/connection')).toEqual({ status: 200, body: {
      linkedAccountId: ACCOUNT, refold: { configured: true, error: null },
      jira: { status: 'connected', site: new URL(SITE_URL).host, account: 'fake-admin@acme-test.example', connectionId: CONNECTION }, setup: null,
      webhook: { status: 'off', url: null, jql: null, id: null, error: null },
    } });
    fake.opts.connected = false;
    clearJiraCaches();
    expect((await call(rt, 'GET', '/app/rl/connection')).body.jira).toEqual({ status: 'not_connected', site: null, account: null, connectionId: null });

    const noKey = fakeR(params({ refoldApiKey: '' }));
    expect((await call(noKey, 'GET', '/app/rl/connection')).body).toMatchObject({ refold: { configured: false, error: null }, jira: { status: 'not_connected' } });
    const down = fakeR(params({ refoldBaseUrl: 'http://127.0.0.1:9' }));
    const d = await call(down, 'GET', '/app/rl/connection');
    expect(d.status).toBe(200);
    expect(d.body.refold.configured).toBe(true);
    expect(d.body.refold.error).toEqual(expect.any(String));
  });

  it('PUT /app/rl/setup saves kv jira.setup and returns the connection view; 400 on a bad value', async () => {
    const rt = fakeR(params());
    const r = await call(rt, 'PUT', '/app/rl/setup', { setup: 'per_project' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ linkedAccountId: ACCOUNT, setup: 'per_project', jira: { status: 'connected' } });
    expect(rt.kv.get('jira.setup')).toBe('per_project');
    expect(fake.configs.get(ACCOUNT)!.fields[JIRA_SETUP_FIELD_ID]).toBe('per_project');   // Refold's "Jira Setup"
    expect((await call(rt, 'GET', '/app/rl/connection')).body.setup).toBe('per_project');
    expect((await call(rt, 'PUT', '/app/rl/setup', { setup: 'single' })).body.setup).toBe('single');
    expect(fake.configs.get(ACCOUNT)!.fields[JIRA_SETUP_FIELD_ID]).toBe('one_space');
    await call(rt, 'PUT', '/app/rl/setup', { setup: 'per_project' });
    expect(await call(rt, 'PUT', '/app/rl/setup', { setup: 'both' })).toEqual({ status: 400, body: { errors: [{ errorCode: 'BAD_REQUEST', errorMessage: 'Bad Request: setup must be "single" or "per_project"', field: 'setup' }] } });
    expect((await call(rt, 'PUT', '/app/rl/setup')).status).toBe(400);
    expect(rt.kv.get('jira.setup')).toBe('per_project');
  });
});

describe('lifecycle', () => {
  it('onAppInstall upserts rl-<account id> once (udf rocketlane_account_id) and stores it; idempotent', async () => {
    const rt = fakeR(params({ refoldLinkedAccountId: '' }));
    const args = { context: { installation: { productAccountId: 77 } } };
    expect(await onAppInstall(rt.r, args)).toEqual({ linkedAccountId: 'rl-77', source: 'created', webhook: 'off' });
    expect(rt.kv.get('refold.linkedAccountId')).toBe('rl-77');
    expect(fake.linkedAccounts.get('rl-77')).toMatchObject({ udf: { rocketlane_account_id: '77' } });
    const upserts = () => fake.seen.filter((s) => s.method === 'PUT' && s.path === '/api/v2/public/linked-account');
    expect(upserts()).toHaveLength(1);
    expect(upserts()[0]!.body).toMatchObject({ account_id: 'rl-77', udf: { rocketlane_account_id: '77' } });
    expect(await onAppInstall(rt.r, args)).toEqual({ linkedAccountId: 'rl-77', source: 'kv', webhook: 'off' });
    expect(upserts()).toHaveLength(1);
    // The app then uses it.
    expect((await call(rt, 'GET', '/app/refold/applications', undefined, {})).body.linkedAccountId).toBe('rl-77');
  });

  it('without onAppInstall, the first call creates rl-<account id> in Refold and stores it; later calls do not', async () => {
    const rt = fakeR(params({ refoldLinkedAccountId: '' }));
    const ctxArgs = { installation: { productAccountId: 88 } };
    const upserts = () => fake.seen.filter((s) => s.method === 'PUT' && s.path === '/api/v2/public/linked-account');
    const first = await call(rt, 'GET', '/app/refold/applications', undefined, ctxArgs);
    expect(first.status).toBe(200);
    expect(first.body.linkedAccountId).toBe('rl-88');
    expect(fake.linkedAccounts.get('rl-88')).toMatchObject({ udf: { rocketlane_account_id: '88' } });
    expect(rt.kv.get('refold.linkedAccountId')).toBe('rl-88');
    expect(upserts()).toHaveLength(1);
    await call(rt, 'GET', '/app/refold/applications', undefined, ctxArgs);
    expect(upserts()).toHaveLength(1);
  });

  it('onAppInstall: the param wins (no upsert); problems are reported, never thrown', async () => {
    const withParam = fakeR(params());
    expect(await onAppInstall(withParam.r, { context: ctx('1') })).toEqual({ linkedAccountId: ACCOUNT, source: 'param', webhook: 'off' });
    expect(fake.seen).toHaveLength(0);
    const noCtx = fakeR(params({ refoldLinkedAccountId: '' }));
    expect(await onAppInstall(noCtx.r, {})).toMatchObject({ linkedAccountId: null, source: 'none' });
    const down = fakeR(params({ refoldLinkedAccountId: '', refoldBaseUrl: 'http://127.0.0.1:9' }));
    const res = await onAppInstall(down.r, { context: ctx('5') });
    expect(res).toMatchObject({ linkedAccountId: null, source: 'none', error: expect.any(String) });
    expect(down.kv.has('refold.linkedAccountId')).toBe(false);
    expect(JSON.stringify(res) + down.logs.join('\n')).not.toContain(KEY);
  });

  it('onAppUninstall clears the app kv keys', async () => {
    const rt = fakeR(params(), { 'refold.linkedAccountId': 'rl-1', 'jira.setup': 'single', 'jira.refold-jira-mapping-config': { configId: 'x' }, 'jira.refold-lookups': { v: 1 }, 'jira.jira-webhook': { ids: [1] }, other: 1 });
    const res = await onAppUninstall(rt.r, {});
    expect(res.cleared).toEqual(['refold.linkedAccountId', 'jira.setup', 'jira.refold-jira-mapping-config', 'jira.refold-lookups', 'jira.jira-webhook']);
    expect([...rt.kv.keys()]).toEqual(['other']);
  });
});

describe('dev route POST /app/rl-app/invoke', () => {
  let app: FastifyInstance;
  beforeEach(async () => { app = await testApp(); });
  afterEach(async () => { await app.close(); });
  const invoke = async (body: unknown) => {
    const r = await app.inject({ method: 'POST', url: '/app/rl-app/invoke', headers: { 'content-type': 'application/json' }, payload: JSON.stringify(body) });
    return { status: r.statusCode, body: JSON.parse(r.body) };
  };

  it('mock mode: runs jiraApi against the in-process mock, kv in the settings table', async () => {
    const apps = await invoke({ action: 'jiraApi', payload: { method: 'GET', path: '/app/refold/applications' } });
    expect(apps.status).toBe(200);
    expect(apps.body).toMatchObject({ status: 200, body: { mode: 'mock' } });
    const setup = await invoke({ action: 'jiraApi', payload: { method: 'PUT', path: '/app/rl/setup', body: { setup: 'single' } } });
    expect(setup.body).toMatchObject({ status: 200, body: { setup: 'single', refold: { configured: true } } });
    const { eq } = await import('drizzle-orm');
    const { schema } = await import('../src/db/client.js');
    const row = await app.db.query.settings.findFirst({ where: eq(schema.settings.key, 'rl-app:jira.setup') });
    expect(row?.value).toBe('single');
    expect(await invoke({ action: 'jiraApi', payload: { method: 'GET', path: '/nope' } })).toEqual({ status: 200, body: { status: 404, body: { errors: [{ errorCode: 'NOT_FOUND', errorMessage: 'Not Found: Resource not found for given ID' }] } } });
    expect((await invoke({ action: 'other' })).status).toBe(400);
  });

  it('mock mode: the project owner\'s work item is saved in this server\'s project field "Jira Work Item ID"', async () => {
    const jira = async (method: string, path: string, body?: unknown) => (await invoke({ action: 'jiraApi', payload: { method, path, ...(body !== undefined ? { body } : {}) } })).body;
    await jira('PUT', '/app/rl/setup', { setup: 'single' });
    const saved = await jira('POST', '/app/refold/jira/structure', { space_id: '10000', project: '10101', phase: 'stays_phase', task: '10104', subtask: 'dont_sync', project_item_mode: 'owner_decides' });
    expect(saved.body).toMatchObject({ valid: true, projectItem: { mode: 'owner_decides' } });
    const { schema } = await import('../src/db/client.js');
    const project = (await app.db.select().from(schema.projects))[0]!;
    const P = `/app/rl/project/work-item?rl_project=${project.id}`;
    expect((await jira('GET', P)).body).toMatchObject({ ownerPicks: true, linkedId: null, workTypeId: '10101' });
    expect((await jira('PUT', P, { id: '10052' })).body.linkedId).toBe('10052');
    const api = await app.inject({ method: 'GET', url: `/app/projects/${project.id}` });
    expect(JSON.stringify(api.json())).toContain('10052');
    expect((await jira('GET', P)).body.linkedId).toBe('10052');
    expect((await jira('PUT', P, { id: null })).body.linkedId).toBeNull();
    expect((await jira('GET', P)).body.linkedId).toBeNull();
  });

  it('live mode: the local Refold settings become the installation (linked account from the settings)', async () => {
    await app.inject({ method: 'PUT', url: '/app/refold/settings', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ mode: 'live', baseUrl: fake.base, apiKey: KEY, environment: 'test', linkedAccountId: ACCOUNT, linkedAccountName: 'Acme' }) });
    const r = await invoke({ action: 'jiraApi', payload: { method: 'GET', path: '/app/refold/jira/spaces' } });
    expect(r).toEqual({ status: 200, body: { status: 200, body: { data: FAKE_SPACES } } });
    const c = await invoke({ action: 'jiraApi', payload: { method: 'GET', path: '/app/rl/connection' } });
    expect(c.body.body).toMatchObject({ linkedAccountId: ACCOUNT, jira: { status: 'connected', connectionId: CONNECTION } });
    expect(JSON.stringify(c)).not.toContain(KEY);
  });
});

describe('bundle', () => {
  it('esbuild bundles src/rl-app without the database; it loads with require() in a fresh Node and exports its functions', () => {
    const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const out = path.resolve(serverRoot, '../../rocketlane-app/server-actions/lib/jira-server.cjs');
    execFileSync(process.execPath, [path.join(serverRoot, 'scripts/build-rl-app.mjs')], { cwd: serverRoot, stdio: 'pipe' });
    const text = fs.readFileSync(out, 'utf8');
    expect(text).not.toMatch(/@libsql|drizzle/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-app-'));
    try {
      const probe = `const l = require(${JSON.stringify(out)}); const w = require(${JSON.stringify(path.resolve(serverRoot, '../../rocketlane-app/server-actions/jira-api.js'))});
        console.log(JSON.stringify([typeof l.jiraApi, typeof l.onAppInstall, typeof l.onAppUninstall, Object.keys(w).sort()]));`;
      const res = execFileSync(process.execPath, ['-e', probe], { cwd: dir, encoding: 'utf8' });
      expect(JSON.parse(res)).toEqual(['function', 'function', 'function', ['jiraApi', 'onAppInstall', 'onAppUninstall']]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});
