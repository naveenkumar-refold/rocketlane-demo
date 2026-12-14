import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Mapping } from '@rl/shared';
import { testApp } from './helpers.js';
import { schema } from '../src/db/client.js';
import { FakeJiraProvider } from '../src/integrations/fake-jira/provider.js';
import * as store from '../src/integrations/fake-jira/store.js';
import { logEvent, registerRetryHandler, clearRetryHandlers } from '../src/integrations/fake-jira/logs.js';

let app: FastifyInstance;
let p: FakeJiraProvider;
beforeEach(async () => { app = await testApp(); p = app.provider as FakeJiraProvider; clearRetryHandlers(); });
afterEach(async () => { await app.close(); });

const bad = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e: any) { return e; } throw new Error('expected rejection'); };

describe('connection', () => {
  it('is null until connected, then connects the integration account', async () => {
    expect(await p.getConnection()).toBeNull();
    const c = await p.completeConnect('safwaan-rl-jira');
    expect(c).toMatchObject({ site: 'safwaan-rl-jira.atlassian.net', accountEmail: 'safwaan@refold.example', status: 'connected', permissionsOk: true, setup: null });
    expect((await p.listSites()).map((s) => s.id)).toEqual(['safwaan-rl-jira', 'safwaan-rl-dept-2']);
  });
  it('disconnect keeps the row (and mappings), reconnect resumes', async () => {
    await p.completeConnect('safwaan-rl-jira');
    await p.setSetup('single');
    await p.disconnect();
    expect((await p.getConnection())!.status).toBe('disconnected');
    expect((await p.getConnection())!.permissionsOk).toBe(false);
    const r = await p.reconnect();
    expect(r).toMatchObject({ status: 'connected', setup: 'single' });
  });
  it('refuses a different site unless confirmed; same site is fine', async () => {
    await p.completeConnect('safwaan-rl-jira');
    expect(await p.completeConnect('safwaan-rl-jira')).toMatchObject({ site: 'safwaan-rl-jira.atlassian.net' });
    const e = await bad(() => p.completeConnect('safwaan-rl-dept-2'));
    expect(e.statusCode).toBe(400);
    expect(e.field).toBe('siteId');
    expect((await p.getConnection())!.site).toBe('safwaan-rl-jira.atlassian.net');
    const c = await p.completeConnect('safwaan-rl-dept-2', { confirm: true });
    expect(c.site).toBe('safwaan-rl-dept-2.atlassian.net');
    expect((await p.listSpaces()).map((s) => s.key).sort()).toEqual(['OPS', 'SP2MON']);
  });
  it('lists spaces of the connected site with labels', async () => {
    await p.completeConnect('safwaan-rl-jira');
    const spaces = await p.listSpaces();
    expect(spaces.map((s) => s.key)).toEqual(['SCRUM', 'COM2', 'ACME', 'GLX', 'INI', 'HOO', 'UMB']);
    expect(spaces[0]).toMatchObject({ label: '[SCRUM] Hello RocketLane Jira Space', kind: 'company-managed', tier: 'Premium' });
  });
});

