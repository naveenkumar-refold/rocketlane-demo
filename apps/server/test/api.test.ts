import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { testApp, call } from './helpers.js';
import { schema } from '../src/db/client.js';
import { updateTask } from '../src/domain/tasks.js';
import { actorOf } from '../src/domain/context.js';

let app: FastifyInstance;
const ids: Record<string, any> = {};
const fieldIds: Record<string, number> = {};

beforeAll(async () => {
  app = await testApp();
  const users = (await call(app, 'GET', '/users')).body.data;
  const u = (n: string) => users.find((x: any) => x.firstName === n).userId;
  Object.assign(ids, { shrey: u('Shrey'), karthik: u('Karthik'), priya: u('Priya'), rachel: u('Rachel'), jordan: u('Jordan') });
  const projects = (await call(app, 'GET', '/projects')).body.data;
  const p = (n: string) => projects.find((x: any) => x.projectName === n).projectId;
  ids.sso = (await call(app, 'GET', '/tasks', { query: { 'taskName.eq': 'Configure SSO' } })).body.data[0].taskId;
  Object.assign(ids, { acme: p('Acme Onboarding'), globex: p('Globex Rollout'), sample: p('[Sample] Acme 2 week onboarding'), modert: p('[Sample] Modert 5 week onboarding') });
  for (const f of (await call(app, 'GET', '/fields', { query: { includeFields: 'options', pageSize: 100 } })).body.data) fieldIds[`${f.objectType}:${f.fieldLabel}`] = f.fieldId;
});
afterAll(async () => { await app.close(); });

const names = (r: { body: any }) => r.body.data.map((t: any) => t.taskName ?? t.projectName ?? t.phaseName ?? t.firstName ?? t.companyName);

describe('auth, 404 and 400', () => {
  it('401 without a key and with a wrong key', async () => {
    expect((await call(app, 'GET', '/projects', { headers: { 'api-key': 'nope' } })).status).toBe(401);
    const r = await app.inject({ method: 'POST', url: '/api/1.0/tasks', payload: {} });
    expect(r.statusCode).toBe(401);
  });

  it.each([
    ['GET', '/projects/999999'], ['GET', '/phases/999999'], ['GET', '/tasks/999999'], ['GET', '/users/999999'], ['GET', '/fields/999999'], ['GET', '/companies/999999'],
    ['PUT', '/tasks/999999'], ['DELETE', '/tasks/999999'], ['DELETE', '/projects/999999'], ['POST', '/projects/999999/archive'], ['POST', '/tasks/999999/add-followers'],
  ])('404 for unknown id: %s %s', async (m, path) => {
    const r = await call(app, m, path, { body: m === 'PUT' || path.includes('add-') ? { members: [] } : undefined });
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ errors: [{ errorCode: 'NOT_FOUND', errorMessage: 'Not Found: Resource not found for given ID' }] });
  });

  it('404 for unknown references inside a valid request', async () => {
    expect((await call(app, 'POST', '/tasks', { body: { taskName: 'x', project: { projectId: 999999 } } })).status).toBe(404);
    expect((await call(app, 'POST', '/tasks', { body: { taskName: 'x', project: { projectId: ids.acme }, assignees: { members: [{ userId: 999999 }] } } })).status).toBe(404);
    expect((await call(app, 'POST', '/projects', { body: { projectName: 'x', customer: { companyId: 999999 } } })).status).toBe(404);
    expect((await call(app, 'POST', '/projects', { body: { projectName: 'x', customer: { companyId: 1 }, owner: { emailId: 'nobody@example.com' } } })).status).toBe(404);
  });

  it.each<[string, string, any, string]>([
    ['POST', '/tasks', { project: { projectId: 1 } }, 'taskName'],
    ['POST', '/tasks', { taskName: 'x' }, 'project'],
    ['POST', '/tasks', { taskName: 'x', project: { projectId: 1 }, effortInMinutes: 'lots' }, 'effortInMinutes'],
    ['POST', '/tasks', { taskName: 'x', project: { projectId: 1 }, type: 'EPIC' }, 'type'],
    ['POST', '/tasks', { taskName: 'x', project: { projectId: 1 }, progress: 150 }, 'progress'],
    ['POST', '/tasks', { taskName: 'x', project: { projectId: 1 }, startDate: '2027-02-02', dueDate: '2027-02-01' }, 'dueDate'],
    ['POST', '/tasks', { taskName: 'x', project: { projectId: 1 }, startDate: '02/02/2027' }, 'startDate'],
    ['POST', '/tasks', { taskName: 'x', project: { projectId: 1 }, status: { value: 99 } }, 'status.value'],
    ['POST', '/phases', { phaseName: 'x', project: { projectId: 1 }, dueDate: '2027-01-01' }, 'startDate'],
    ['POST', '/projects', { projectName: 'x' }, 'customer'],
    ['POST', '/projects', { customer: { companyName: 'Acme' } }, 'projectName'],
    ['POST', '/projects', { projectName: 'x', customer: { companyName: 'Acme' }, visibility: 'GROUP' }, 'visibility'],
    ['POST', '/fields', { fieldLabel: 'x', fieldType: 'BOGUS', objectType: 'TASK' }, 'fieldType'],
    ['POST', '/fields', { fieldLabel: 'x', fieldType: 'TEXT' }, 'objectType'],
    ['POST', '/companies', { companyName: 'x' }, 'accountOwner'],
    ['PUT', '/tasks/1', { fields: [{ fieldId: 0 }] }, 'fields.0.fieldId'],
  ])('400 with field: %s %s -> %s', async (m, path, body, field) => {
    const real = body && JSON.parse(JSON.stringify(body).replace('"projectId":1', `"projectId":${ids.acme}`));
    const r = await call(app, m, path.replace('/tasks/1', `/tasks/${ids.sso}`), { body: real });
    expect(r.status, JSON.stringify(r.body)).toBe(400);
    expect(r.body.errors[0].errorCode).toBe('BAD_REQUEST');
    expect(r.body.errors[0].field).toBe(field);
  });

  it('400 for a non-numeric id and for malformed JSON; unknown body properties are ignored', async () => {
    const r = await call(app, 'GET', '/tasks/abc');
    expect(r.status).toBe(400); expect(r.body.errors[0].field).toBe('taskId');
    const bad = await app.inject({ method: 'POST', url: '/api/1.0/tasks', headers: { 'api-key': 'rl-mock-dev-key', 'content-type': 'application/json' }, payload: '{nope' });
    expect(bad.statusCode).toBe(400);
    const ok = await call(app, 'POST', '/tasks', { body: { taskName: 'Ignore extras', project: { projectId: ids.acme }, bogus: 1, taskId: 5 } });
    expect(ok.status).toBe(201);
    expect(ok.body.taskId).not.toBe(5);
    await call(app, 'DELETE', `/tasks/${ok.body.taskId}`);
  });

  it('validates custom field values by type', async () => {
    const t = (fieldId: number, fieldValue: unknown) => call(app, 'PUT', `/tasks/${ids.t0}`, { body: { fields: [{ fieldId, fieldValue }] } });
    const task = (await call(app, 'POST', '/tasks', { body: { taskName: 'CF', project: { projectId: ids.acme } } })).body;
    ids.t0 = task.taskId;
    expect((await t(fieldIds['TASK:Team'], 'Backend')).status).toBe(400);
    expect((await t(fieldIds['TASK:Team'], 99)).body.errors[0].field).toBe('fields.0.fieldValue');
    expect((await t(fieldIds['TASK:Tags'], [1, 3])).status).toBe(200);
    expect((await t(fieldIds['TASK:Tags'], 1)).status).toBe(400);
    expect((await t(fieldIds['TASK:Effort (hours)'], 'x')).status).toBe(400);
    expect((await t(fieldIds['TASK:Visible to customer'], 'yes')).status).toBe(400);
    expect((await t(fieldIds['TASK:Jira key'], 5)).status).toBe(400);
    expect((await t(fieldIds['TASK:Reviewers'], [ids.priya, 999999])).status).toBe(400);
    expect((await t(fieldIds['PROJECT:Region'], 1)).status).toBe(400);     // project field on a task
    expect((await t(987654, 1)).status).toBe(404);                         // unknown field
    const ok = await t(fieldIds['TASK:Reviewers'], [ids.priya]);
    expect(ok.body.fields.find((f: any) => f.fieldLabel === 'Reviewers')).toMatchObject({ fieldValue: [ids.priya], fieldValueLabel: 'Priya Raman' });
    const tags = (await call(app, 'GET', `/tasks/${ids.t0}`)).body.fields.find((f: any) => f.fieldLabel === 'Tags');
    expect(tags).toMatchObject({ fieldValue: [1, 3], fieldValueLabel: 'Integration, Data import' });
    // null clears
    expect((await t(fieldIds['TASK:Tags'], null)).body.fields.find((f: any) => f.fieldLabel === 'Tags')).toBeUndefined();
    await call(app, 'DELETE', `/tasks/${ids.t0}`);
  });
});

