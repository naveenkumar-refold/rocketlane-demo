import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '../src/db/client.js';
import { testApp } from './helpers.js';
import { createTask, getTask, updateTask, moveTaskToPhase, deleteTaskCascade } from '../src/domain/tasks.js';
import { updatePhase } from '../src/domain/phases.js';
import {
  connectSetup1, connectSetup2, ctxOf, itemsIn, logs, phaseByName, projectId, prov, settle, statusValue, taskByName, store,
} from './jira-sync-helpers.js';

let app: FastifyInstance;
beforeEach(async () => { app = await testApp(); });
afterEach(async () => { await app.close(); });

const admin = (method: 'POST' | 'GET', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { 'x-admin-token': app.config.adminToken, ...(payload === undefined ? {} : { 'content-type': 'application/json' }) }, payload: payload === undefined ? undefined : JSON.stringify(payload) });
const bad = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e: any) { return e; } throw new Error('expected rejection'); };

describe('UC3: link an existing Epic (setup 1)', () => {
  it('uses the chosen Epic, creates nothing at project level, and does not rename it', async () => {
    await connectSetup1(app, (m) => { m.structure.whichEpic = 'link'; });
    const pid = await projectId(app, 'Acme Onboarding');
    const pre = await prov(app).previewProjectLink(pid);
    expect(pre.epicChoice).toEqual({ allowed: ['link'], default: 'link' });
    expect((await bad(() => prov(app).linkProject(pid, { existingTasks: 'skip' }))).message).toMatch(/Pick the existing/);
    expect((await bad(() => prov(app).linkProject(pid, { existingTasks: 'skip', existingEpicKey: 'SCRUM-49' }))).message).toMatch(/is a Story/);
    const epicsBefore = await itemsIn(app, 'SCRUM', 'Epic');
    const link = await prov(app).linkProject(pid, { existingTasks: 'create', existingEpicKey: 'SCRUM-12' });
    await settle(app);
    expect(link.epicKey).toBe('SCRUM-12');
    expect(await itemsIn(app, 'SCRUM', 'Epic')).toHaveLength(epicsBefore.length);
    expect((await itemsIn(app, 'SCRUM', 'Story')).filter((s) => s.parentKey === 'SCRUM-12' && s.summary === 'Configure SSO')).toHaveLength(1);
    await app.db.update(schema.projects).set({ name: 'Renamed' }).where(eq(schema.projects.id, pid));
    const { updateProject } = await import('../src/domain/projects.js');
    await updateProject(await ctxOf(app), pid, { projectName: 'Acme again' });
    await settle(app);
    expect((await store.getWorkItem(app.db, 'SCRUM-12'))!.summary).toBe('Acme onboarding');
  });
});

describe('UC4: one Epic for all projects', () => {
  it('puts every linked project under the fixed Epic', async () => {
    await connectSetup1(app, (m) => { m.structure.whichEpic = 'fixed'; m.structure.fixedEpicKey = 'SCRUM-12'; m.rules.out = { mode: 'all', root: { logic: 'and', items: [] } }; });
    const a = await projectId(app, 'Acme Onboarding'), g = await projectId(app, 'Globex Rollout');
    expect((await prov(app).previewProjectLink(a)).summaryLine).toMatch(/puts its work under the Epic SCRUM-12 'Acme onboarding'/);
    await prov(app).linkProject(a, { existingTasks: 'skip' });
    await prov(app).linkProject(g, { existingTasks: 'skip' });
    const ctx = await ctxOf(app);
    for (const [pid, name] of [[a, 'T-a'], [g, 'T-g']] as const) await createTask(ctx, { taskName: name, project: { projectId: pid } });
    await settle(app);
    const stories = await itemsIn(app, 'SCRUM', 'Story');
    expect(stories.find((s) => s.summary === 'T-a')!.parentKey).toBe('SCRUM-12');
    expect(stories.find((s) => s.summary === 'T-g')!.parentKey).toBe('SCRUM-12');
  });
});

