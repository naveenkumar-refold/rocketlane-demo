import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '../src/db/client.js';
import { testApp } from './helpers.js';
import { clearSessionTokenCache } from '../src/refold/client.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { settleConfigPushes } from '../src/refold/jira-config.js';
import { pollRefoldJira } from '../src/refold/jira-poller.js';
import { updateTask, createTask } from '../src/domain/tasks.js';
import { ctxOf, logs, projectId, prov, settle, statusValue, taskByName } from './jira-sync-helpers.js';
import { ACCOUNT, CONNECTION, FIELD_IDS, KEY, START_FIELD, startFakeRefold, type FakeRefold } from './refold-fake-server.js';

let fake: FakeRefold;
let app: FastifyInstance;
beforeAll(async () => { fake = await startFakeRefold(); });
afterAll(async () => { await fake.close(); });
beforeEach(async () => { fake.reset(); clearJiraCaches(); clearSessionTokenCache(); app = await testApp(); });
afterEach(async () => { await settleConfigPushes(); await app.close(); });

const j = async (method: string, url: string, body?: unknown) => {
  const r = await app.inject({ method: method as any, url, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, payload: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : undefined };
};
const goLive = () => j('PUT', '/app/refold/settings', { mode: 'live', baseUrl: fake.base, apiKey: KEY, environment: 'test', linkedAccountId: ACCOUNT, linkedAccountName: 'Acme' });
const executes = (action?: string) => fake.seen.filter((r) => /\/actions\/[a-z_]+\/execute$/.test(r.path) && (!action || r.path.endsWith(`/${action}/execute`)));

describe('Advanced Jira through Refold actions (live mode, fake Refold server)', () => {
  it('connects, lists spaces, maps, links, creates, updates, transitions and takes inbound changes', async () => {
    expect((await goLive()).status).toBe(200);
    const p = prov(app);

    // ---- connection reflects the Refold Jira connection
    const conn = (await p.getConnection())!;
    expect(conn).toMatchObject({ site: 'acme-test.atlassian.net', status: 'connected', accountEmail: 'fake-admin@acme-test.example' });

    // ---- Jira metadata through actions
    fake.seen.length = 0;
    const spaces = await p.listSpaces();
    expect(spaces).toEqual([{ key: 'KAN', name: 'My PM Team', label: '[KAN] My PM Team', kind: 'team-managed', tier: 'Standard' }]);
    const lp = executes('list_projects')[0]!;
    expect(lp).toMatchObject({ method: 'POST', path: '/api/v2/integration-schema/jira/actions/list_projects/execute', body: {} });
    expect(lp.headers).toMatchObject({ 'x-api-key': KEY, linked_account_id: ACCOUNT, connection_id: CONNECTION });

    expect(await p.getHierarchy('KAN')).toEqual({ spaceKey: 'KAN', kind: 'team-managed', levels: { '1': ['Epic'], '0': ['Task'], '-1': ['Subtask'] } });
    expect(executes('get_project_issue_type_hierarchy')[0]!.body).toEqual({ projectId: '10001' });
    const fields = await p.listFields('KAN', 'Task');
    expect(executes('get_create_field_metadata')[0]!.body).toEqual({ projectIdOrKey: 'KAN', issueTypeId: '10002' });
    expect(fields.find((f) => f.id === 'summary')).toMatchObject({ type: 'string', requiredOnCreate: true });
    expect(fields.find((f) => f.id === 'priority')).toMatchObject({ type: 'priority', options: ['High', 'Medium', 'Low'] });
    expect(fields.find((f) => f.id === 'startdate')).toMatchObject({ name: 'Start date', type: 'date' });   // Jira's custom "Start date" field
    expect(fields.some((f) => f.id === 'project' || f.id === 'issuetype')).toBe(false);
    expect(await p.listStatuses('KAN')).toEqual([{ name: 'To Do', category: 'To Do' }, { name: 'In Progress', category: 'In Progress' }, { name: 'Done', category: 'Done' }]);
    expect(executes('get_project_statuses')[0]!.body).toEqual({ projectIdOrKey: 'KAN' });
    expect(await p.listPriorities()).toEqual(['High', 'Medium', 'Low']);
    expect(executes('httprequest')[0]!.body).toEqual({ method: 'GET', url_path: '/rest/api/3/priority' });

    // ---- save the workspace mapping (also mirrored to Refold's config)
    await p.setSetup('single');
    const m = await p.defaultMapping('workspace', 'KAN');
    m.structure = { project: 'none', phase: 'phase', task: 'Task', subtask: 'skip' };
    delete m.fieldMaps.project; delete m.fieldMaps.phase; delete m.fieldMaps.subtask; delete m.valueMaps['subtask:status'];
    m.valueMaps['task:status']!.r2j['Ready for engineering'] = 'In Progress';
    m.rules.out = { mode: 'all', root: { logic: 'and', items: [] } };
    m.rules.in = { enabled: true, mode: 'all', root: { logic: 'and', items: [] }, targetPhase: 'Engineering setup' };
    const saved = await p.saveWorkspaceMapping(m);
    expect(saved.validation).toEqual({ ok: true, errors: [] });
    await settleConfigPushes();
    expect(fake.configs.get(ACCOUNT)!.fields).toMatchObject({ [FIELD_IDS.setup_mode]: 'one_space', [FIELD_IDS.jira_space]: 'KAN' });

    // ---- link the project, then a new task creates a work item
    const pid = await projectId(app, 'Acme Onboarding');
    await p.linkProject(pid, { existingTasks: 'skip' });
    const ctx = await ctxOf(app);
    const phase = (await app.db.select().from(schema.phases)).find((x) => x.projectId === pid && x.name === 'Engineering setup')!;
    fake.seen.length = 0;
    await createTask(ctx, { taskName: 'Wire up SSO', project: { projectId: pid }, phase: { phaseId: phase.id }, dueDate: '2026-12-30' });
    await settle(app);
    const create = executes('create_issue')[0]!;
    expect(create.body).toMatchObject({ project_id: '10001', issuetype_id: '10002', summary: 'Wire up SSO', additionalFields: { duedate: '2026-12-30' } });
    expect(create.headers).toMatchObject({ 'x-api-key': KEY, linked_account_id: ACCOUNT, connection_id: CONNECTION });
    expect(fake.issues.get('KAN-1')!.summary).toBe('Wire up SSO');
    expect(executes('get_issue')[0]!.body).toEqual({ issueId: 'KAN-1' });
    const task = await taskByName(app, pid, 'Wire up SSO');
    expect(await p.listProjectObjectLinks(pid)).toMatchObject({ [`TASK:${task.id}`]: 'KAN-1' });
    const link = (await p.getObjectLink('TASK', task.id)).link!;
    expect(link).toMatchObject({ key: 'KAN-1', summary: 'Wire up SSO', status: 'To Do', url: 'https://acme-test.atlassian.net/browse/KAN-1' });

    // ---- update the task -> update_issue (only what changed, no write when nothing differs)
    fake.seen.length = 0;
    await updateTask(ctx, task.id, { taskName: 'Wire up SSO (v2)' });
    await settle(app);
    const upd = executes('update_issue');
    expect(upd).toHaveLength(1);
    expect(upd[0]!.body).toEqual({ issueId: 'KAN-1', summary: 'Wire up SSO (v2)' });
    expect(fake.issues.get('KAN-1')!.summary).toBe('Wire up SSO (v2)');

    // ---- status change -> available transitions, then the transition
    fake.seen.length = 0;
    await updateTask(ctx, task.id, { status: { value: await statusValue(app, 'Completed') } });
    await settle(app);
    expect(executes('get_available_transitions')[0]!.body).toEqual({ issueId: 'KAN-1' });
    expect(executes('transition_issue')[0]!.body).toEqual({ issueId: 'KAN-1', transition_id: '12' });
    expect(fake.issues.get('KAN-1')!.status).toBe('Done');

    // ---- inbound: a change made in Jira is polled, diffed against the mirror and applied to the task
    const issue = fake.issues.get('KAN-1')!;
    issue.summary = 'Wire up SSO (renamed in Jira)'; issue.updated = fake.stamp(500);
    fake.seen.length = 0;
    const polled = await pollRefoldJira(app.db, Date.now());
    expect(polled).toMatchObject({ polled: ['KAN'], changed: 1 });
    const search = executes('search_issues_jql')[0]!;
    expect(search.body.jql).toBe('project = "KAN" ORDER BY updated ASC');      // first pass of a space: all of its items
    await settle(app);
    expect((await taskByName(app, pid, 'Wire up SSO (renamed in Jira)')).id).toBe(task.id);
    // a second pass with nothing new changes nothing; later passes use the updated cursor
    fake.seen.length = 0;
    expect(await pollRefoldJira(app.db, Date.now() + 120_000)).toMatchObject({ changed: 0 });
    expect(executes('search_issues_jql')[0]!.body.jql).toMatch(/^project = "KAN" AND updated >= -\d+m ORDER BY updated ASC$/);

    // ---- sync log entries carry the Refold action
    const rows = await app.db.select().from(schema.jiraSyncLogs);
    const by = (re: RegExp) => rows.find((r) => re.test(r.event))!;
    expect((by(/^Created Task “Wire up SSO”/).payload as any).refoldAction).toBe('create_issue');
    expect((by(/^Updated KAN-1 from/).payload as any).refoldAction).toBe('update_issue');
    const surfaced = (await logs(app)).find((l) => /^Created Task/.test(l.event))!;
    expect(surfaced).toMatchObject({ refoldAction: 'create_issue', refoldStatus: 'ok' });
  });

  it('searches work items with JQL and reports Jira field errors as typed rejections', async () => {
    await goLive();
    const p = prov(app);
    fake.issues.set('KAN-9', { id: '9', key: 'KAN-9', summary: 'Existing thing', description: null, status: 'To Do', assignee: null, priority: 'High', labels: [], duedate: null, start: null, parent: null, type: 'Task', created: fake.stamp(1), updated: fake.stamp(1) });
    fake.seen.length = 0;
    const hits = await p.searchWorkItems('KAN', 'exist', ['Task']);
    expect(hits).toEqual([expect.objectContaining({ key: 'KAN-9', summary: 'Existing thing', type: 'Task', url: 'https://acme-test.atlassian.net/browse/KAN-9' })]);
    expect(executes('search_issues_jql')[0]!.body).toMatchObject({ jql: 'project = "KAN" AND issuetype in ("Task") AND (summary ~ "exist" OR key = "EXIST") ORDER BY key ASC' });

    const { RefoldJiraBackend } = await import('../src/refold/jira-backend.js');
    const { loadSettingsDb } = await import('../src/refold/settings.js');
    const backend = await RefoldJiraBackend.create(app.db, await loadSettingsDb(app.db));
    await expect(backend.createWorkItem('KAN', 'Task', { summary: '' })).rejects.toMatchObject({ code: 'REQUIRED_FIELD' });
    await expect(backend.createWorkItem('KAN', 'Nope', { summary: 'x' })).rejects.toMatchObject({ code: 'WORK_TYPE_MISSING' });
    fake.opts.failAction.create_issue = { http: 400, data: { errorMessages: [], errors: { customfield_1: 'Team is required' } } };
    await expect(backend.createWorkItem('KAN', 'Task', { summary: 'x' })).rejects.toMatchObject({ code: 'REQUIRED_FIELD', fieldName: 'customfield_1' });
    delete fake.opts.failAction.create_issue;
    const created = await backend.createWorkItem('KAN', 'Task', { summary: 'with a date', startDate: '2026-12-01', assigneeEmail: 'priya.raman@refold.example' });
    expect(executes('create_issue').at(-1)!.body).toMatchObject({ assignee_id: 'acc-priya', additionalFields: { [START_FIELD]: '2026-12-01' } });
    expect(executes('find_users')[0]!.body).toEqual({ query: 'priya.raman@refold.example' });
    expect(created).toMatchObject({ key: 'KAN-1', status: 'To Do', assigneeAccountId: 'acc-priya' });
    await expect(backend.transitionWorkItem('KAN-1', 'Nowhere')).rejects.toMatchObject({ code: 'NO_TRANSITION_PATH' });
  });

  it('priority is sent as an id on create and update; unknown parameters would be rejected by the fake like Refold does', async () => {
    await goLive();
    const { RefoldJiraBackend } = await import('../src/refold/jira-backend.js');
    const { loadSettingsDb } = await import('../src/refold/settings.js');
    const backend = await RefoldJiraBackend.create(app.db, await loadSettingsDb(app.db));
    await backend.createWorkItem('KAN', 'Task', { summary: 'p', priority: 'High', labels: ['a'] });
    expect(executes('create_issue')[0]!.body).toMatchObject({ priority_id: '1', labels: ['a'] });
    await backend.updateWorkItem('KAN-1', { priority: 'Low', dueDate: '2026-12-31' });
    expect(executes('update_issue')[0]!.body).toEqual({ issueId: 'KAN-1', fields: { priority: { id: '3' }, duedate: '2026-12-31' } });
    expect(fake.issues.get('KAN-1')!.priority).toBe('Low');
    const { JiraActions } = await import('../src/refold/jira-actions.js');
    const { LiveRefoldClient } = await import('../src/refold/client.js');
    const raw = new JiraActions(new LiveRefoldClient({ baseUrl: fake.base, apiKey: KEY }), ACCOUNT);
    await expect(raw.run('get_issue', { issueIdOrKey: 'KAN-1' })).rejects.toMatchObject({ refoldCode: 'REFOLD_BAD_REQUEST' });
  });

  it('the Refold backend is only used in live mode (mock mode keeps the fake Jira)', async () => {
    const { jiraBackend } = await import('../src/integrations/fake-jira/backend.js');
    expect((await jiraBackend(app.db)).kind).toBe('fake');
    await goLive();
    expect((await jiraBackend(app.db)).kind).toBe('refold');
    await j('PUT', '/app/refold/settings', { mode: 'mock', environment: 'test', apiKey: '' });
    expect((await jiraBackend(app.db)).kind).toBe('fake');
  });
});