describe('metadata', () => {
  it('reads hierarchy and skips removed work types', async () => {
    const h = await p.getHierarchy('SCRUM');
    expect(h.levels).toEqual({ '2': ['Initiative'], '1': ['Epic', 'Customer Implementation'], '0': ['Story', 'Task', 'Bug'], '-1': ['Sub-task'] });
    expect((await p.getHierarchy('SP2MON')).levels).toEqual({ '0': ['Task', 'Request'], '-1': ['Subtask'] });
    await app.db.update(schema.fjWorkTypes).set({ removed: true }).where(eq(schema.fjWorkTypes.name, 'Bug'));
    expect((await p.getHierarchy('SCRUM')).levels['0']).toEqual(['Story', 'Task']);
  });
  it('lists fields incl. required Team on COM2 Story only', async () => {
    const story = await p.listFields('COM2', 'Story');
    expect(story.find((f) => f.id === 'summary')!.requiredOnCreate).toBe(true);
    expect(story.find((f) => f.name === 'Team')).toMatchObject({ requiredOnCreate: true, type: 'option', options: ['Backend', 'Platform', 'Data'] });
    expect((await p.listFields('COM2', 'Bug')).some((f) => f.name === 'Team')).toBe(false);
    expect(story.find((f) => f.id === 'key')!.readOnly).toBe(true);
  });
  it('statuses and priorities', async () => {
    expect((await p.listStatuses('SCRUM')).map((s) => s.name)).toEqual(['To Do', 'In Progress', 'In Review', 'Blocked', 'Done']);
    expect((await p.listStatuses('OPS')).map((s) => s.name)).toEqual(['To Do', 'In Progress', 'Done']);
    expect(await p.listPriorities()).toEqual(['Highest', 'High', 'Medium', 'Low', 'Lowest']);
  });
  it('searches within a space by key or summary, with a type filter', async () => {
    expect((await p.searchWorkItems('COM2', 'acme')).map((i) => i.key)).toEqual(['COM2-8']);
    expect((await p.searchWorkItems('COM2', '', ['Epic'])).map((i) => i.key)).toEqual(['COM2-8', 'COM2-14', 'COM2-21']);
    expect((await p.searchWorkItems('SCRUM', 'scrum-5')).map((i) => i.key)[0]).toBe('SCRUM-5');
    expect(await p.searchWorkItems('SCRUM', 'globex', ['Epic'])).toEqual([]);
    const sso = (await p.searchWorkItems('SCRUM', 'Configure SSO'))[0]!;
    expect(sso).toMatchObject({ key: 'SCRUM-55', assigneeEmail: 'priya.raman@refold.example', assigneeName: 'Priya Raman', parentKey: 'SCRUM-12', parentSummary: 'Acme onboarding' });
  });
});

describe('store', () => {
  it('creates items with sequential keys, enforces required fields', async () => {
    const e = await bad(() => store.createWorkItem(app.db, 'COM2', 'Story', { summary: 'x' }));
    expect(e).toMatchObject({ code: 'REQUIRED_FIELD', fieldName: 'Team' });
    const it = await store.createWorkItem(app.db, 'COM2', 'Story', { summary: 'x', fields: { customfield_10030: 'Data' }, assigneeEmail: 'sam.kumar@refold.example' });
    expect(it.key).toBe('COM2-24');
    expect((await store.createWorkItem(app.db, 'COM2', 'Bug', { summary: 'y' })).key).toBe('COM2-25');
    expect(it.assigneeAccountId).toBe('acc-sam');
    const log = await app.db.select().from(schema.fjChangelog);
    expect(log.some((l) => l.key === 'COM2-24' && l.source === 'integration')).toBe(true);
  });
  it('updates with changelog and transitions with a workflow check', async () => {
    await store.updateWorkItem(app.db, 'SCRUM-49', { summary: 'New title' }, 'jira');
    const cl = (await app.db.select().from(schema.fjChangelog)).filter((c) => c.key === 'SCRUM-49');
    expect(cl[0]).toMatchObject({ source: 'jira', changes: { summary: { from: 'SSO setup checklist', to: 'New title' } } });
    await store.transitionWorkItem(app.db, 'SCRUM-49', 'Done');
    expect((await store.getWorkItem(app.db, 'SCRUM-49'))!.resolved).not.toBeNull();
    const e = await bad(() => store.transitionWorkItem(app.db, 'SCRUM-49', 'To Do'));
    expect(e).toBeInstanceOf(store.NoTransitionPath);
    await expect(store.transitionWorkItem(app.db, 'SCRUM-49', 'Blocked')).rejects.toBeInstanceOf(store.NoTransitionPath);
    await store.transitionWorkItem(app.db, 'SCRUM-55', 'In Review');
    await store.transitionWorkItem(app.db, 'SCRUM-55', 'To Do');
  });
});