describe('UC5: each project its own space, phases as Epics', () => {
  const setup = async () => {
    const pid = await projectId(app, 'Globex Rollout');
    await connectSetup2(app, pid, (m) => { m.rules.out = { mode: 'all', root: { logic: 'and', items: [] } }; });
    return pid;
  };
  it('previews, links, creates phase Epics and tasks under them', async () => {
    const pid = await setup();
    const pre = await prov(app).previewProjectLink(pid);
    expect(pre.summaryLine).toBe('Links to GLX, creates an Epic for each phase. Its 14 existing tasks will be created as work items if they meet sync rules.');
    expect(pre).toMatchObject({ canLink: true, setup: 'per_project', existingTaskCount: 14, epicChoice: null });
    const link = await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    expect(link).toMatchObject({ spaceKey: 'GLX', epicKey: null });
    const epics = await itemsIn(app, 'GLX', 'Epic');
    expect(epics.map((e) => e.summary).sort()).toEqual(['Configuration', 'Discovery', 'Go-live', 'Integration build']);
    const sso = await taskByName(app, pid, 'Configure SSO');
    const cfg = epics.find((e) => e.summary === 'Configuration')!;
    const ssoItem = (await prov(app).getObjectLink('TASK', sso.id)).link!;
    expect(ssoItem).toMatchObject({ type: 'Story', parentKey: cfg.key, parentSummary: 'Configuration' });
    const phase = await phaseByName(app, pid, 'Configuration');
    expect((await prov(app).getObjectLink('PHASE', phase.id))).toMatchObject({ levelMapped: true, mappedType: 'Epic', projectLinked: true, link: { key: cfg.key } });
    const sub = await taskByName(app, pid, 'Collect IdP metadata');
    expect((await prov(app).getObjectLink('SUBTASK', sub.id)).link).toMatchObject({ type: 'Sub-task', parentKey: ssoItem.key });

    // move task: Story re-parents
    const integ = epics.find((e) => e.summary === 'Integration build')!;
    const ip = await phaseByName(app, pid, 'Integration build');
    await moveTaskToPhase(await ctxOf(app), sso.id, { phase: { phaseId: ip.id } });
    await settle(app);
    expect((await store.getWorkItem(app.db, ssoItem.key))!.parentKey).toBe(integ.key);
    // rename phase renames Epic
    await updatePhase(await ctxOf(app), ip.id, { phaseName: 'Build' });
    await settle(app);
    expect((await store.getWorkItem(app.db, integ.key))!.summary).toBe('Build');
    // structure is locked while linked, field mapping is not
    const m = (await prov(app).getProjectMapping(pid))!;
    const locked = { ...m, structure: { ...m.structure, task: 'Task' } };
    expect((await bad(() => prov(app).saveProjectMapping(pid, locked))).message).toMatch(/locked/);
    m.direction = 'both';
    await prov(app).saveProjectMapping(pid, { ...m, rules: { ...m.rules, out: { mode: 'none', root: { logic: 'and', items: [] } } } });
    // a new phase gets an Epic
    const { createPhase } = await import('../src/domain/phases.js');
    await createPhase(await ctxOf(app), { phaseName: 'Hypercare', startDate: '2027-03-01', dueDate: '2027-03-10', project: { projectId: pid } });
    await settle(app);
    expect((await itemsIn(app, 'GLX', 'Epic')).map((e) => e.summary)).toContain('Hypercare');
  });

  it('different projects can use different spaces', async () => {
    const g = await setup();
    const a = await projectId(app, 'Acme Onboarding');
    const m = await prov(app).defaultMapping('project', 'ACME');
    m.rules.out = { mode: 'none', root: { logic: 'and', items: [] } };
    await prov(app).saveProjectMapping(a, m);
    await prov(app).linkProject(g, { existingTasks: 'skip' });
    await prov(app).linkProject(a, { existingTasks: 'skip' });
    expect((await prov(app).getProjectLink(a))!.spaceKey).toBe('ACME');
    expect((await prov(app).getProjectLink(g))!.spaceKey).toBe('GLX');
  });
});

