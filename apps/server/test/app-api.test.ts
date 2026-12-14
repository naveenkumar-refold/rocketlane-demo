import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DomainEvent } from '@rl/shared';
import { testApp, call } from './helpers.js';
import { hashKey } from '../src/api/auth.js';

let app: FastifyInstance;
let events: DomainEvent[] = [];
let cookie = '';

async function ui(method: string, url: string, payload?: unknown) {
  const r = await app.inject({
    method: method as any, url: `/app${url}`, headers: { ...(payload !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    payload: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
  const sc = r.headers['set-cookie'];
  if (sc) cookie = String(Array.isArray(sc) ? sc[0] : sc).split(';')[0];
  let body: any;
  try { body = r.body ? JSON.parse(r.body) : undefined; } catch { body = r.body; }
  return { status: r.statusCode, body };
}

let acme: number;
beforeAll(async () => {
  app = await testApp();
  app.bus.subscribe('test', (e) => { events.push(e); });
  acme = (await call(app, 'GET', '/projects', { query: { 'projectName.eq': 'Acme Onboarding' } })).body.data[0].projectId;
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await app.bus.drain(); events = []; });

describe('app API', () => {
  it('serves me and lookups', async () => {
    const me = await ui('GET', '/me');
    expect(me.body.firstName).toBe('Shrey');
    const lk = (await ui('GET', '/lookups')).body;
    expect(lk.statuses.TASK.map((s: any) => s.label)).toContain('Blocked');
    expect(lk.statuses.TASK.find((s: any) => s.label === 'Completed').category).toBe('DONE');
    expect(lk.priorities.length).toBeGreaterThan(0);
    expect(lk.users.length).toBeGreaterThan(5);
  });

  it('lists projects with computed columns', async () => {
    const rows = (await ui('GET', '/projects')).body.data;
    const sample = rows.find((r: any) => r.name === '[Sample] Acme 2 week onboarding');
    expect(sample.status.label).toBe('In progress');
    expect(sample.phaseStates.length).toBe(4);
    expect(sample.progress.completed).toBeGreaterThan(0);
    expect(sample.logo.text).toBeTruthy();
  });

  it('computes overview KPIs', async () => {
    const id = (await ui('GET', '/projects')).body.data.find((r: any) => r.name.includes('Acme 2 week')).projectId;
    const o = (await ui('GET', `/projects/${id}/overview`)).body;
    expect(o.completion.total).toBeGreaterThan(0);
    expect(o.phases.length).toBe(4);
    expect(typeof o.overdue).toBe('number');
  });

  it('creates a project from a template and emits PROJECT_CREATED', async () => {
    const lk = (await ui('GET', '/lookups')).body;
    const created = await ui('POST', '/projects', { projectName: 'UI created', customer: { companyName: 'Brand New Co' }, templateId: lk.templates[0].templateId, startDate: '2026-12-01', statusValue: 2 });
    expect(created.status).toBe(200);
    expect(created.body.customerName).toBe('Brand New Co');
    const phases = (await ui('GET', `/projects/${created.body.projectId}/phases`)).body.data;
    expect(phases.length).toBeGreaterThan(0);
    await app.bus.drain();
    expect(events.map((e) => e.eventType)).toContain('PROJECT_CREATED');
    expect(events.find((e) => e.eventType === 'PROJECT_CREATED')!.actor.source).toBe('ui');
  });

  it('a UI task edit emits TASK_UPDATED with the changed fields', async () => {
    const t = (await ui('POST', '/tasks', { projectId: acme, name: 'Edit me' })).body;
    await app.bus.drain(); events = [];
    const upd = await ui('PATCH', `/tasks/${t.taskId}`, { statusValue: 2, priorityValue: 1 });
    expect(upd.body.status.value).toBe(2);
    await app.bus.drain();
    const e = events.find((x) => x.eventType === 'TASK_UPDATED')!;
    expect(e).toBeTruthy();
    expect(e.changedFields).toEqual(expect.arrayContaining(['status', 'priority']));
    expect(e.actor.source).toBe('ui');
  });

  it('assigns, moves phases, toggles milestone/private/at risk, duplicates and deletes', async () => {
    const lk = (await ui('GET', '/lookups')).body;
    const phases = (await ui('GET', `/projects/${acme}/phases`)).body.data;
    const t = (await ui('POST', '/tasks', { projectId: acme, phaseId: phases[0].phaseId, name: 'Multi' })).body;
    const user = lk.users.find((u: any) => u.firstName === 'Karthik').userId;
    let r = (await ui('PATCH', `/tasks/${t.taskId}`, { assigneeIds: [user], phaseId: phases[1].phaseId, type: 'MILESTONE', private: true, atRisk: true })).body;
    expect(r.assigneeList.map((a: any) => a.userId)).toEqual([user]);
    expect(r.phaseId).toBe(phases[1].phaseId);
    expect(r.type).toBe('MILESTONE'); expect(r.isPrivate).toBe(true); expect(r.atRisk).toBe(true);
    r = (await ui('PATCH', `/tasks/${t.taskId}`, { assigneeIds: [] })).body;
    expect(r.assigneeList).toEqual([]);
    const dup = (await ui('POST', `/tasks/${t.taskId}/duplicate`)).body;
    expect(dup.name).toBe('Multi (copy)');
    expect((await ui('DELETE', `/tasks/${dup.taskId}`)).status).toBe(204);
    expect((await ui('GET', `/tasks/${dup.taskId}`)).status).toBe(404);
  });

  it('creates subtasks, conversations and custom field values', async () => {
    const parent = (await ui('POST', '/tasks', { projectId: acme, name: 'Parent' })).body;
    const sub = (await ui('POST', '/tasks', { projectId: acme, parentTaskId: parent.taskId, name: 'Child' })).body;
    expect(sub.parentId).toBe(parent.taskId);
    const detail = (await ui('GET', `/tasks/${parent.taskId}`)).body;
    expect(detail.subtasks.map((s: any) => s.name)).toEqual(['Child']);
    const msg = (await ui('POST', `/tasks/${parent.taskId}/conversations`, { body: 'Hello there' })).body;
    expect(msg.author.name).toContain('Shrey');
    const jira = detail.customFields.find((f: any) => f.label === 'Jira key');
    const upd = (await ui('PATCH', `/tasks/${parent.taskId}`, { fields: [{ fieldId: jira.fieldId, fieldValue: 'ABC-1' }] })).body;
    expect(upd.customFields.find((f: any) => f.label === 'Jira key').value).toBe('ABC-1');
    expect(upd.conversation).toHaveLength(1);
  });

  it('filters the cross-project task list by saved view', async () => {
    const all = (await ui('GET', '/tasks')).body.data;
    expect(all.length).toBeGreaterThan(10);
    for (const view of ['mine', 'created', 'overdue', 'unassigned', 'nodue', 'atrisk', 'blocked', 'milestones']) {
      const r = await ui('GET', `/tasks?view=${view}`);
      expect(r.status).toBe(200);
    }
    const ms = (await ui('GET', '/tasks?view=milestones')).body.data;
    expect(ms.every((t: any) => t.type === 'MILESTONE')).toBe(true);
    const un = (await ui('GET', '/tasks?view=unassigned')).body.data;
    expect(un.every((t: any) => t.assignees.length === 0)).toBe(true);
  });

  it('phase CRUD and reorder', async () => {
    const ph = (await ui('POST', '/phases', { projectId: acme, name: 'UI phase', startDate: '2026-12-01', dueDate: '2026-12-05' })).body;
    expect(ph.taskCount).toBe(0);
    const upd = (await ui('PATCH', `/phases/${ph.phaseId}`, { name: 'Renamed', description: 'hi' })).body;
    expect(upd.name).toBe('Renamed');
    const phases = (await ui('GET', `/projects/${acme}/phases`)).body.data.map((p: any) => p.phaseId).reverse();
    await ui('POST', `/projects/${acme}/phases/reorder`, { ids: phases });
    expect((await ui('GET', `/projects/${acme}/phases`)).body.data[0].phaseId).toBe(phases[0]);
    expect((await ui('DELETE', `/phases/${ph.phaseId}`)).status).toBe(204);
  });

  it('updates project general info, team members and archives', async () => {
    const lk = (await ui('GET', '/lookups')).body;
    const p = (await ui('POST', '/projects', { projectName: 'To edit', customer: { companyName: 'Edit Co' } })).body;
    const upd = (await ui('PATCH', `/projects/${p.projectId}`, { projectName: 'Edited', statusValue: 2, companyName: 'Edit Co Renamed', customerDomains: ['edit.example'] })).body;
    expect(upd.name).toBe('Edited'); expect(upd.statusInfo.label).toBe('In progress'); expect(upd.customerName).toBe('Edit Co Renamed'); expect(upd.customerDomains).toEqual(['edit.example']);
    const richard = lk.users.find((u: any) => u.firstName === 'Richard').userId;
    let team = (await ui('POST', `/projects/${p.projectId}/members`, { memberIds: [richard] })).body.team;
    expect(team.internal.map((m: any) => m.userId)).toContain(richard);
    team = (await ui('DELETE', `/projects/${p.projectId}/members/${richard}`)).body.team;
    expect(team.internal.map((m: any) => m.userId)).not.toContain(richard);
    const arch = (await ui('POST', `/projects/${p.projectId}/archive`)).body;
    expect(arch.archived).toBe(true);
  });

  it('templates: list, detail and edit phases/tasks', async () => {
    const list = (await ui('GET', '/templates')).body.data;
    const t = (await ui('POST', '/templates', { name: 'Mine' })).body;
    expect(list.length).toBeGreaterThan(0);
    let d = (await ui('POST', `/templates/${t.templateId}/phases`, { name: 'P1' })).body;
    d = (await ui('POST', `/templates/${t.templateId}/tasks`, { phaseId: d.phases[0].phaseId, name: 'T1' })).body;
    expect(d.phases[0].tasks[0].name).toBe('T1');
    d = (await ui('PATCH', `/template-tasks/${d.phases[0].tasks[0].taskId}`, { name: 'T1b' })).body;
    expect(d.phases[0].tasks[0].name).toBe('T1b');
    d = (await ui('DELETE', `/template-tasks/${d.phases[0].tasks[0].taskId}`)).body;
    expect(d.phases[0].tasks).toHaveLength(0);
    d = (await ui('DELETE', `/template-phases/${d.phases[0].phaseId}`)).body;
    expect(d.phases).toHaveLength(0);
  });

  it('fields: native rows, create with section, toggle, sections', async () => {
    const f = (await ui('GET', '/fields?objectType=TASK')).body;
    expect(f.data.some((x: any) => x.native)).toBe(true);
    const native = f.data.find((x: any) => x.native);
    await ui('PATCH', `/fields/${native.fieldId}`, { enabled: false });
    expect((await ui('GET', '/fields?objectType=TASK')).body.data.find((x: any) => x.fieldId === native.fieldId).enabled).toBe(false);
    const sec = (await ui('POST', '/fields/sections', { objectType: 'TASK', name: 'Delivery' })).body;
    expect(sec.sections).toContain('Delivery');
    const created = (await ui('POST', '/fields', { objectType: 'TASK', label: 'Risk level', type: 'SINGLE_CHOICE', section: 'Delivery', options: [{ label: 'Low' }, { label: 'High' }] })).body;
    const row = (await ui('GET', '/fields?objectType=TASK')).body.data.find((x: any) => x.fieldId === created.fieldId);
    expect(row.section).toBe('Delivery'); expect(row.options).toHaveLength(2);
    await ui('PATCH', `/fields/${created.fieldId}`, { enabled: false });
    expect((await ui('GET', '/fields?objectType=TASK')).body.data.find((x: any) => x.fieldId === created.fieldId).enabled).toBe(false);
  });

  it('api keys: create returns plaintext once, the key works, revoke stops it', async () => {
    const k = (await ui('POST', '/api-keys', { name: 'CI' })).body;
    expect(k.key).toMatch(/^rl-/);
    const list = (await ui('GET', '/api-keys')).body.data;
    expect(list.find((x: any) => x.id === k.id)).toBeTruthy();
    expect(JSON.stringify(list)).not.toContain(k.key);
    const row = await app.db.query.apiKeys.findFirst({ where: (t, { eq }) => eq(t.id, k.id) });
    expect(row!.keyHash).toBe(hashKey(k.key));
    const ok = await app.inject({ method: 'GET', url: '/api/1.0/users', headers: { 'api-key': k.key } });
    expect(ok.statusCode).toBe(200);
    await ui('DELETE', `/api-keys/${k.id}`);
    const bad = await app.inject({ method: 'GET', url: '/api/1.0/users', headers: { 'api-key': k.key } });
    expect(bad.statusCode).toBe(401);
  });
});