describe('behaviours', () => {
  it('create returns 201 with the API key user as createdBy/updatedBy; defaults', async () => {
    const r = await call(app, 'POST', '/tasks', { body: { taskName: 'Defaults', project: { projectId: ids.acme } }, query: { includeAllFields: true } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ type: 'TASK', progress: 0, status: { value: 1, label: 'To do' }, createdBy: { userId: ids.shrey }, updatedBy: { userId: ids.shrey }, archived: false });
    await call(app, 'DELETE', `/tasks/${r.body.taskId}`);
  });

  it('project owner defaults to the caller; visibility; company by name is created when new', async () => {
    const r = await call(app, 'POST', '/projects', { body: { projectName: 'New Co project', customer: { companyName: 'Brand New Co' } } });
    expect(r.status).toBe(201);
    expect(r.body.owner.userId).toBe(ids.shrey);
    expect(r.body.visibility).toBe('EVERYONE');
    expect(r.body.customer.companyName).toBe('Brand New Co');
    const again = await call(app, 'POST', '/projects', { body: { projectName: 'Same company', customer: { companyName: 'brand new co' } } });
    expect(again.body.customer.companyId).toBe(r.body.customer.companyId);
    await call(app, 'DELETE', `/projects/${r.body.projectId}`); await call(app, 'DELETE', `/projects/${again.body.projectId}`);
    await call(app, 'DELETE', `/companies/${r.body.customer.companyId}`);
  });

  it('PUT is partial and sets actual dates on status-category transitions', async () => {
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'Partial', taskDescription: '<p>d</p>', project: { projectId: ids.acme }, effortInMinutes: 30 } })).body;
    const r = await call(app, 'PUT', `/tasks/${t.taskId}`, { body: { taskName: 'Partial 2' }, query: { includeFields: 'startDateActual,dueDateActual' } });
    expect(r.body).toMatchObject({ taskName: 'Partial 2', taskDescription: '<p>d</p>', effortInMinutes: 30 });
    expect(r.body.startDateActual).toBeUndefined();
    const ip = await call(app, 'PUT', `/tasks/${t.taskId}`, { body: { status: { value: 2 } }, query: { includeFields: 'startDateActual,dueDateActual' } });
    const today = new Date().toISOString().slice(0, 10);
    expect(ip.body.startDateActual).toBe(today); expect(ip.body.dueDateActual).toBeUndefined();
    const dn = await call(app, 'PUT', `/tasks/${t.taskId}`, { body: { status: { value: 3 } }, query: { includeFields: 'startDateActual,dueDateActual' } });
    expect(dn.body.dueDateActual).toBe(today);
    const back = await call(app, 'PUT', `/tasks/${t.taskId}`, { body: { status: { value: 2 } }, query: { includeFields: 'dueDateActual' } });
    expect(back.body.dueDateActual).toBeUndefined();
    await call(app, 'DELETE', `/tasks/${t.taskId}`);
  });

  it('phases and projects also set actual dates on status transitions', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const proj = (await call(app, 'POST', '/projects', { body: { projectName: 'Actuals', customer: { companyName: 'Acme' } } })).body;
    const full = (id: number) => call(app, 'GET', `/projects/${id}`, { query: { includeFields: 'startDateActual,dueDateActual' } });
    expect((await full(proj.projectId)).body.startDateActual).toBeUndefined();
    await call(app, 'PUT', `/projects/${proj.projectId}`, { body: { status: { value: 2 } } });
    expect((await full(proj.projectId)).body).toMatchObject({ startDateActual: today });
    await call(app, 'PUT', `/projects/${proj.projectId}`, { body: { status: { value: 4 } } });
    expect((await full(proj.projectId)).body).toMatchObject({ startDateActual: today, dueDateActual: today });
    const ph = (await call(app, 'POST', '/phases', { body: { phaseName: 'P', project: { projectId: proj.projectId }, startDate: '2027-01-01', dueDate: '2027-01-02', status: { value: 2 } }, query: { includeFields: 'startDateActual,dueDateActual' } })).body;
    expect(ph).toMatchObject({ startDateActual: today }); expect(ph.dueDateActual).toBeUndefined();
    const done = (await call(app, 'PUT', `/phases/${ph.phaseId}`, { body: { status: { value: 3 } }, query: { includeFields: 'dueDateActual' } })).body;
    expect(done.dueDateActual).toBe(today);
    await call(app, 'DELETE', `/projects/${proj.projectId}`);
  });

  it('computed project metrics on a seeded project', async () => {
    const p = (await call(app, 'GET', `/projects/${ids.sample}`, { query: { includeAllFields: true } })).body;
    expect(p.progressPercentage).toBe(Math.round((5 / 16) * 100));   // 5 of 16 tasks completed
    expect(p.plannedDurationInDays).toBe(58);
    expect(p.currentPhases.map((x: any) => x.phaseName)).toEqual(['Pre-Kickoff', 'Kickoff', 'Setup and Launch']);
    expect(p.annualizedRecurringRevenue).toBe(10000);
    expect(p.projectFee).toBe(5000);
    expect(p.startDateActual).toBe('2026-09-19');
    expect(p.projectAgeInDays).toBeGreaterThan(0);
    expect(p.teamMembers.members.map((m: any) => m.firstName)).toEqual(['Karthik', 'Rachel', 'Richard', 'Paul']);
    expect(p.teamMembers.customers.map((m: any) => m.firstName)).toEqual(['Jordan', 'Maya']);
  });

  it('task action endpoints return only the changed collection', async () => {
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'Actions', project: { projectId: ids.acme } } })).body;
    const a = await call(app, 'POST', `/tasks/${t.taskId}/add-assignees`, { body: { members: [{ emailId: 'rachel@refold.example' }, { userId: ids.karthik }] } });
    expect(a.body.assignees.members.map((m: any) => m.firstName)).toEqual(['Rachel', 'Karthik']);
    expect(a.body.followers).toBeUndefined(); expect(a.body.phase).toBeUndefined(); expect(a.body.dependencies).toBeUndefined();
    const r = await call(app, 'POST', `/tasks/${t.taskId}/remove-assignees`, { body: { members: [{ userId: ids.karthik }] } });
    expect(r.body.assignees.members).toHaveLength(1);
    const self = await call(app, 'POST', `/tasks/${t.taskId}/add-dependencies`, { body: { dependencies: [{ taskId: t.taskId }] } });
    expect(self.status).toBe(400);
    const other = (await call(app, 'POST', '/tasks', { body: { taskName: 'Dep', project: { projectId: ids.acme } } })).body;
    await call(app, 'POST', `/tasks/${t.taskId}/add-dependencies`, { body: { dependencies: [{ taskId: other.taskId }] } });
    const cyc = await call(app, 'POST', `/tasks/${other.taskId}/add-dependencies`, { body: { dependencies: [{ taskId: t.taskId }] } });
    expect(cyc.status).toBe(400);
    const wrongProject = await call(app, 'POST', `/tasks/${t.taskId}/move-phase`, { body: { phase: { phaseId: (await call(app, 'GET', '/phases', { query: { projectId: ids.globex } })).body.data[0].phaseId } } });
    expect(wrongProject.status).toBe(400);
    await call(app, 'DELETE', `/tasks/${t.taskId}`); await call(app, 'DELETE', `/tasks/${other.taskId}`);
  });

  it('subtasks inherit the parent phase and are deleted with the parent', async () => {
    const parent = (await call(app, 'POST', '/tasks', { body: { taskName: 'Parent', project: { projectId: ids.acme } } })).body;
    const sub = (await call(app, 'POST', '/tasks', { body: { taskName: 'Child', project: { projectId: ids.acme }, parent: { taskId: parent.taskId } }, query: { includeFields: 'parent,phase' } })).body;
    expect(sub.parent.taskId).toBe(parent.taskId);
    await call(app, 'DELETE', `/tasks/${parent.taskId}`);
    expect((await call(app, 'GET', `/tasks/${sub.taskId}`)).status).toBe(404);
  });

  it('fields: type is immutable, optionValues auto-increment and are not reused, NOTE tags are options', async () => {
    const f = (await call(app, 'POST', '/fields', { body: { fieldLabel: 'Immutable', fieldType: 'MULTIPLE_CHOICE', objectType: 'PROJECT', fieldOptions: [{ optionLabel: 'A', optionColor: 'RED' }, { optionLabel: 'B', optionColor: 'RED' }] } })).body;
    expect(f.fieldOptions.map((o: any) => o.optionValue)).toEqual([1, 2]);
    const change = await call(app, 'PUT', `/fields/${f.fieldId}`, { body: { fieldType: 'TEXT' } });
    expect(change.status).toBe(400); expect(change.body.errors[0].field).toBe('fieldType');
    expect((await call(app, 'POST', `/fields/${f.fieldId}/add-option`, { body: { optionLabel: 'C', optionColor: 'GREEN' } })).body.optionValue).toBe(3);
    expect((await call(app, 'POST', `/fields/${f.fieldId}/update-option`, { body: { optionValue: 42 } })).status).toBe(404);
    expect((await call(app, 'POST', '/fields', { body: { fieldLabel: 'Immutable', fieldType: 'TEXT', objectType: 'PROJECT' } })).status).toBe(400);
    const note = (await call(app, 'POST', '/fields', { body: { fieldLabel: 'Notes X', fieldType: 'NOTE', objectType: 'COMPANY', fieldOptions: [{ optionLabel: 'sales', optionColor: 'BLUE' }] } })).body;
    expect(note.fieldOptions[0].optionValue).toBe(1);
    expect((await call(app, 'POST', '/fields', { body: { fieldLabel: 'Bad note', fieldType: 'NOTE', objectType: 'TASK' } })).status).toBe(400);
    // fieldOptions are only listed on request for get/list
    expect((await call(app, 'GET', `/fields/${f.fieldId}`)).body.fieldOptions).toBeUndefined();
    expect((await call(app, 'GET', `/fields/${f.fieldId}`, { query: { includeFields: 'options' } })).body.fieldOptions).toHaveLength(3);
    // native UI rows never leak through the public API
    const all = (await call(app, 'GET', '/fields', { query: { pageSize: 100 } })).body.data;
    expect(all.some((x: any) => ['Effort', 'Progress', 'Priority', 'Status'].includes(x.fieldLabel))).toBe(false);
    await call(app, 'DELETE', `/fields/${f.fieldId}`); await call(app, 'DELETE', `/fields/${note.fieldId}`);
  });

  it('a company with projects cannot be deleted; notes validate the field and tags', async () => {
    const acme = (await call(app, 'GET', '/companies', { query: { 'companyName.eq': 'Acme' } })).body.data[0];
    expect((await call(app, 'DELETE', `/companies/${acme.companyId}`)).status).toBe(400);
    const textField = fieldIds['COMPANY:Industry'], noteField = fieldIds['COMPANY:Account Notes'];
    expect((await call(app, 'POST', `/companies/${acme.companyId}/add-notes`, { body: { fieldId: textField, noteText: 'x' } })).status).toBe(400);
    const badTag = await call(app, 'POST', `/companies/${acme.companyId}/add-notes`, { body: { fieldId: noteField, noteText: 'x', tagIds: [77] } });
    expect(badTag.status).toBe(400); expect(badTag.body.errors[0].field).toBe('tagIds');
    expect((await call(app, 'POST', `/companies/${acme.companyId}/add-notes`, { body: { fieldId: 999999, noteText: 'x' } })).status).toBe(404);
  });

  it('users: role, company, permission, capacity and holiday calendar are opt-in', async () => {
    const d = (await call(app, 'GET', `/users/${ids.karthik}`)).body;
    expect(d.role).toBeUndefined(); expect(d.capacityInMinutes).toBeUndefined();
    const i = (await call(app, 'GET', `/users/${ids.karthik}`, { query: { includeAllFields: true } })).body;
    expect(i).toMatchObject({ capacityInMinutes: 2400, company: { companyName: 'refold' }, role: { roleName: 'Implementation Consultant' } });
    expect(i.holidayCalendar.calenderName).toBeTruthy();
  });
});