describe('UC6: Jira -> Rocketlane rule', () => {
  it('creates a Rocketlane task from a labelled Jira item and brings Key into a mapped field', async () => {
    const keyField = (await app.db.select().from(schema.fields)).find((f) => f.label === 'Jira key')!;
    await connectSetup1(app, (m) => {
      m.rules.in = { enabled: true, mode: 'cond', root: { logic: 'and', items: [{ field: 'labels', op: 'contains', value: 'customer-visible' }] }, targetPhase: 'Engineering setup' };
      m.fieldMaps.task!.push({ rlField: `field:${keyField.id}`, rlLabel: 'Jira key', direction: 'j2rl', jiraField: 'key', jiraLabel: 'Key' });
    });
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await prov(app).linkProject(pid, { existingTasks: 'skip' });
    await settle(app);
    const before = (await app.db.select().from(schema.tasks).where(eq(schema.tasks.projectId, pid))).length;
    const r1 = await admin('POST', '/__admin/jira/items', { space: 'SCRUM', type: 'Story', summary: 'No label', parentKey: link.epicKey });
    expect(r1.statusCode).toBe(200);
    const r2 = await admin('POST', '/__admin/jira/items', { space: 'SCRUM', type: 'Bug', summary: 'Customer sees a 500', labels: ['customer-visible'], parentKey: link.epicKey, assigneeEmail: 'priya.raman@refold.example', dueDate: '2027-01-05' });
    const key = r2.json().key;
    const r3 = await admin('POST', '/__admin/jira/items', { space: 'SCRUM', type: 'Story', summary: 'Elsewhere', labels: ['customer-visible'] });
    expect(r3.statusCode).toBe(200);
    const sync = await admin('POST', '/__admin/jira/sync-now');
    expect(sync.json().ok).toBe(true);
    const tasks = await app.db.select().from(schema.tasks).where(eq(schema.tasks.projectId, pid));
    expect(tasks.length).toBe(before + 1);
    const t = tasks.find((x) => x.name === 'Customer sees a 500')!;
    const api = await getTask(app.db, t.id);
    expect(api.phase.phaseName).toBe('Engineering setup');
    expect(api.assignees.members[0].emailId).toBe('priya.raman@refold.example');
    expect(api.dueDate).toBe('2027-01-05');
    expect(api.fields.find((f: any) => f.fieldId === keyField.id).fieldValue).toBe(key);
    expect((await prov(app).getObjectLink('TASK', t.id)).link).toMatchObject({ key });
    expect((await app.db.select().from(schema.jiraItemLinks)).find((l) => l.jiraKey === key)!.source).toBe('inbound');
    const l = await logs(app);
    expect(l.some((x) => x.event === `Created task “Customer sees a 500” from ${key}`)).toBe(true);
    expect(l.some((x) => x.result === 'skipped' && x.event.includes('isn’t under the Epic of a linked project'))).toBe(true);
    // keeps syncing, and nothing bounced back out
    const cl0 = (await app.db.select().from(schema.fjChangelog)).length;
    await updateTask(await ctxOf(app), t.id, { dueDate: '2027-01-09' });
    await settle(app);
    expect((await store.getWorkItem(app.db, key))!.dueDate).toBe('2027-01-09');
    expect((await app.db.select().from(schema.fjChangelog)).length).toBeGreaterThan(cl0);
  });
});

