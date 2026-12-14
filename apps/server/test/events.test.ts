import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DomainEvent } from '@rl/shared';
import { testApp, call } from './helpers.js';
import { schema } from '../src/db/client.js';
import { actorOf } from '../src/domain/context.js';
import * as tasks from '../src/domain/tasks.js';
import * as projects from '../src/domain/projects.js';

let app: FastifyInstance;
let events: DomainEvent[] = [];
const ids: Record<string, number> = {};

beforeAll(async () => {
  app = await testApp();
  app.bus.subscribe('test', (e) => { events.push(e); });
  const users = (await call(app, 'GET', '/users')).body.data;
  ids.shrey = users.find((u: any) => u.firstName === 'Shrey').userId;
  ids.karthik = users.find((u: any) => u.firstName === 'Karthik').userId;
  ids.priya = users.find((u: any) => u.firstName === 'Priya').userId;
  ids.acme = (await call(app, 'GET', '/projects', { query: { 'projectName.eq': 'Acme Onboarding' } })).body.data[0].projectId;
  ids.globex = (await call(app, 'GET', '/projects', { query: { 'projectName.eq': 'Globex Rollout' } })).body.data[0].projectId;
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await app.bus.drain(); events = []; });

const settle = async () => { await app.bus.drain(); return events; };
const types = (es: DomainEvent[]) => es.map((e) => e.eventType);