describe('default mappings', () => {
  it('setup 1: Project→Epic, phase stays, Task→Story, Subtask→Sub-task', async () => {
    await p.completeConnect('safwaan-rl-jira');
    await p.setSetup('single');
    const m = await p.defaultMapping('workspace', 'SCRUM');
    expect(m.structure).toEqual({ project: 'Epic', whichEpic: 'create', fixedEpicKey: null, phase: 'phase', task: 'Story', subtask: 'Sub-task' });
    expect(m.direction).toBe('both');
    const task = Object.fromEntries(m.fieldMaps.task!.map((r) => [r.rlField, [r.direction, r.jiraField]]));
    expect(task).toMatchObject({ taskName: ['both', 'summary'], description: ['rl2j', 'description'], status: ['both', 'status'], assignee: ['both', 'assignee'], dueDate: ['both', 'duedate'], startDate: ['rl2j', 'startdate'] });
    expect(m.fieldMaps.project!.map((r) => [r.rlField, r.direction])).toEqual([['projectName', 'both'], ['owner', 'both'], ['dueDate', 'both']]);
    expect(m.valueMaps['task:status']!.j2r).toEqual({ 'To Do': 'To do', 'In Progress': 'In progress', 'In Review': 'In progress', Blocked: 'Blocked', Done: 'Completed' });
    expect(m.valueMaps['task:priority']!.j2r.Highest).toBe('Critical');
    expect(m.rules.in.enabled).toBe(false);
    expect(m.rules.out.root.items).toHaveLength(2);
    expect((await p.saveWorkspaceMapping(m)).validation.ok).toBe(true);
  });
  it('setup 2: Project→space, Phase→Epic; team-managed uses Subtask', async () => {
    const m = await p.defaultMapping('project', 'ACME');
    expect(m.structure).toEqual({ project: 'space', phase: 'Epic', task: 'Story', subtask: 'Sub-task' });
    expect(m.fieldMaps.project).toBeUndefined();
    expect(m.fieldMaps.phase).toBeDefined();
    const tm = await p.defaultMapping('project', 'SP2MON');
    expect(tm.structure).toEqual({ project: 'space', phase: 'phase', task: 'Task', subtask: 'Subtask' });
    const tm1 = await p.defaultMapping('workspace', 'SP2MON');
    expect(tm1.structure.project).toBe('none');
  });
});

async function setup1(spaceKey = 'SCRUM') {
  await p.completeConnect('safwaan-rl-jira');
  await p.setSetup('single');
  return p.defaultMapping('workspace', spaceKey);
}
const errPaths = (v: { errors: Array<{ path: string }> }) => v.errors.map((e) => e.path);
const saveErr = async (m: Mapping) => bad(() => p.saveWorkspaceMapping(m));