describe('UC7 / UC8: manual create and link', () => {
  const linked = async () => {
    await connectSetup1(app, (m) => { m.rules.out = { mode: 'none', root: { logic: 'and', items: [] } }; });
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    return { pid, epic: link.epicKey! };
  };
  it('pre-fills the create dialog from the mapping and creates + links', async () => {
    const { pid, epic } = await linked();
    const t = await taskByName(app, pid, 'Customer training');
    const pre = await prov(app).prepareCreate('TASK', t.id);
    expect(pre).toMatchObject({
      spaceKey: 'SCRUM', spaceLabel: '[SCRUM] Hello RocketLane Jira Space', workType: 'Story', parent: { key: epic, type: 'Epic', summary: 'Acme Onboarding' },
      summary: 'Customer training', assigneeEmail: 'sam.kumar@refold.example', dueDate: '2027-01-27',
    });
    expect(pre.workTypeOptions).toEqual(['Story', 'Task', 'Bug']);
    expect((await bad(() => prov(app).createWorkItem('TASK', t.id, { workType: 'Epic', summary: 'x' }))).message).toMatch(/different hierarchy level/);
    const st = await prov(app).createWorkItem('TASK', t.id, { workType: 'Bug', summary: 'Customer training (bug)', dueDate: '2027-01-28' });
    expect(st).toMatchObject({ projectLinked: true, levelMapped: true, link: { type: 'Bug', summary: 'Customer training (bug)', parentKey: epic, assigneeEmail: 'sam.kumar@refold.example' } });
    expect((await store.getWorkItem(app.db, st.link!.key))!.dueDate).toBe('2027-01-28');
    expect((await app.db.select().from(schema.jiraItemLinks)).find((l) => l.rlId === t.id)!.source).toBe('manual');
    expect((await bad(() => prov(app).prepareCreate('TASK', t.id))).message).toMatch(/already linked/);
    // fields sync from now on
    await updateTask(await ctxOf(app), t.id, { dueDate: '2027-02-01' });
    await settle(app);
    expect((await store.getWorkItem(app.db, st.link!.key))!.dueDate).toBe('2027-02-01');
    expect((await logs(app)).some((x) => x.event.startsWith('Created Bug “Customer training (bug)”'))).toBe(true);
  });
  it('links an existing work item; wrong space, wrong type and double links are refused', async () => {
    const { pid } = await linked();
    const t = await taskByName(app, pid, 'User acceptance testing');
    const other = await taskByName(app, pid, 'Go-live checklist');
    expect((await bad(() => prov(app).linkWorkItem('TASK', t.id, 'COM2-9'))).message).toMatch(/in COM2, but this project is mapped to SCRUM/);
    expect((await bad(() => prov(app).linkWorkItem('TASK', t.id, 'SCRUM-12'))).message).toMatch(/Epic, which doesn’t match/);
    expect((await bad(() => prov(app).linkWorkItem('TASK', t.id, 'NOPE-1'))).statusCode).toBe(400);
    const s = await prov(app).linkWorkItem('TASK', t.id, 'scrum-61');
    expect(s.link).toMatchObject({ key: 'SCRUM-61', type: 'Bug' });
    expect((await bad(() => prov(app).linkWorkItem('TASK', other.id, 'SCRUM-61'))).message).toMatch(/already linked/);
    expect((await bad(() => prov(app).linkWorkItem('TASK', t.id, 'SCRUM-49'))).message).toMatch(/already linked to SCRUM-61/);
    expect((await prov(app).searchWorkItems('SCRUM', 'SSO login', ['Story', 'Task', 'Bug'])).map((i) => i.key)).toEqual(['SCRUM-61']);
  });
  it('phases link only when mapped, subtasks use the subtask type', async () => {
    const pid = await projectId(app, 'Globex Rollout');
    await connectSetup2(app, pid, (m) => { m.rules.out = { mode: 'none', root: { logic: 'and', items: [] } }; });
    await prov(app).linkProject(pid, { existingTasks: 'skip' });
    await settle(app);
    const ph = await phaseByName(app, pid, 'Discovery');
    const first = await prov(app).getObjectLink('PHASE', ph.id);
    expect(first.link).toMatchObject({ type: 'Epic', summary: 'Discovery' });
    await prov(app).unlinkObject('PHASE', ph.id);
    expect((await prov(app).getObjectLink('PHASE', ph.id)).link).toBeNull();
    expect((await bad(() => prov(app).linkWorkItem('PHASE', ph.id, 'GLX-999'))).message).toMatch(/doesn’t exist/);
    const sub = await taskByName(app, pid, 'Collect IdP metadata');
    expect((await bad(() => prov(app).createWorkItem('SUBTASK', sub.id, { workType: 'Sub-task', summary: 'x' }))).message).toMatch(/parent task/);
    const sso = await taskByName(app, pid, 'Configure SSO');
    await prov(app).createWorkItem('TASK', sso.id, { workType: 'Story', summary: 'Configure SSO' });
    const ss = await prov(app).createWorkItem('SUBTASK', sub.id, { workType: 'Sub-task', summary: 'Collect IdP metadata' });
    expect(ss.link).toMatchObject({ type: 'Sub-task' });
    // phases that stay phases have no work item
  });
  it('a phase that stays a phase is not mapped', async () => {
    const { pid } = await linked();
    const ph = await phaseByName(app, pid, 'Kickoff');
    expect(await prov(app).getObjectLink('PHASE', ph.id)).toMatchObject({ levelMapped: false, mappedType: null, projectLinked: true, link: null });
    expect((await bad(() => prov(app).prepareCreate('PHASE', ph.id))).message).toMatch(/stay phases/);
  });
});