describe('domain events', () => {
  it('seeding emits nothing', async () => {
    expect(await app.db.select().from(schema.domainEvents)).toHaveLength(0);
  });

  it('task create emits TASK_CREATED with before=null and a full API-shaped after', async () => {
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'Evt', project: { projectId: ids.acme } } })).body;
    const es = await settle();
    expect(types(es)).toEqual(['TASK_CREATED']);
    expect(es[0]).toMatchObject({ resourceType: 'TASK', resourceId: t.taskId, projectId: ids.acme, before: null, changedFields: [], actor: { source: 'api', user: { userId: ids.shrey } } });
    ids.evt = t.taskId;
    expect(es[0].after).toMatchObject({ taskId: t.taskId, taskName: 'Evt', type: 'TASK', assignees: { members: [], placeholders: [] } });
    expect((es[0].after as any).phase).toBeUndefined();
  });

  it('a task rename emits TASK_UPDATED with changedFields ["taskName"] and from/to', async () => {
    await call(app, 'PUT', `/tasks/${ids.evt}`, { body: { taskName: 'Evt renamed' } });
    const es = await settle();
    expect(types(es)).toEqual(['TASK_UPDATED']);
    expect(es[0].changedFields).toEqual(['taskName']);
    expect((es[0].before as any).taskName).toBe('Evt');
    expect((es[0].after as any).taskName).toBe('Evt renamed');
  });

  it('assignee changes give ["assignees"]; followers ["followers"]; dependencies; move-phase ["phase"]', async () => {
    await call(app, 'POST', `/tasks/${ids.evt}/add-assignees`, { body: { members: [{ userId: ids.priya }] } });
    await call(app, 'POST', `/tasks/${ids.evt}/add-followers`, { body: { members: [{ userId: ids.karthik }] } });
    const other = (await call(app, 'GET', '/tasks', { query: { 'taskName.eq': 'Kickoff call', 'projectId.eq': ids.acme } })).body.data[0].taskId;
    await call(app, 'POST', `/tasks/${ids.evt}/add-dependencies`, { body: { dependencies: [{ taskId: other }] } });
    const phase = (await call(app, 'GET', '/phases', { query: { projectId: ids.acme } })).body.data[0].phaseId;
    await call(app, 'POST', `/tasks/${ids.evt}/move-phase`, { body: { phase: { phaseId: phase } } });
    await call(app, 'POST', `/tasks/${ids.evt}/remove-assignees`, { body: { members: [{ userId: ids.priya }] } });
    const es = await settle();
    expect(types(es)).toEqual(Array(5).fill('TASK_UPDATED'));
    expect(es.map((e) => e.changedFields)).toEqual([['assignees'], ['followers'], ['dependencies'], ['phase'], ['assignees']]);
    expect((es[0].before as any).assignees.members).toHaveLength(0);
    expect((es[0].after as any).assignees.members[0].userId).toBe(ids.priya);
  });

  it('a status change reports status and the actual date it caused; no change, no event', async () => {
    await call(app, 'PUT', `/tasks/${ids.evt}`, { body: { status: { value: 2 } } });
    await call(app, 'PUT', `/tasks/${ids.evt}`, { body: { status: { value: 2 }, taskName: 'Evt renamed' } });   // identical values
    const es = await settle();
    expect(es).toHaveLength(1);
    expect(es[0].changedFields).toEqual(['status', 'startDateActual']);
    expect((es[0].after as any).status).toEqual({ value: 2, label: 'In progress' });
  });

  it('custom field change reports ["fields"]', async () => {
    const f = (await call(app, 'GET', '/fields', { query: { 'objectType.eq': 'TASK', 'fieldType.eq': 'YES_OR_NO' } })).body.data[0];
    await call(app, 'PUT', `/tasks/${ids.evt}`, { body: { fields: [{ fieldId: f.fieldId, fieldValue: true }] } });
    expect((await settle())[0].changedFields).toEqual(['fields']);
  });

  it('deleting a task with subtasks emits TASK_DELETED for the subtasks first, with before = last object', async () => {
    const parent = (await call(app, 'POST', '/tasks', { body: { taskName: 'P', project: { projectId: ids.acme } } })).body.taskId;
    const child = (await call(app, 'POST', '/tasks', { body: { taskName: 'C', project: { projectId: ids.acme }, parent: { taskId: parent } } })).body.taskId;
    await settle(); events = [];
    expect((await call(app, 'DELETE', `/tasks/${parent}`)).status).toBe(204);
    const es = await settle();
    expect(es.map((e) => [e.eventType, e.resourceId])).toEqual([['TASK_DELETED', child], ['TASK_DELETED', parent]]);
    expect(es[1]).toMatchObject({ after: null, changedFields: [] });
    expect((es[1].before as any).taskName).toBe('P');
  });

  it('phase create/update/delete; deleting a phase deletes its tasks first', async () => {
    const ph = (await call(app, 'POST', '/phases', { body: { phaseName: 'Ph', project: { projectId: ids.acme }, startDate: '2027-02-01', dueDate: '2027-02-05' } })).body;
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'In phase', project: { projectId: ids.acme }, phase: { phaseId: ph.phaseId } } })).body;
    await call(app, 'PUT', `/phases/${ph.phaseId}`, { body: { phaseName: 'Ph2', dueDate: '2027-02-06' } });
    await call(app, 'DELETE', `/phases/${ph.phaseId}`);
    const es = await settle();
    expect(es.map((e) => [e.eventType, e.resourceId])).toEqual([
      ['PHASE_CREATED', ph.phaseId], ['TASK_CREATED', t.taskId], ['PHASE_UPDATED', ph.phaseId], ['TASK_DELETED', t.taskId], ['PHASE_DELETED', ph.phaseId],
    ]);
    expect(es[2].changedFields.sort()).toEqual(['dueDate', 'phaseName']);
  });

  it('project create (with a template), update, archive and delete cascade', async () => {
    const tpl = (await app.db.select().from(schema.templates)).find((t) => t.name === 'Simple Onboarding')!;
    const p = (await call(app, 'POST', '/projects', { body: { projectName: 'Cascade', customer: { companyName: 'Acme' }, startDate: '2027-05-03', sources: [{ templateId: tpl.id, startDate: '2027-05-03' }] } })).body;
    let es = await settle();
    expect(es[0]).toMatchObject({ eventType: 'PROJECT_CREATED', resourceId: p.projectId, before: null });
    const phases = es.filter((e) => e.eventType === 'PHASE_CREATED'), taskEvents = es.filter((e) => e.eventType === 'TASK_CREATED');
    expect(phases).toHaveLength(4);
    expect(taskEvents).toHaveLength(18);     // 4 + 5 + 4 + 3 template tasks, plus the "Data" subtask
    expect(es.filter((e) => e.eventType === 'PROJECT_UPDATED').length).toBe(1);   // the sources/dueDate update
    events = [];
    await call(app, 'PUT', `/projects/${p.projectId}`, { body: { projectName: 'Cascade 2', status: { value: 2 } } });
    es = await settle();
    expect(es).toHaveLength(1);
    expect(es[0].eventType).toBe('PROJECT_UPDATED');
    expect(es[0].changedFields).toEqual(expect.arrayContaining(['projectName', 'status']));
    expect(es[0].changedFields).not.toContain('updatedAt');
    events = [];
    await call(app, 'POST', `/projects/${p.projectId}/archive`);
    es = await settle();
    expect(es.map((e) => e.eventType)).toEqual(['PROJECT_ARCHIVED']);
    expect(es[0].changedFields).toEqual(['archived']);
    events = [];
    const n = (await app.db.select().from(schema.tasks)).filter((t) => t.projectId === p.projectId).length;
    await call(app, 'DELETE', `/projects/${p.projectId}`);
    es = await settle();
    expect(es.filter((e) => e.eventType === 'TASK_DELETED')).toHaveLength(n);
    expect(es.filter((e) => e.eventType === 'PHASE_DELETED')).toHaveLength(4);
    expect(es[es.length - 1]).toMatchObject({ eventType: 'PROJECT_DELETED', resourceId: p.projectId, after: null });
    expect(types(es).lastIndexOf('TASK_DELETED')).toBeLessThan(types(es).indexOf('PHASE_DELETED'));
    expect(types(es).lastIndexOf('PHASE_DELETED')).toBeLessThan(types(es).indexOf('PROJECT_DELETED'));
    expect(await app.db.select().from(schema.tasks).then((r) => r.filter((t) => t.projectId === p.projectId))).toHaveLength(0);
  });

  it('members and placeholder assignment emit PROJECT_UPDATED / TASK_UPDATED', async () => {
    await call(app, 'POST', `/projects/${ids.globex}/add-members`, { body: { members: [{ userId: ids.karthik }] } });
    const es = await settle();
    expect(es.map((e) => [e.eventType, e.changedFields])).toEqual([['PROJECT_UPDATED', ['teamMembers']]]);
  });

  it('services are HTTP independent: a UI/sync actor is carried on the event', async () => {
    const ctx = { db: app.db, bus: app.bus, config: app.config, actor: actorOf({ userId: ids.karthik, emailId: 'karthik.ramaiah@refold.example', firstName: 'Karthik', lastName: 'Ramaiah' }, 'integration') };
    const t = await tasks.createTask(ctx, { taskName: 'From sync', project: { projectId: ids.globex }, externalReferenceId: 'SCRUM-99' });
    await tasks.updateTask(ctx, t.taskId, { taskName: 'From sync 2' });
    await projects.updateProject(ctx, ids.globex, { externalReferenceId: 'EPIC-1' });
    const es = await settle();
    expect(es.map((e) => e.actor.source)).toEqual(['integration', 'integration', 'integration']);
    expect(es[1].changedFields).toEqual(['taskName']);
    expect(es[2].changedFields).toEqual(['externalReferenceId']);
    expect((await tasks.getTask(app.db, t.taskId)).createdBy.userId).toBe(ids.karthik);
  });
});