describe('mapping validation', () => {
  it('rejects Project→Epic + Phase→Epic', async () => {
    const m = await setup1();
    m.structure.phase = 'Epic';
    const e = await saveErr(m);
    expect(e.statusCode).toBe(400);
    expect(e.field).toBe('structure.phase');
    expect(e.message).toMatch(/can't both be/);
  });
  it('rejects Task→Sub-task under Project→Epic', async () => {
    const m = await setup1();
    m.structure.task = 'Sub-task';
    expect((await saveErr(m)).field).toBe('structure.task');
  });
  it('rejects a work type that is not in the space', async () => {
    const m = await setup1('COM2');
    m.structure.project = 'Initiative';
    expect((await saveErr(m)).field).toBe('structure.project');
  });
  it('subtask must be level -1 or skip', async () => {
    const m = await setup1();
    m.structure.subtask = 'Bug';
    expect((await saveErr(m)).field).toBe('structure.subtask');
    m.structure.subtask = 'skip';
    delete m.fieldMaps.subtask;
    expect((await p.saveWorkspaceMapping(m)).validation.ok).toBe(true);
  });
  it('Initiative project needs Epic phase one level below; Project=Epic + phase Story is valid', async () => {
    const m = await setup1();
    m.structure = { project: 'Initiative', whichEpic: 'create', phase: 'Epic', task: 'Story', subtask: 'Sub-task' };
    m.fieldMaps.phase = (await p.defaultMapping('project', 'SCRUM')).fieldMaps.phase;
    expect((await p.saveWorkspaceMapping(m)).validation.ok).toBe(true);
    m.structure = { project: 'Epic', whichEpic: 'create', phase: 'Story', task: 'Sub-task', subtask: 'skip' };
    delete m.fieldMaps.subtask;
    // Epic → Story → Sub-task is a legal chain (each level exactly one below its parent)
    expect((await p.saveWorkspaceMapping(m)).validation.ok).toBe(true);
    m.structure = { project: 'Epic', whichEpic: 'create', phase: 'Story', task: 'Story', subtask: 'skip' };
    expect((await saveErr(m)).field).toBe('structure.task');
  });
  it('whichEpic required; fixed needs an existing key of that type', async () => {
    const m = await setup1('COM2');
    delete m.structure.whichEpic;
    expect((await saveErr(m)).field).toBe('structure.whichEpic');
    m.structure.whichEpic = 'fixed';
    expect((await saveErr(m)).field).toBe('structure.fixedEpicKey');
    m.structure.fixedEpicKey = 'COM2-999';
    expect((await saveErr(m)).field).toBe('structure.fixedEpicKey');
    m.structure.fixedEpicKey = 'COM2-9';        // a Story, not an Epic
    expect((await saveErr(m)).field).toBe('structure.fixedEpicKey');
    m.structure.fixedEpicKey = 'COM2-14';
    // Team is required on Story: map it with a default first
    m.fieldMaps.task!.push({ rlField: 'field:0', rlLabel: 'Team', direction: 'off', jiraField: 'customfield_10030', jiraLabel: 'Team', defaultValue: 'Backend' });
    const f = await app.db.insert(schema.fields).values({ id: 9001, objectType: 'TASK', type: 'SINGLE_CHOICE', label: 'Team', createdAt: 1, updatedAt: 1 }).returning();
    m.fieldMaps.task![m.fieldMaps.task!.length - 1]!.rlField = `field:${f[0]!.id}`;
    expect((await p.saveWorkspaceMapping(m)).mapping.structure.fixedEpicKey).toBe('COM2-14');
  });
  it('field direction must match a one-way mapping', async () => {
    const m = await setup1();
    m.direction = 'rl2j';
    const v = await (await import('../src/integrations/fake-jira/validation.js')).validateMapping(app.db, m);
    expect(v.ok).toBe(false);
    expect(errPaths(v)).toContain('fieldMaps.task[0].direction');       // 'both' on a one-way mapping
    for (const lv of ['project', 'task', 'subtask'] as const) {
      m.fieldMaps[lv] = m.fieldMaps[lv]!.map((r) => ({ ...r, direction: r.direction === 'j2rl' ? 'off' as const : 'rl2j' as const }));
    }
    expect((await p.saveWorkspaceMapping(m)).validation.ok).toBe(true);
  });
  it('read-only Jira fields only sync j2rl', async () => {
    const m = await setup1();
    m.fieldMaps.task!.push({ rlField: 'description', rlLabel: 'x', direction: 'both', jiraField: 'key', jiraLabel: 'Key' });
    const v = await (await import('../src/integrations/fake-jira/validation.js')).validateMapping(app.db, m);
    expect(errPaths(v)).toContain(`fieldMaps.task[${m.fieldMaps.task!.length - 1}].direction`);
    expect(v.errors.some((e) => /isn't compatible/.test(e.message))).toBe(true);
    const last = m.fieldMaps.task![m.fieldMaps.task!.length - 1]!;
    last.rlField = 'taskName'; last.jiraField = 'key'; last.direction = 'j2rl';
    m.fieldMaps.task = m.fieldMaps.task!.filter((r) => r !== last);
    m.fieldMaps.task!.push({ ...last, rlField: 'projectName', direction: 'j2rl' });
    const v2 = await (await import('../src/integrations/fake-jira/validation.js')).validateMapping(app.db, m);
    expect(v2.ok).toBe(true);
  });
  it('type compatibility', async () => {
    const m = await setup1();
    const validate = (await import('../src/integrations/fake-jira/validation.js')).validateMapping;
    m.fieldMaps.task![4] = { rlField: 'dueDate', rlLabel: 'Due date', direction: 'both', jiraField: 'customfield_10016', jiraLabel: 'Story points' };
    let v = await validate(app.db, m);
    expect(errPaths(v)).toEqual(['fieldMaps.task[4].jiraField']);
    m.fieldMaps.task![4] = { rlField: 'priority', rlLabel: 'Priority', direction: 'both', jiraField: 'priority', jiraLabel: 'Priority' };
    expect((await validate(app.db, m)).ok).toBe(true);
    m.fieldMaps.task![4] = { rlField: 'taskName', rlLabel: 'Name', direction: 'both', jiraField: 'labels', jiraLabel: 'Labels' };
    v = await validate(app.db, m);
    expect(v.errors.map((e) => e.message).join()).toMatch(/Jira → Rocketlane/);
    m.fieldMaps.task![4] = { rlField: 'nope', rlLabel: 'Nope', direction: 'both', jiraField: 'summary', jiraLabel: 'Summary' };
    expect(errPaths(await validate(app.db, m))).toContain('fieldMaps.task[4].rlField');
  });
  it('custom Rocketlane fields are typed from the fields table', async () => {
    const m = await setup1();
    const validate = (await import('../src/integrations/fake-jira/validation.js')).validateMapping;
    await app.db.insert(schema.fields).values({ id: 9100, objectType: 'TASK', type: 'NUMBER', label: 'Effort pts', createdAt: 1, updatedAt: 1 });
    m.fieldMaps.task!.push({ rlField: 'field:9100', rlLabel: 'Effort pts', direction: 'both', jiraField: 'customfield_10016', jiraLabel: 'Story point estimate' });
    expect((await validate(app.db, m)).ok).toBe(true);
  });
  it('COM2 Story without Team mapped is rejected, accepted once it has a default', async () => {
    const m = await setup1('COM2');
    const e = await saveErr(m);
    expect(e.field).toBe('fieldMaps.task');
    expect(e.message).toMatch(/"Team" is required/);
    await app.db.insert(schema.fields).values({ id: 9200, objectType: 'TASK', type: 'SINGLE_CHOICE', label: 'Team', createdAt: 1, updatedAt: 1 });
    m.fieldMaps.task!.push({ rlField: 'field:9200', rlLabel: 'Team', direction: 'rl2j', jiraField: 'customfield_10030', jiraLabel: 'Team' });
    expect((await p.saveWorkspaceMapping(m)).validation.ok).toBe(true);
  });
  it('a default value alone satisfies a required field', async () => {
    const m = await setup1('COM2');
    m.fieldMaps.task!.push({ rlField: 'priority', rlLabel: 'Team default', direction: 'off', jiraField: 'customfield_10030', jiraLabel: 'Team', defaultValue: 'Platform' });
    // priority(SINGLE_CHOICE) ↔ option field is compatible
    expect((await p.saveWorkspaceMapping(m)).validation.ok).toBe(true);
  });
  it('removed work type fails validation', async () => {
    const m = await setup1();
    await app.db.update(schema.fjWorkTypes).set({ removed: true }).where(eq(schema.fjWorkTypes.name, 'Story'));
    expect((await saveErr(m)).field).toBe('structure.task');
  });
});

describe('saving and locking', () => {
  it('round-trips workspace mapping and updates in place', async () => {
    const m = await setup1();
    const a = (await p.saveWorkspaceMapping(m)).mapping;
    expect(a.id).toBeGreaterThan(0);
    a.direction = 'both';
    a.rules.in.enabled = true;
    const b = (await p.saveWorkspaceMapping(a)).mapping;
    expect(b.id).toBe(a.id);
    expect((await p.getWorkspaceMapping())!.rules.in.enabled).toBe(true);
  });
  it('locks space and structure while a project is linked, but not field maps', async () => {
    const m = await setup1();
    const saved = (await p.saveWorkspaceMapping(m)).mapping;
    await app.db.insert(schema.jiraProjectLinks).values({ projectId: 500, mappingId: saved.id!, spaceKey: 'SCRUM', epicKey: null, epicMode: null, existingTasks: 'skip', status: 'linked', linkedAt: 1, lastSyncedAt: null });
    const s2 = structuredClone(saved);
    s2.structure.task = 'Task';
    expect((await bad(() => p.saveWorkspaceMapping(s2))).field).toBe('structure');
    const s3 = structuredClone(saved);
    s3.spaceKey = 'COM2';
    expect((await bad(() => p.saveWorkspaceMapping(s3))).field).toBe('spaceKey');
    const s4 = structuredClone(saved);
    s4.direction = 'both'; s4.rules.in.enabled = true;
    expect((await p.saveWorkspaceMapping(s4)).validation.ok).toBe(true);
  });
  it('project mappings (setup 2): saved per project, locked when linked, refused in setup 1', async () => {
    await p.completeConnect('safwaan-rl-jira');
    await p.setSetup('per_project');
    const m = await p.defaultMapping('project', 'ACME');
    const saved = (await p.saveProjectMapping(700, m)).mapping;
    expect(saved).toMatchObject({ scope: 'project', projectId: 700, spaceKey: 'ACME' });
    expect((await p.getProjectMapping(700))!.id).toBe(saved.id);
    expect(await p.getProjectMapping(701)).toBeNull();
    await app.db.insert(schema.jiraProjectLinks).values({ projectId: 700, mappingId: saved.id!, spaceKey: 'ACME', epicKey: null, epicMode: null, existingTasks: 'skip', status: 'linked', linkedAt: 1, lastSyncedAt: null });
    const next = structuredClone(saved);
    next.spaceKey = 'GLX';
    expect((await bad(() => p.saveProjectMapping(700, next))).field).toBe('spaceKey');
    await p.setSetup('single');
    expect((await bad(() => p.saveProjectMapping(701, m))).statusCode).toBe(400);
  });
});

describe('logs', () => {
  it('lists newest first with filter, errorCount, project name and cursor pagination', async () => {
    const t = Date.now();
    await app.db.insert(schema.projects).values({ id: 900, name: 'Acme Onboarding', ownerId: 1, statusValue: 1, createdAt: t, updatedAt: t } as any);
    for (let i = 0; i < 5; i++) await logEvent(app.db, { projectId: 900, event: `ok ${i}`, result: 'ok', at: t - 1000 * (10 - i) });
    await logEvent(app.db, { projectId: 900, event: 'bad', result: 'failed', guidance: 'Map Team', retryable: true, at: t - 500 });
    await logEvent(app.db, { event: 'skip', result: 'skipped', at: t - 100 });
    const all = await p.listLogs({ filter: 'all' });
    expect(all.items.map((l) => l.event)).toEqual(['skip', 'bad', 'ok 4', 'ok 3', 'ok 2', 'ok 1', 'ok 0']);
    expect(all.errorCount).toBe(1);
    expect(all.items[1]).toMatchObject({ projectName: 'Acme Onboarding', guidance: 'Map Team', retryable: true });
    expect(all.items[0]!.projectName).toBeNull();
    const errs = await p.listLogs({ filter: 'errors' });
    expect(errs.items.map((l) => l.event)).toEqual(['bad']);
    const p1 = await p.listLogs({ filter: 'all', limit: 3 });
    expect(p1.items).toHaveLength(3);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await p.listLogs({ filter: 'all', limit: 3, cursor: p1.nextCursor });
    const p3 = await p.listLogs({ filter: 'all', limit: 3, cursor: p2.nextCursor });
    expect([...p1.items, ...p2.items, ...p3.items].map((l) => l.event)).toEqual(all.items.map((l) => l.event));
    expect(p3.nextCursor).toBeNull();
  });
  it('purges rows older than 30 days on read', async () => {
    await logEvent(app.db, { event: 'ancient', result: 'failed', at: Date.now() - 31 * 86_400_000 });
    await logEvent(app.db, { event: 'recent', result: 'ok', at: Date.now() - 29 * 86_400_000 });
    const r = await p.listLogs({ filter: 'all' });
    expect(r.items.map((l) => l.event)).toEqual(['recent']);
    expect(r.errorCount).toBe(0);
  });
  it('retry: handler by payload.kind, no handler, and throwing handler', async () => {
    const id = await logEvent(app.db, { event: 'Create failed', result: 'failed', retryable: true, payload: { kind: 'create-item', taskId: 5 } });
    const none = await p.retryLog(id);
    expect(none).toMatchObject({ event: 'Nothing to retry', result: 'failed' });
    const row = await app.db.query.jiraSyncLogs.findFirst({ where: eq(schema.jiraSyncLogs.id, id) });
    expect(row!.retriedAt).not.toBeNull();

    const seen: unknown[] = [];
    registerRetryHandler('create-item', async ({ payload }) => { seen.push(payload.taskId); return { event: 'Created Story (SCRUM-62)', result: 'ok' }; });
    const ok = await p.retryLog(id);
    expect(seen).toEqual([5]);
    expect(ok).toMatchObject({ event: 'Created Story (SCRUM-62)', result: 'ok' });

    registerRetryHandler('create-item', async () => { throw new Error('still broken'); });
    const fail = await p.retryLog(id);
    expect(fail).toMatchObject({ result: 'failed', guidance: 'still broken', retryable: true });
    expect((await bad(() => p.retryLog(424242))).statusCode).toBe(404);
  });
});

describe('RPC route', () => {
  it('auto-creates a session and returns { result }', async () => {
    const r = await app.inject({ method: 'POST', url: '/app/jira/rpc/getConnection', payload: { args: [] } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ result: null });
    const cookie = r.cookies.find((c) => c.name === 'rl_session')!;
    expect(cookie).toBeTruthy();
    const c = await app.inject({ method: 'POST', url: '/app/jira/rpc/completeConnect', payload: { args: ['safwaan-rl-jira'] }, cookies: { rl_session: cookie.value } });
    expect(c.json().result.status).toBe('connected');
    const h = await app.inject({ method: 'POST', url: '/app/jira/rpc/getHierarchy', payload: { args: ['COM2'] } });
    expect(h.json().result.levels['1']).toEqual(['Epic']);
    const d = await app.inject({ method: 'POST', url: '/app/jira/rpc/listLogs', payload: { args: [{ filter: 'all' }] } });
    expect(d.json().result).toEqual({ items: [], errorCount: 0, nextCursor: null });
  });
  it('404 for unknown methods and onRocketlaneEvent; envelope for errors; linkProject now validates (was a 4a stub)', async () => {
    const u = await app.inject({ method: 'POST', url: '/app/jira/rpc/nope', payload: { args: [] } });
    expect(u.statusCode).toBe(404);
    expect(u.json().errors[0].errorCode).toBe('NOT_FOUND');
    expect((await app.inject({ method: 'POST', url: '/app/jira/rpc/onRocketlaneEvent', payload: { args: [{}] } })).statusCode).toBe(404);
    const e = await app.inject({ method: 'POST', url: '/app/jira/rpc/setSetup', payload: { args: ['single'] } });
    expect(e.statusCode).toBe(400);
    expect(e.json().errors[0].errorCode).toBe('BAD_REQUEST');
    const s = await app.inject({ method: 'POST', url: '/app/jira/rpc/linkProject', payload: { args: [1, { existingTasks: 'skip' }] } });
    expect(s.statusCode).toBe(400);   // unknown project (the 4a stub used to answer 501)
    const b = await app.inject({ method: 'POST', url: '/app/jira/rpc/getHierarchy', payload: { args: 'x' } });
    expect(b.statusCode).toBe(400);
  });
});

describe('contract additions', () => {
  it('validateMapping reports errors without saving', async () => {
    const app = await testApp();
    const p = app.provider;
    await p.completeConnect('safwaan-rl-jira');
    const m = await p.defaultMapping('workspace', 'SCRUM');
    m.structure.phase = 'Epic';
    const v = await p.validateMapping(m);
    expect(v.ok).toBe(false);
    expect(v.errors.some((e) => e.path === 'structure.phase')).toBe(true);
    expect(await p.getWorkspaceMapping()).toBeNull();
    await app.close();
  });
});