describe('UC9: existing tasks', () => {
  it('"skip" creates nothing at link time but evaluates later changes', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'skip' });
    await settle(app);
    expect(await itemsIn(app, 'SCRUM', 'Story').then((r) => r.filter((x) => x.summary === 'Configure SSO'))).toHaveLength(0);
    expect((await logs(app)).some((x) => /work items for Acme/.test(x.event))).toBe(false);
    const t = await taskByName(app, pid, 'Configure SSO');
    await updateTask(await ctxOf(app), t.id, { taskName: 'Configure SSO (SAML)' });
    await settle(app);
    expect((await itemsIn(app, 'SCRUM', 'Story')).some((s) => s.summary === 'Configure SSO (SAML)')).toBe(true);
  });
});

describe('UC10 / UC11: relink and unlink', () => {
  it('refuses a second link, unlinks (nothing deleted in Jira), and relinks with a new structure', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    expect((await prov(app).previewProjectLink(pid))).toMatchObject({ canLink: false, reason: 'This project is already linked to Jira' });
    expect((await bad(() => prov(app).linkProject(pid, { existingTasks: 'skip' }))).message).toMatch(/already linked/);
    const m = (await prov(app).getWorkspaceMapping())!;
    expect((await bad(() => prov(app).saveWorkspaceMapping({ ...m, structure: { ...m.structure, task: 'Task' } }))).message).toMatch(/locked/);
    const jiraBefore = (await itemsIn(app, 'SCRUM')).length;
    await prov(app).unlinkProject(pid);
    expect(await prov(app).getProjectLink(pid)).toBeNull();
    expect((await itemsIn(app, 'SCRUM')).length).toBe(jiraBefore);
    expect(await prov(app).listProjectObjectLinks(pid)).toEqual({});
    expect((await logs(app)).some((x) => x.event === 'Unlinked project “Acme Onboarding” from SCRUM. Nothing was deleted in Jira')).toBe(true);
    // changes no longer sync
    const t = await taskByName(app, pid, 'Configure SSO');
    await updateTask(await ctxOf(app), t.id, { taskName: 'Configure SSO v2' });
    await settle(app);
    expect((await itemsIn(app, 'SCRUM', 'Story')).some((s) => s.summary === 'Configure SSO v2')).toBe(false);
    // relink with a new structure: tasks become Tasks
    await prov(app).saveWorkspaceMapping({ ...m, structure: { ...m.structure, task: 'Task' } });
    const l2 = await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    expect(l2.epicKey).not.toBe(link.epicKey);
    const tasks = (await itemsIn(app, 'SCRUM', 'Task')).filter((x) => x.parentKey === l2.epicKey);
    expect(tasks.map((x) => x.summary)).toContain('Configure SSO v2');
  });
  it('unlinks tasks, subtasks, phases and the project Epic individually', async () => {
    const pid = await projectId(app, 'Globex Rollout');
    await connectSetup2(app, pid, (m) => { m.rules.out = { mode: 'all', root: { logic: 'and', items: [] } }; });
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const sso = await taskByName(app, pid, 'Configure SSO');
    const sub = await taskByName(app, pid, 'Collect IdP metadata');
    const ph = await phaseByName(app, pid, 'Configuration');
    const n = (await itemsIn(app, 'GLX')).length;
    for (const [t, id] of [['SUBTASK', sub.id], ['TASK', sso.id], ['PHASE', ph.id]] as const) {
      const before = (await prov(app).getObjectLink(t, id)).link!.key;
      await prov(app).unlinkObject(t, id);
      expect((await prov(app).getObjectLink(t, id)).link).toBeNull();
      expect(await store.getWorkItem(app.db, before)).toBeDefined();
    }
    expect((await itemsIn(app, 'GLX')).length).toBe(n);
    expect((await bad(() => prov(app).unlinkObject('TASK', sso.id))).message).toMatch(/isn’t linked/);
    expect((await logs(app)).some((x) => /^Unlinked task “Configure SSO” from GLX-\d+\. Nothing was deleted in Jira$/.test(x.event))).toBe(true);
    // epic level (setup 1)
  });
  it('unlinks the project-level Epic only', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await prov(app).linkProject(pid, { existingTasks: 'skip' });
    await prov(app).unlinkObject('PROJECT', pid);
    expect((await prov(app).getProjectLink(pid))!.epicKey).toBeNull();
    expect(await store.getWorkItem(app.db, link.epicKey!)).toBeDefined();
  });
  it('deleting a Rocketlane task keeps the Jira item and drops the link', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const t = await taskByName(app, pid, 'Security review');
    const key = (await prov(app).getObjectLink('TASK', t.id)).link!.key;
    await deleteTaskCascade(await ctxOf(app), t.id);
    await settle(app);
    expect(await store.getWorkItem(app.db, key)).toBeDefined();
    expect((await app.db.select().from(schema.jiraItemLinks)).some((l) => l.jiraKey === key)).toBe(false);
    expect((await logs(app)).some((x) => x.event.includes('Security review') && x.event.includes('was deleted in Rocketlane'))).toBe(true);
  });
});