describe('list engine', () => {
  it('paginates with tokens: totals, hasMore, nextPage URLs, token reuse, snapshot, expiry', async () => {
    const first = await call(app, 'GET', '/tasks', { query: { pageSize: 40, sortBy: 'taskName', sortOrder: 'ASC' } });
    expect(first.body.pagination).toMatchObject({ pageSize: 40, hasMore: true, totalRecordCount: 110 });
    expect(first.body.pagination.nextPage).toContain('http://localhost:4000/api/1.0/tasks?');
    expect(first.body.pagination.nextPage).toContain('sortBy=taskName');
    expect(first.body.pagination.nextPage).toContain(`pageToken=${first.body.pagination.nextPageToken}`);
    const seen: number[] = first.body.data.map((t: any) => t.taskId);
    let page = first, pages = 1;
    while (page.body.pagination.hasMore) {
      const url = new URL(page.body.pagination.nextPage);
      const r = await app.inject({ method: 'GET', url: url.pathname + url.search, headers: { 'api-key': 'rl-mock-dev-key' } });
      page = { status: r.statusCode, body: r.json(), headers: {} };
      expect(page.status).toBe(200);
      seen.push(...page.body.data.map((t: any) => t.taskId)); pages++;
    }
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(110);
    expect(page.body.pagination.nextPageToken).toBeUndefined(); expect(page.body.pagination.nextPage).toBeUndefined();
    expect(page.body.pagination.hasMore).toBe(false);
    // token reuse returns the same page; other params are ignored in favour of the snapshot
    const tok = first.body.pagination.nextPageToken;
    const a = await call(app, 'GET', '/tasks', { query: { pageToken: tok } });
    const b = await call(app, 'GET', '/tasks', { query: { pageToken: tok, sortBy: 'dueDate', 'taskName.eq': 'zzz', pageSize: 3 } });
    expect(b.body.data.map((t: any) => t.taskId)).toEqual(a.body.data.map((t: any) => t.taskId));
    expect(a.body.data[0].taskId).toBe(seen[40]);
    // unknown and expired tokens
    const unknown = await call(app, 'GET', '/tasks', { query: { pageToken: 'not-a-token' } });
    expect(unknown.status).toBe(400); expect(unknown.body.errors[0].field).toBe('pageToken');
    await app.db.update(schema.pageTokens).set({ expiresAt: Date.now() - 1 }).where(eq(schema.pageTokens.token, tok));
    const expired = await call(app, 'GET', '/tasks', { query: { pageToken: tok } });
    expect(expired.status).toBe(400); expect(expired.body.errors[0].field).toBe('pageToken');
  });

  it('pageSize defaults to 100 and is capped at 100', async () => {
    const d = await call(app, 'GET', '/tasks');
    expect(d.body.data).toHaveLength(100); expect(d.body.pagination).toMatchObject({ pageSize: 100, hasMore: true, totalRecordCount: 110 });
    const big = await call(app, 'GET', '/tasks', { query: { pageSize: 5000 } });
    expect(big.body.pagination.pageSize).toBe(100);
    expect((await call(app, 'GET', '/tasks', { query: { pageSize: 0 } })).status).toBe(400);
    expect((await call(app, 'GET', '/tasks', { query: { pageSize: 'x' } })).body.errors[0].field).toBe('pageSize');
  });

  it('sortBy / sortOrder (default DESC), invalid sortBy is 400', async () => {
    const asc = names(await call(app, 'GET', '/tasks', { query: { sortBy: 'taskName', sortOrder: 'ASC', pageSize: 100 } }));
    expect(asc[0].toLowerCase() <= asc[1].toLowerCase()).toBe(true);
    const desc = names(await call(app, 'GET', '/tasks', { query: { sortBy: 'taskName' } }));
    expect(desc[0].toLowerCase() >= desc[1].toLowerCase()).toBe(true);
    const byDue = (await call(app, 'GET', '/tasks', { query: { sortBy: 'dueDate', sortOrder: 'ASC', pageSize: 100 } })).body.data.map((t: any) => t.dueDate).filter(Boolean);
    expect(byDue).toEqual([...byDue].sort());
    const proj = names(await call(app, 'GET', '/projects', { query: { sortBy: 'projectName', sortOrder: 'ASC' } }));
    expect(proj[0]).toBe('[Sample] Acme 2 week onboarding');
    const bad = await call(app, 'GET', '/tasks', { query: { sortBy: 'priority' } });
    expect(bad.status).toBe(400); expect(bad.body.errors[0].field).toBe('sortBy');
    expect((await call(app, 'GET', '/tasks', { query: { sortOrder: 'UP' } })).body.errors[0].field).toBe('sortOrder');
  });

  const T = (query: Record<string, any>) => call(app, 'GET', '/tasks', { query: { pageSize: 100, ...query } });

  it('string operators: eq, cn, nc, oneOf-style on ids', async () => {
    expect(names(await T({ 'taskName.eq': 'Kickoff call' })).sort()).toEqual(['Kickoff call', 'Kickoff call']);
    expect((await T({ 'taskName.cn': 'kick-off' })).body.data.every((t: any) => /kick-off/i.test(t.taskName))).toBe(true);
    const nc = await T({ 'taskName.nc': 'go' });
    expect(nc.body.data.some((t: any) => /go/i.test(t.taskName))).toBe(false);
    expect(nc.body.pagination.totalRecordCount).toBeGreaterThan(50);
  });

  it('numeric and date operators: eq gt lt ge le', async () => {
    const sso = (await T({ 'taskName.eq': 'Configure SSO', 'projectId.eq': ids.acme })).body.data[0];
    expect(sso).toMatchObject({ effortInMinutes: 360, dueDate: '2026-12-18' });
    expect((await T({ 'effortInMinutes.eq': 360 })).body.pagination.totalRecordCount).toBe(1);
    expect((await T({ 'effortInMinutes.gt': 359 })).body.pagination.totalRecordCount).toBe(1);
    expect((await T({ 'effortInMinutes.lt': 361 })).body.pagination.totalRecordCount).toBe(1);
    // only the operators the spec declares are accepted: effortInMinutes has eq/gt/lt but not ge/le
    expect((await T({ 'effortInMinutes.ge': 360 })).body.errors[0].field).toBe('effortInMinutes.ge');
    const eq = await T({ 'dueDate.eq': '2026-12-18' });
    expect(eq.body.data.every((t: any) => t.dueDate === '2026-12-18')).toBe(true); expect(eq.body.data.length).toBeGreaterThan(0);
    const lt = await T({ 'dueDate.lt': '2026-09-20' });
    expect(lt.body.data.every((t: any) => t.dueDate < '2026-09-20')).toBe(true);
    const gt = await T({ 'dueDate.gt': '2027-01-27' });
    expect(gt.body.data.every((t: any) => t.dueDate > '2027-01-27')).toBe(true); expect(gt.body.data.length).toBeGreaterThan(0);
    expect((await T({ 'dueDate.ge': '2027-01-29' })).body.data.every((t: any) => t.dueDate >= '2027-01-29')).toBe(true);
    expect((await T({ 'dueDate.le': '2026-09-19' })).body.data.every((t: any) => t.dueDate <= '2026-09-19')).toBe(true);
    expect((await T({ 'startDate.ge': '2026-12-01', 'startDate.le': '2026-12-02' })).body.data.every((t: any) => t.startDate >= '2026-12-01' && t.startDate <= '2026-12-02')).toBe(true);
    const created = (await call(app, 'GET', '/tasks', { query: { pageSize: 1, sortBy: 'taskName' } })).body.data[0].createdAt;
    expect((await T({ 'createdAt.gt': created - 1 })).body.pagination.totalRecordCount).toBeGreaterThan(0);
    expect((await T({ 'createdAt.lt': 1 })).body.pagination.totalRecordCount).toBe(0);
    expect((await T({ 'updatedAt.le': Date.now() + 1000 })).body.pagination.totalRecordCount).toBe(110);
    expect((await T({ 'dueDate.lt': 'tomorrow' })).body.errors[0].field).toBe('dueDate.lt');
  });

  it('id and status operators: eq oneOf noneOf; assignee, project status', async () => {
    expect((await T({ 'projectId.eq': ids.acme })).body.pagination.totalRecordCount).toBe(24);
    expect((await T({ 'projectId.eq': ids.globex })).body.pagination.totalRecordCount).toBe(14);
    const phases = (await call(app, 'GET', '/phases', { query: { projectId: ids.acme } })).body.data;
    const eng = phases.find((p: any) => p.phaseName === 'Engineering setup');
    expect((await T({ 'phaseId.eq': eng.phaseId, includeFields: 'phase' })).body.pagination.totalRecordCount).toBe(8);
    expect((await T({ 'task.status.eq': 5 })).body.pagination.totalRecordCount).toBe(3);
    expect((await T({ 'task.status.oneOf': '4,5' })).body.pagination.totalRecordCount).toBe(3);
    const none = await T({ 'task.status.noneOf': '1,2,3,4' });
    expect(none.body.data.every((t: any) => t.status.value === 5)).toBe(true);
    expect((await T({ 'assignee.userId.eq': ids.priya })).body.data.length).toBeGreaterThan(0);
    const oneOf = await T({ 'assignee.userId.oneOf': `${ids.priya},${ids.rachel}`, includeFields: 'assignees' });
    expect(oneOf.body.data.every((t: any) => t.assignees.members.some((m: any) => [ids.priya, ids.rachel].includes(m.userId)))).toBe(true);
    const noneOf = await T({ 'assignee.userId.noneOf': `${ids.rachel}`, includeFields: 'assignees' });
    expect(noneOf.body.data.some((t: any) => t.assignees.members.some((m: any) => m.userId === ids.rachel))).toBe(false);
    expect((await T({ 'project.status.eq': 1 })).body.pagination.totalRecordCount).toBe(0);
    expect((await T({ 'project.status.oneOf': '2,3' })).body.pagination.totalRecordCount).toBe(110);
    expect((await T({ 'externalReferenceId.eq': 'nope' })).body.pagination.totalRecordCount).toBe(0);
  });

  it('match=all (default) vs match=any', async () => {
    const all = await T({ 'taskName.eq': 'Kickoff call', 'projectId.eq': ids.acme });
    expect(all.body.pagination.totalRecordCount).toBe(1);
    const any = await T({ 'taskName.eq': 'Kickoff call', 'projectId.eq': ids.globex, match: 'any' });
    expect(any.body.pagination.totalRecordCount).toBe(14 + 2 - 0);      // all Globex tasks + the two "Kickoff call" tasks
    expect((await T({ match: 'some' })).body.errors[0].field).toBe('match');
  });

  it('unknown filters and operators are 400 with the parameter as field', async () => {
    for (const q of ['bogus.eq', 'taskName.matches', 'dueDate.cn', 'assignee.eq', 'task.field.1.value.x']) {
      const r = await T({ [q]: 'x' });
      expect(r.status, q).toBe(400); expect(r.body.errors[0].field, q).toBe(q);
    }
    // a project filter on the tasks endpoint, or a field of another object type
    expect((await T({ 'project.field.1.value': 'x' })).status).toBe(400);
  });

  it('archived tasks are hidden unless includeArchive.eq=true', async () => {
    const t = (await T({ 'taskName.eq': 'Collect IdP metadata', 'projectId.eq': ids.globex })).body.data[0];
    const user = await app.db.query.users.findFirst({ where: eq(schema.users.id, ids.shrey) });
    const ctx = { db: app.db, bus: app.bus, config: app.config, actor: actorOf({ userId: user!.id, emailId: user!.email, firstName: user!.firstName, lastName: user!.lastName }, 'ui') };
    await updateTask(ctx, t.taskId, { archived: true });
    expect((await T({ 'projectId.eq': ids.globex })).body.pagination.totalRecordCount).toBe(13);
    expect((await T({ 'projectId.eq': ids.globex, 'includeArchive.eq': true })).body.pagination.totalRecordCount).toBe(14);
    expect((await T({ 'projectId.eq': ids.globex, 'includeArchive.eq': false })).body.pagination.totalRecordCount).toBe(13);
    expect((await call(app, 'GET', `/tasks/${t.taskId}`, { query: { includeAllFields: true } })).body.archived).toBe(true);
    await updateTask(ctx, t.taskId, { archived: false });
  });

  it('includeFields / includeAllFields shape responses', async () => {
    const base = (await T({ pageSize: 1 })).body.data[0];
    for (const k of ['phase', 'assignees', 'followers', 'dependencies', 'type', 'priority', 'parent', 'billable', 'startDateActual']) expect(base[k], k).toBeUndefined();
    expect(Object.keys(base)).toContain('fields');
    const some = (await T({ pageSize: 1, includeFields: 'phase,assignees,type' })).body.data[0];
    expect(some.phase).toBeDefined(); expect(some.assignees).toBeDefined(); expect(some.type).toBeDefined(); expect(some.followers).toBeUndefined();
    const all = (await T({ pageSize: 1, includeAllFields: true })).body.data[0];
    for (const k of ['phase', 'assignees', 'followers', 'dependencies', 'type', 'billable', 'csatEnabled']) expect(all[k], k).toBeDefined();
    const bad = await T({ includeFields: 'phase,nonsense' });
    expect(bad.status).toBe(400); expect(bad.body.errors[0].field).toBe('includeFields');
    const proj = (await call(app, 'GET', '/projects', { query: { includeFields: 'progressPercentage,metrics' } })).body.data[0];
    expect(proj.progressPercentage).toBeDefined(); expect(proj.financials.metrics).toBeDefined(); expect(proj.trackedHours).toBeUndefined();
    expect((await call(app, 'GET', '/projects')).body.data[0].financials.metrics).toBeUndefined();
    const co = (await call(app, 'GET', '/companies')).body.data[0];
    expect(co.companyUrl).toBeUndefined(); expect(co.notes).toBeUndefined();
  });

  it('project filters: customerId, companyId, teamMemberId, status, contractType, dates, ARR, name', async () => {
    const P = (q: Record<string, any>) => call(app, 'GET', '/projects', { query: q });
    const acme = (await call(app, 'GET', '/companies', { query: { 'companyName.eq': 'Acme' } })).body.data[0].companyId;
    expect(names(await P({ 'customerId.eq': acme })).sort()).toEqual(['Acme Onboarding', '[Sample] Acme 2 week onboarding', 'Test Opportunity', 'Test Project For Acme 2'].sort());
    expect((await P({ 'companyId.oneOf': `${acme}` })).body.pagination.totalRecordCount).toBe(4);
    expect((await P({ 'companyId.noneOf': `${acme}` })).body.pagination.totalRecordCount).toBe(3);
    expect((await P({ 'status.eq': 1 })).body.pagination.totalRecordCount).toBe(3);
    expect((await P({ 'status.oneOf': '2,3' })).body.pagination.totalRecordCount).toBe(4);
    expect((await P({ 'status.noneOf': '1' })).body.pagination.totalRecordCount).toBe(4);
    expect((await P({ 'teamMemberId.eq': ids.priya })).body.pagination.totalRecordCount).toBe(2);
    expect((await P({ 'projectName.cn': 'sample' })).body.pagination.totalRecordCount).toBe(2);
    expect((await P({ 'projectName.nc': 'sample' })).body.pagination.totalRecordCount).toBe(5);
    expect((await P({ 'dueDate.lt': '2026-12-31' })).body.pagination.totalRecordCount).toBe(3);
    expect((await P({ 'annualizedRecurringRevenue.gt': 5000 })).body.pagination.totalRecordCount).toBe(1);
    expect((await P({ 'projectFee.eq': 5000 })).body.pagination.totalRecordCount).toBe(1);
    expect((await P({ 'contractType.eq': 'FIXED_FEE' })).body.pagination.totalRecordCount).toBe(1);
    expect((await P({ 'contractType.oneOf': 'FIXED_FEE,SUBSCRIPTION' })).body.pagination.totalRecordCount).toBe(1);
    expect((await P({ 'contractType.eq': 'BARTER' })).status).toBe(400);
    // archived projects are hidden unless includeArchive.eq=true
    const created = (await call(app, 'POST', '/projects', { body: { projectName: 'Arch', customer: { companyId: acme } } })).body;
    await call(app, 'POST', `/projects/${created.projectId}/archive`);
    expect((await P({ 'projectName.eq': 'Arch' })).body.pagination.totalRecordCount).toBe(0);
    expect((await P({ 'projectName.eq': 'Arch', 'includeArchive.eq': true })).body.pagination.totalRecordCount).toBe(1);
    await call(app, 'DELETE', `/projects/${created.projectId}`);
  });

  it('custom-field filters: value, contains, notContains, greaterThan/lessThan(+Equal), isEmpty, isNotEmpty, isNot, isTrue, isFalse, oneOf, noneOf', async () => {
    const P = (q: Record<string, any>) => call(app, 'GET', '/projects', { query: q });
    const type = fieldIds['PROJECT:Project type'], eng = fieldIds['PROJECT:Needs engineering'], value = fieldIds['PROJECT:Contract value'];
    const date = fieldIds['PROJECT:Go-live date'], region = fieldIds['PROJECT:Region'];
    const n = async (q: Record<string, any>) => names(await P(q)).sort();
    expect(await n({ [`project.field.${type}.value`]: 1 })).toEqual(['Acme Onboarding', 'Globex Rollout']);
    expect(await n({ [`project.field.${type}.isNot`]: 1 })).toHaveLength(5);
    expect(await n({ [`project.field.${type}.isEmpty`]: '' })).toHaveLength(5);
    expect(await n({ [`project.field.${type}.isNotEmpty`]: '' })).toHaveLength(2);
    expect(await n({ [`project.field.${region}.oneOf`]: '2,3' })).toEqual(['Globex Rollout']);
    expect(await n({ [`project.field.${region}.noneOf`]: '2,3' })).toHaveLength(6);
    expect(await n({ [`project.field.${eng}.isTrue`]: '' })).toEqual(['Acme Onboarding']);
    expect(await n({ [`project.field.${eng}.isFalse`]: '' })).toHaveLength(6);
    expect(await n({ [`project.field.${value}.greaterThan`]: 48000 })).toEqual(['Globex Rollout']);
    expect(await n({ [`project.field.${value}.lessThan`]: 72000 })).toEqual(['Acme Onboarding']);
    expect(await n({ [`project.field.${value}.greaterThanEqual`]: 48000 })).toEqual(['Acme Onboarding', 'Globex Rollout']);
    expect(await n({ [`project.field.${value}.lessThanEqual`]: 48000 })).toEqual(['Acme Onboarding']);
    expect(await n({ [`project.field.${date}.value`]: '2027-01-29' })).toEqual(['Acme Onboarding']);
    expect(await n({ [`project.field.${date}.lessThanEqual`]: '2027-12-31' })).toEqual(['Acme Onboarding']);
    expect(await n({ [`project.field.${type}.value`]: 1, [`project.field.${region}.value`]: 1 })).toEqual(['Acme Onboarding']);
    expect(await n({ [`project.field.${type}.value`]: 1, [`project.field.${region}.value`]: 2, match: 'any' })).toEqual(['Acme Onboarding', 'Globex Rollout']);
    // text and multi-select on tasks
    const jira = fieldIds['TASK:Jira key'], tags = fieldIds['TASK:Tags'];
    expect(names(await call(app, 'GET', '/tasks', { query: { [`task.field.${jira}.contains`]: 'SCRUM' } }))).toEqual(['Configure SSO']);
    expect((await call(app, 'GET', '/tasks', { query: { [`task.field.${jira}.notContains`]: 'SCRUM' } })).body.pagination.totalRecordCount).toBe(109);
    expect(names(await call(app, 'GET', '/tasks', { query: { [`task.field.${tags}.oneOf`]: '2', pageSize: 100 } }))).toEqual(['Build webhook receiver']);
    // wrong object type or operator
    expect((await P({ [`task.field.${tags}.value`]: 1 })).status).toBe(400);
    expect((await P({ [`project.field.${type}.equals`]: 1 })).body.errors[0].field).toBe(`project.field.${type}.equals`);
  });

  it('every filter and sort parameter declared by the spec for the 6 list operations is accepted', async () => {
    const ops: Array<[string, string, Record<string, string>]> = [
      ['get-all-projects', '/projects', {}], ['get-all-tasks', '/tasks', {}], ['get-all-phases', '/phases', { projectId: String(ids.acme) }],
      ['get-all-users', '/users', {}], ['get-all-fields', '/fields', {}], ['get-all-companies', '/companies', {}],
    ];
    for (const [opId, path, extra] of ops) {
      const op = app.spec.operations.find((o) => o.operationId === opId)!;
      const params = (op.op.parameters as any[]).filter((p) => p.in === 'query' && p.name.includes('.'));
      expect(params.length).toBeGreaterThan(2);
      for (const p of params) {
        const sch = p.schema ?? {};
        const numeric = /(budgetedHours|allocatedHours|customers|effort|progress|annualized|projectFee|capacity)/.test(p.name);
        const ex = numeric ? '1' : Array.isArray(sch.items?.enum) ? sch.items.enum[0] : sch.enum?.[0] ?? (sch.type === 'boolean' ? 'true' : /At\./.test(p.name) || sch.format === 'int64' ? '1' : /date|Date/.test(p.name) ? '2026-01-01' : sch.type === 'number' || sch.type === 'integer' ? '1' : /Id|status|userId|accountOwner/.test(p.name) ? '1' : 'x');
        const r = await call(app, 'GET', path, { query: { ...extra, [p.name]: ex } });
        expect(r.status, `${opId} ${p.name}=${ex} -> ${JSON.stringify(r.body)}`).toBe(200);
      }
      const sortBy = (op.op.parameters as any[]).find((p) => p.name === 'sortBy')?.schema.enum ?? [];
      for (const s of sortBy) expect((await call(app, 'GET', path, { query: { ...extra, sortBy: s, sortOrder: 'ASC' } })).status, `${opId} sortBy ${s}`).toBe(200);
      const inc = (op.op.parameters as any[]).find((p) => p.name === 'includeFields')?.schema.items.enum ?? [];
      expect((await call(app, 'GET', path, { query: { ...extra, includeFields: inc.join(',') } })).status, `${opId} includeFields`).toBe(200);
    }
  });

  it('users, companies, fields and phases lists', async () => {
    expect(names(await call(app, 'GET', '/users', { query: { 'type.eq': 'PARTNER', sortBy: 'firstName', sortOrder: 'ASC' } }))).toEqual(['Leo', 'Nina']);
    expect((await call(app, 'GET', '/users', { query: { 'type.oneOf': 'CUSTOMER,PARTNER' } })).body.pagination.totalRecordCount).toBe(6);
    expect((await call(app, 'GET', '/users', { query: { 'status.eq': 'INVITED' } })).body.pagination.totalRecordCount).toBe(1);
    expect((await call(app, 'GET', '/users', { query: { 'capacityInMinutes.eq': 2400 } })).body.pagination.totalRecordCount).toBe(10);
    expect((await call(app, 'GET', '/users', { query: { 'email.cn': 'acme.example' } })).body.pagination.totalRecordCount).toBe(2);
    expect((await call(app, 'GET', '/users', { query: { 'firstName.eq': 'Rachel', 'lastName.eq': '' } })).body.pagination.totalRecordCount).toBe(1);
    expect((await call(app, 'GET', '/companies', { query: { 'accountOwner.eq': ids.karthik } })).body.pagination.totalRecordCount).toBe(1);
    expect((await call(app, 'GET', '/fields', { query: { 'objectType.eq': 'TASK' } })).body.pagination.totalRecordCount).toBe(6);
    expect((await call(app, 'GET', '/fields', { query: { 'fieldType.eq': 'RATING' } })).body.pagination.totalRecordCount).toBe(1);
    expect((await call(app, 'GET', '/fields', { query: { 'enabled.eq': false } })).body.pagination.totalRecordCount).toBe(0);
    const ph = await call(app, 'GET', '/phases', { query: { projectId: ids.sample, sortBy: 'startDate', sortOrder: 'ASC' } });
    expect(names(ph)).toEqual(['Pre-Kickoff', 'Kickoff', 'Setup and Launch', 'Post Launch']);
    expect(ph.body.data.map((p: any) => p.status.label)).toEqual(['In progress', 'In progress', 'In progress', 'To do']);
    expect((await call(app, 'GET', '/phases')).body.errors[0].field).toBe('projectId');
    expect((await call(app, 'GET', '/phases', { query: { projectId: 999999 } })).status).toBe(404);
    expect((await call(app, 'GET', '/phases', { query: { projectId: ids.sample, 'phaseName.cn': 'launch' } })).body.pagination.totalRecordCount).toBe(2);
  });
});