describe('UC12: connection problems', () => {
  it('disconnect pauses outbound and inbound; reconnect resumes', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const t = await taskByName(app, pid, 'Provision sandbox environment');
    const key = (await prov(app).getObjectLink('TASK', t.id)).link!.key;
    await prov(app).disconnect();
    expect((await prov(app).getProjectLink(pid))!.status).toBe('paused');
    await updateTask(await ctxOf(app), t.id, { dueDate: '2027-03-01' });
    await settle(app);
    expect((await store.getWorkItem(app.db, key))!.dueDate).not.toBe('2027-03-01');
    const skipped = (await logs(app)).filter((x) => x.result === 'skipped' && x.guidance === 'Reconnect Jira');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.event).toMatch(/Provision sandbox environment/);
    // Jira-side change while disconnected is not applied either
    await admin('POST', `/__admin/jira/items/${key}`, { summary: 'Jira side rename' });
    await settle(app);
    expect((await getTask(app.db, t.id)).taskName).toBe('Provision sandbox environment');
    await prov(app).reconnect();
    expect((await prov(app).getProjectLink(pid))!.status).toBe('linked');
    await updateTask(await ctxOf(app), t.id, { dueDate: '2027-03-02' });
    await settle(app);
    expect((await store.getWorkItem(app.db, key))!.dueDate).toBe('2027-03-02');
    await admin('POST', `/__admin/jira/items/${key}`, { dueDate: '2027-03-05' });
    await settle(app);
    expect((await getTask(app.db, t.id)).dueDate).toBe('2027-03-05');
  });
  it('a token error pauses sync the same way, and link preview says why', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'skip' });
    expect((await admin('POST', '/__admin/jira/token-error')).statusCode).toBe(200);
    expect((await prov(app).getConnection())!.status).toBe('token_error');
    const g = await projectId(app, 'Globex Rollout');
    expect(await prov(app).previewProjectLink(g)).toMatchObject({ canLink: false, reason: "Jira isn't connected" });
    const t = await taskByName(app, pid, 'Security review');
    await updateTask(await ctxOf(app), t.id, { taskName: 'Security review 2' });
    await settle(app);
    expect((await logs(app)).some((x) => x.result === 'skipped' && x.guidance === 'Reconnect Jira' && /needs to be reconnected/.test(x.event))).toBe(true);
    expect((await admin('POST', '/__admin/jira/items/NOPE-1', {})).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/__admin/jira/token-error' })).statusCode).toBe(401);
  });
  it('previewProjectLink explains why not', async () => {
    const pid = await projectId(app, 'Acme Onboarding');
    expect(await prov(app).previewProjectLink(pid)).toMatchObject({ canLink: false, reason: "Jira isn't connected" });
    await prov(app).completeConnect('safwaan-rl-jira');
    await prov(app).setSetup('per_project');
    expect(await prov(app).previewProjectLink(pid)).toMatchObject({ canLink: false, reason: expect.stringMatching(/Set up Jira first/) });
    await prov(app).setSetup('single');
    expect(await prov(app).previewProjectLink(pid)).toMatchObject({ canLink: false, reason: expect.stringMatching(/workspace mapping/) });
  });
});

describe('UC13: failures and how they surface', () => {
  it('an unmatched RL status is logged and the Jira status is left alone', async () => {
    await connectSetup1(app, (m) => { delete m.valueMaps['task:status']!.r2j['Ready for engineering']; });
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const l = await logs(app);
    expect(l.some((x) => x.result === 'skipped' && x.event === 'Status of “Provision sandbox environment” not synced: “Ready for engineering” has no match in the status value mapping')).toBe(true);
    const key = (await prov(app).getObjectLink('TASK', (await taskByName(app, pid, 'Provision sandbox environment')).id)).link!.key;
    expect((await store.getWorkItem(app.db, key))!.status).toBe('To Do');
  });
  it('an unmatched Jira status leaves the RL task alone and logs it', async () => {
    await connectSetup1(app, (m) => { delete m.valueMaps['task:status']!.j2r['In Review']; });
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const t = await taskByName(app, pid, 'Security review');
    const key = (await prov(app).getObjectLink('TASK', t.id)).link!.key;
    await admin('POST', `/__admin/jira/items/${key}`, { status: 'In Review' });
    await settle(app);
    expect((await getTask(app.db, t.id)).status.label).toBe('To do');
    expect((await logs(app)).some((x) => x.result === 'skipped' && /Jira status “In Review” has no match/.test(x.event))).toBe(true);
  });
  it('a status with no path in the Jira workflow is skipped and logged', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const t = await taskByName(app, pid, 'Security review');
    const key = (await prov(app).getObjectLink('TASK', t.id)).link!.key;
    await admin('POST', `/__admin/jira/items/${key}`, { status: 'Done' });
    await settle(app);
    expect((await getTask(app.db, t.id)).status.label).toBe('Completed');
    await updateTask(await ctxOf(app), t.id, { status: { value: await statusValue(app, 'To do') } });
    await settle(app);
    expect((await store.getWorkItem(app.db, key))!.status).toBe('Done');
    expect((await logs(app)).some((x) => x.result === 'skipped' && x.event.includes('no path in the Jira workflow from “Done” to “To Do”'))).toBe(true);
  });
  it('an unknown assignee email is logged and left unchanged', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const t = await taskByName(app, pid, 'Provision sandbox environment');   // assigned to Sam
    const key = (await prov(app).getObjectLink('TASK', t.id)).link!.key;
    // Karthik exists in both; Rocketlane-only people have no Jira user: Nina is a partner
    const { addTaskAssignees, removeTaskAssignees } = await import('../src/domain/tasks.js');
    const ctx = await ctxOf(app);
    await removeTaskAssignees(ctx, t.id, { members: [{ emailId: 'sam.kumar@refold.example' }] });
    await addTaskAssignees(ctx, t.id, { members: [{ emailId: 'nina.patel@partnerco.example' }] });
    await settle(app);
    expect((await logs(app)).some((x) => x.result === 'skipped' && x.event.includes('no Jira user with the email nina.patel@partnerco.example'))).toBe(true);
    expect((await prov(app).getObjectLink('TASK', t.id)).link!.assigneeEmail).not.toBe('nina.patel@partnerco.example');
    void key;
  });

  const com2 = async () => {
    await connectSetup1(app, (m) => {
      m.fieldMaps.task!.push({ rlField: 'priority', rlLabel: 'Team default', direction: 'off', jiraField: 'customfield_10030', jiraLabel: 'Team', defaultValue: 'Backend' });
      m.rules.out = { mode: 'all', root: { logic: 'and', items: [] } };
    }, 'COM2');
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'skip' });
    return pid;
  };

  it('a required field added in Jira fails the create; Retry succeeds once the mapping gives it a default', async () => {
    const pid = await com2();
    expect((await admin('POST', '/__admin/jira/spaces/COM2/fields', { name: 'Customer tier', type: 'string', requiredOnCreate: true, id: 'customfield_10099' })).statusCode).toBe(200);
    const ctx = await ctxOf(app);
    const t = await createTask(ctx, { taskName: 'Needs a tier', project: { projectId: pid } });
    await settle(app);
    const errs = await logs(app, 'errors');
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ result: 'failed', retryable: true, guidance: 'Map “Customer tier” or give it a default', projectName: 'Acme Onboarding' });
    expect(errs[0]!.event).toMatch(/Couldn’t create Story “Needs a tier”: “Customer tier” is a required field in COM2/);
    expect((await prov(app).getObjectLink('TASK', t.taskId)).link).toBeNull();
    // still failing until the mapping gives it a default
    const again = await prov(app).retryLog(errs[0]!.id);
    expect(again.result).toBe('failed');
    const m = (await prov(app).getWorkspaceMapping())!;
    m.fieldMaps.task!.push({ rlField: 'taskName', rlLabel: 'Tier default', direction: 'off', jiraField: 'customfield_10099', jiraLabel: 'Customer tier', defaultValue: 'Gold' });
    m.fieldMaps.project!.push({ rlField: 'projectName', rlLabel: 'Tier default', direction: 'off', jiraField: 'customfield_10099', jiraLabel: 'Customer tier', defaultValue: 'Gold' });
    m.fieldMaps.subtask!.push({ rlField: 'taskName', rlLabel: 'Tier default', direction: 'off', jiraField: 'customfield_10099', jiraLabel: 'Customer tier', defaultValue: 'Gold' });
    await prov(app).saveWorkspaceMapping(m);
    const retried = await prov(app).retryLog(again.id);
    expect(retried).toMatchObject({ result: 'ok' });
    expect(retried.event).toMatch(/^Created Story “Needs a tier” \(COM2-\d+\)$/);
    const link = (await prov(app).getObjectLink('TASK', t.taskId)).link!;
    expect((await store.getWorkItem(app.db, link.key))!.fields).toMatchObject({ customfield_10099: 'Gold', customfield_10030: 'Backend' });
  });

  it('a removed work type fails with guidance, and Retry works once it is back', async () => {
    const pid = await com2();
    expect((await admin('POST', '/__admin/jira/spaces/COM2/work-types/Story/remove')).statusCode).toBe(200);
    const t = await createTask(await ctxOf(app), { taskName: 'Story-less', project: { projectId: pid } });
    await settle(app);
    const errs = await logs(app, 'errors');
    expect(errs[0]).toMatchObject({ result: 'failed', guidance: 'Ask a Jira admin to add Story back' });
    expect(errs[0]!.event).toMatch(/Story isn’t a work type in COM2 any more/);
    await admin('POST', '/__admin/jira/spaces/COM2/work-types/Story/restore');
    const r = await prov(app).retryLog(errs[0]!.id);
    expect(r.result).toBe('ok');
    expect((await prov(app).getObjectLink('TASK', t.taskId)).link).toMatchObject({ type: 'Story' });
    expect((await prov(app).listLogs({ filter: 'errors' })).items[0]!.retriedAt).not.toBeNull();
  });
});

describe('admin simulation routes and the background runner', () => {
  it('lists items, rejects a bad token, validates input', async () => {
    const list = await admin('GET', '/__admin/jira/items?space=COM2');
    expect(list.json().items.map((i: any) => i.key)).toContain('COM2-9');
    expect((await app.inject({ method: 'GET', url: '/__admin/jira/items' })).statusCode).toBe(401);
    expect((await admin('POST', '/__admin/jira/items', { space: 'COM2', type: 'Story', summary: 'no team' })).statusCode).toBe(400);
    expect((await admin('POST', '/__admin/jira/items/COM2-9', { status: 'Bogus' })).statusCode).toBe(400);
    expect((await admin('POST', '/__admin/jira/spaces/COM2/work-types/Nope/remove')).statusCode).toBe(404);
  });
  it('the runner picks up queued jobs and Jira changes on its own', async () => {
    const { startRunner } = await import('../src/integrations/fake-jira/jobs.js');
    await connectSetup1(app);
    const stop = startRunner(prov(app).syncEnv, 50);
    try {
      const pid = await projectId(app, 'Acme Onboarding');
      await prov(app).linkProject(pid, { existingTasks: 'create' });
      for (let i = 0; i < 100 && !(await logs(app)).some((x) => /^Created 8 of 24/.test(x.event)); i++) await new Promise((r) => setTimeout(r, 50));
      expect((await logs(app)).some((x) => /^Created 8 of 24/.test(x.event))).toBe(true);
    } finally { stop(); }
  });
});
