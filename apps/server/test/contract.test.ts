import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp, call, responseValidator, type Res } from './helpers.js';
import { handlers } from '../src/api/handlers.js';
import { schema } from '../src/db/client.js';

/**
 * Contract suite: every implemented operation is called with a valid request against seeded data and its
 * response is validated against the operation's success schema in the OpenAPI spec.
 */
let app: FastifyInstance;
let validate: ReturnType<typeof responseValidator>;
const covered = new Set<string>();
const ids: Record<string, number> = {};

beforeAll(async () => {
  app = await testApp();
  validate = responseValidator(app);
  const u = (await call(app, 'GET', '/users', { query: { pageSize: 100 } })).body.data;
  ids.shrey = u.find((x: any) => x.firstName === 'Shrey').userId;
  ids.karthik = u.find((x: any) => x.firstName === 'Karthik').userId;
  ids.priya = u.find((x: any) => x.firstName === 'Priya').userId;
  ids.jordan = u.find((x: any) => x.firstName === 'Jordan').userId;
  const projects = (await call(app, 'GET', '/projects', { query: { pageSize: 100 } })).body.data;
  ids.acme = projects.find((p: any) => p.projectName === 'Acme Onboarding').projectId;
});
afterAll(async () => { await app.close(); });

async function expectOp(operationId: string, status: number, res: Res) {
  covered.add(operationId);
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  if (status === 204) { expect(res.body).toBeUndefined(); return; }
  const v = validate(operationId, status, res.body);
  expect(v.ok, `${operationId}: ${JSON.stringify(v.errors?.[0])} in ${JSON.stringify(res.body).slice(0, 400)}`).toBe(true);
}

describe('contract: spec-valid responses for every implemented operation', () => {
  it('users', async () => {
    await expectOp('get-all-users', 200, await call(app, 'GET', '/users', { query: { includeAllFields: true } }));
    await expectOp('get-user', 200, await call(app, 'GET', `/users/${ids.shrey}`, { query: { includeFields: 'role,company,permission,holidayCalendar,capacityInMinutes,profilePictureUrl' } }));
  });

  it('companies and notes', async () => {
    const fieldRes = await call(app, 'GET', '/fields', { query: { 'objectType.eq': 'COMPANY', includeFields: 'options' } });
    const note = fieldRes.body.data.find((f: any) => f.fieldType === 'NOTE');
    const text = fieldRes.body.data.find((f: any) => f.fieldType === 'TEXT');
    const c = await call(app, 'POST', '/companies', { body: { companyName: 'Contract Co', companyUrl: 'https://contract.example', accountOwner: { emailId: 'karthik.ramaiah@refold.example' }, fields: [{ fieldId: text.fieldId, fieldValue: 'Fintech' }], notes: [{ fieldId: note.fieldId, noteTitle: 'Hello', noteText: 'World', tagIds: [1] }] }, query: { includeAllFields: true } });
    await expectOp('create-company', 201, c);
    expect(c.body.notes).toHaveLength(1);
    ids.company = c.body.companyId;
    await expectOp('get-company', 200, await call(app, 'GET', `/companies/${ids.company}`, { query: { includeFields: 'companyUrl,notes' } }));
    await expectOp('get-all-companies', 200, await call(app, 'GET', '/companies', { query: { includeAllFields: true } }));
    await expectOp('update-company', 200, await call(app, 'PUT', `/companies/${ids.company}`, { body: { description: 'Updated', visibility: 'MEMBERS' } }));
    const n = await call(app, 'POST', `/companies/${ids.company}/add-notes`, { body: { fieldId: note.fieldId, noteTitle: 'Q1 Planning', noteText: 'Initial contact', tagIds: [1, 2] } });
    await expectOp('create-company-note', 201, n);
    expect(n.body.tags.map((t: any) => t.label)).toEqual(['sales', 'support']);
    expect((await call(app, 'GET', `/companies/${ids.company}`)).body.notes).toBeUndefined();
    expect((await call(app, 'GET', `/companies/${ids.company}`, { query: { includeFields: 'notes' } })).body.notes).toHaveLength(2);
  });

  it('fields and options', async () => {
    const f = await call(app, 'POST', '/fields', { body: { fieldLabel: 'Contract choice', fieldType: 'SINGLE_CHOICE', objectType: 'TASK', fieldOptions: [{ optionLabel: 'One', optionColor: 'RED' }] } });
    await expectOp('create-field', 201, f);
    ids.field = f.body.fieldId;
    await expectOp('get-field', 200, await call(app, 'GET', `/fields/${ids.field}`, { query: { includeFields: 'options' } }));
    await expectOp('get-all-fields', 200, await call(app, 'GET', '/fields', { query: { includeAllFields: true } }));
    await expectOp('update-field', 200, await call(app, 'PUT', `/fields/${ids.field}`, { body: { fieldDescription: 'desc', enabled: true } }));
    const o = await call(app, 'POST', `/fields/${ids.field}/add-option`, { body: { optionLabel: 'Two', optionColor: 'BLUE' } });
    await expectOp('add-field-option', 201, o);
    expect(o.body.optionValue).toBe(2);
    await expectOp('update-field-option', 200, await call(app, 'POST', `/fields/${ids.field}/update-option`, { body: { optionValue: 2, optionLabel: 'Deux' } }));
  });

  it('projects, placeholders and templates', async () => {
    const templates = await app.db.select().from(schema.templates);
    const simple = templates.find((t) => t.name === 'Simple Onboarding')!;
    const created = await call(app, 'POST', '/projects', {
      body: {
        projectName: 'Contract Project', customer: { companyName: 'Contract Co' }, owner: { emailId: 'shrey.jariwala@refold.example' },
        startDate: '2027-03-01', visibility: 'MEMBERS', annualizedRecurringRevenue: 1200, projectFee: 600,
        teamMembers: { members: [{ userId: ids.karthik }], customers: [{ userId: ids.jordan }] },
        sources: [{ templateId: simple.id, startDate: '2027-03-01', prefix: 'T1' }],
        financials: { contractType: 'FIXED_FEE', fixedFeeContract: { fixedFee: 600 } },
      },
      query: { includeAllFields: true },
    });
    await expectOp('create-project', 201, created);
    ids.project = created.body.projectId;
    expect(created.body.dueDate).toBe('2027-04-04');
    expect(created.body.sources[0].templateName).toBe('Simple Onboarding');
    await expectOp('get-project', 200, await call(app, 'GET', `/projects/${ids.project}`, { query: { includeAllFields: true } }));
    await expectOp('get-all-projects', 200, await call(app, 'GET', '/projects', { query: { includeFields: 'currentPhase,metrics,sources,plannedDuration' } }));
    await expectOp('update-project', 200, await call(app, 'PUT', `/projects/${ids.project}`, { body: { projectName: 'Contract Project 2', status: { value: 2 } } }));
    await expectOp('add-members', 200, await call(app, 'POST', `/projects/${ids.project}/add-members`, { body: { members: [{ emailId: 'priya.raman@refold.example' }] } }));
    await expectOp('remove-members', 200, await call(app, 'POST', `/projects/${ids.project}/remove-members`, { body: { members: [{ userId: ids.priya }] } }));
    const ph = await call(app, 'POST', `/projects/${ids.project}/get-placeholders`);
    await expectOp('get-placeholders', 200, ph);
    expect(ph.body.data.length).toBeGreaterThan(0);
    const phId = ph.body.data[0].placeholderId;
    const as = await call(app, 'POST', `/projects/${ids.project}/assign-placeholders`, { body: [{ placeholderId: phId, user: { userId: ids.priya } }] });
    await expectOp('assign-placeholders', 200, as);
    expect(as.body.placeholders.find((p: any) => p.placeholder.placeholderId === phId).placeholderStatus).toBe('ASSIGNED');
    await expectOp('unassign-placeholders', 200, await call(app, 'POST', `/projects/${ids.project}/unassign-placeholders`, { body: [{ placeholderId: phId }] }));
    const other = templates.find((t) => t.name === '[SAMPLE] Simple Template')!;
    const imp = await call(app, 'POST', `/projects/${ids.project}/import-template`, { body: [{ templateId: other.id, startDate: '2027-03-15', prefix: 'S' }] });
    await expectOp('import-template', 200, imp);
    expect(imp.body.sources).toHaveLength(2);
  });

  it('phases', async () => {
    const created = await call(app, 'POST', '/phases', { body: { phaseName: 'Contract phase', project: { projectId: ids.project }, startDate: '2027-04-05', dueDate: '2027-04-09', phaseDescription: 'd' }, query: { includeAllFields: true } });
    await expectOp('create-phase', 201, created);
    ids.phase = created.body.phaseId;
    await expectOp('get-phase', 200, await call(app, 'GET', `/phases/${ids.phase}`, { query: { includeFields: 'startDateActual,dueDateActual,budgets' } }));
    await expectOp('get-all-phases', 200, await call(app, 'GET', '/phases', { query: { projectId: ids.project, includeAllFields: true } }));
    const u = await call(app, 'PUT', `/phases/${ids.phase}`, { body: { status: { value: 3 }, private: true } });
    await expectOp('update-phase', 200, u);
  });

  it('tasks and task actions', async () => {
    const created = await call(app, 'POST', '/tasks', {
      body: {
        taskName: 'Contract task', taskDescription: '<p>hi</p>', project: { projectId: ids.project }, phase: { phaseId: ids.phase }, startDate: '2027-04-05', dueDate: '2027-04-06',
        effortInMinutes: 90, progress: 10, type: 'MILESTONE', assignees: { members: [{ userId: ids.karthik }] }, followers: { members: [{ emailId: 'priya.raman@refold.example' }] },
        fields: [{ fieldId: ids.field, fieldValue: 1 }], externalReferenceId: 'ext-1', private: true,
      }, query: { includeAllFields: true },
    });
    await expectOp('create-task', 201, created);
    ids.task = created.body.taskId;
    const sibling = await call(app, 'POST', '/tasks', { body: { taskName: 'Sibling', project: { projectId: ids.project } } });
    expect(sibling.status).toBe(201);
    ids.sibling = sibling.body.taskId;
    await expectOp('get-task', 200, await call(app, 'GET', `/tasks/${ids.task}`, { query: { includeAllFields: true } }));
    await expectOp('get-all-tasks', 200, await call(app, 'GET', '/tasks', { query: { includeAllFields: true, pageSize: 20 } }));
    await expectOp('update-task', 200, await call(app, 'PUT', `/tasks/${ids.task}`, { body: { taskName: 'Contract task v2', status: { value: 2 }, atRisk: true, taskPrivateNote: '<p>note</p>' } }));
    await expectOp('add-assignee-to-task', 200, await call(app, 'POST', `/tasks/${ids.task}/add-assignees`, { body: { members: [{ userId: ids.priya }] } }));
    await expectOp('remove-assignees-from-task', 200, await call(app, 'POST', `/tasks/${ids.task}/remove-assignees`, { body: { members: [{ userId: ids.priya }] } }));
    await expectOp('add-followers-to-task', 200, await call(app, 'POST', `/tasks/${ids.task}/add-followers`, { body: { members: [{ userId: ids.shrey }] } }));
    await expectOp('remove-followers-from-task', 200, await call(app, 'POST', `/tasks/${ids.task}/remove-followers`, { body: { members: [{ userId: ids.shrey }] } }));
    await expectOp('add-dependencies-to-task', 200, await call(app, 'POST', `/tasks/${ids.task}/add-dependencies`, { body: { dependencies: [{ taskId: ids.sibling, dependencyType: 'FINISH_TO_START' }] } }));
    await expectOp('remove-dependencies-from-task', 200, await call(app, 'POST', `/tasks/${ids.task}/remove-dependencies`, { body: { dependencies: [{ taskId: ids.sibling }] } }));
    const mv = await call(app, 'POST', `/tasks/${ids.sibling}/move-phase`, { body: { phase: { phaseId: ids.phase } } });
    await expectOp('move-task-to-given-phase', 200, mv);
    expect(mv.body.phase.phaseId).toBe(ids.phase);
  });

  it('deletes', async () => {
    await expectOp('delete-task', 204, await call(app, 'DELETE', `/tasks/${ids.task}`));
    await expectOp('delete-phase', 204, await call(app, 'DELETE', `/phases/${ids.phase}`));
    const arch = await call(app, 'POST', '/projects', { body: { projectName: 'To archive', customer: { companyId: ids.company } } });
    await expectOp('archiveProject', 204, await call(app, 'POST', `/projects/${arch.body.projectId}/archive`));
    expect((await call(app, 'GET', `/projects/${arch.body.projectId}`, { query: { includeFields: 'sources' } })).body.archived).toBe(true);
    await expectOp('delete-project', 204, await call(app, 'DELETE', `/projects/${ids.project}`));
    await call(app, 'DELETE', `/projects/${arch.body.projectId}`);
    await expectOp('delete-company', 204, await call(app, 'DELETE', `/companies/${ids.company}`));
    await expectOp('delete-field', 204, await call(app, 'DELETE', `/fields/${ids.field}`));
  });

  it('time tracking, time-offs and resource allocations', async () => {
    const created = await call(app, 'POST', '/time-entries', { body: { date: '2026-12-12', minutes: 90, activityName: 'Contract activity', notes: 'n', billable: false, category: { categoryName: 'Meeting' } }, query: { includeAllFields: true } });
    await expectOp('create-time-entry', 201, created);
    ids.entry = created.body.timeEntryId;
    await expectOp('get-time-entry', 200, await call(app, 'GET', `/time-entries/${ids.entry}`, { query: { includeAllFields: true } }));
    await expectOp('get-all-time-entries', 200, await call(app, 'GET', '/time-entries', { query: { includeAllFields: true, pageSize: 20, 'date.ge': '2026-09-01', sortBy: 'date' } }));
    await expectOp('search-time-entries', 200, await call(app, 'GET', '/time-entries/search', { query: { includeFields: 'notes,sourceType,status', 'activityName.cn': 'Contract', 'approvalStatus.eq': 'NOT_SUBMITTED' } }));
    await expectOp('get-time-entry-categories', 200, await call(app, 'GET', '/time-entries/categories'));
    await expectOp('update-time-entry', 200, await call(app, 'PUT', `/time-entries/${ids.entry}`, { body: { date: '2026-12-12', minutes: 120, notes: 'updated', activityName: 'Renamed' } }));
    await expectOp('delete-time-entry', 204, await call(app, 'DELETE', `/time-entries/${ids.entry}`));

    const off = await call(app, 'POST', '/time-offs', { body: { user: { userId: ids.priya }, startDate: '2027-02-01', endDate: '2027-02-02', type: 'FULL_DAY', note: 'Trip', notifyUsers: { projectOwners: true, others: [{ userId: ids.shrey }] } }, query: { includeAllFields: true } });
    await expectOp('create-timeoff', 201, off);
    await expectOp('get-timeoff', 200, await call(app, 'GET', `/time-offs/${off.body.timeOffId}`, { query: { includeFields: 'note,notifyUsers' } }));
    await expectOp('get-all-timeoffs', 200, await call(app, 'GET', '/time-offs', { query: { includeAllFields: true, 'type.oneOf': 'FULL_DAY,CUSTOM' } }));
    await expectOp('delete-timeoff', 204, await call(app, 'DELETE', `/time-offs/${off.body.timeOffId}`));

    const al = await call(app, 'GET', '/resource-allocations', { query: { startDate: '2026-09-01', endDate: '2027-03-01', includeFields: 'member,task,placeholder,duration' } });
    await expectOp('get-all-resource-allocations', 200, al);
    expect(al.body.data.length).toBeGreaterThan(5);
  });

  it('spaces and space documents', async () => {
    const sp = await call(app, 'POST', '/spaces', { body: { spaceName: 'Contract space', project: { projectId: ids.acme }, private: true } });
    await expectOp('create-space', 201, sp);
    ids.space = sp.body.spaceId;
    await expectOp('get-space', 200, await call(app, 'GET', `/spaces/${ids.space}`));
    await expectOp('get-all-spaces', 200, await call(app, 'GET', '/spaces', { query: { projectId: ids.acme, 'spaceName.cn': 'space' } }));
    await expectOp('update-space', 200, await call(app, 'PUT', `/spaces/${ids.space}`, { body: { spaceName: 'Contract space 2' } }));
    const doc = await call(app, 'POST', '/space-documents', { body: { spaceDocumentName: 'Doc', space: { spaceId: ids.space }, spaceDocumentType: 'EMBEDDED_DOCUMENT', url: 'https://example.com/doc' } });
    await expectOp('create-space-document', 201, doc);
    ids.doc = doc.body.spaceDocumentId;
    await expectOp('get-space-document', 200, await call(app, 'GET', `/space-documents/${ids.doc}`));
    await expectOp('get-all-space-documents', 200, await call(app, 'GET', '/space-documents', { query: { projectId: ids.acme, 'spaceId.eq': ids.space } }));
    await expectOp('update-space-document', 200, await call(app, 'PUT', `/space-documents/${ids.doc}`, { body: { spaceDocumentName: 'Doc 2', url: 'https://example.com/doc2' } }));
    await expectOp('delete-space-document', 204, await call(app, 'DELETE', `/space-documents/${ids.doc}`));
    await expectOp('delete-space', 204, await call(app, 'DELETE', `/spaces/${ids.space}`));
  });

  it('budgets, revenue recognition and invoices', async () => {
    const cfgs = await call(app, 'GET', '/custom-revenue-recognition-configs');
    await expectOp('get-all-custom-revenue-recognition-configs', 200, cfgs);
    const cfg = cfgs.body.data.find((c: any) => c.billingType === 'FIXED_FEE');
    await expectOp('get-custom-revenue-recognition-config', 200, await call(app, 'GET', `/custom-revenue-recognition-configs/${cfg.customRevenueRecognitionConfigId}`));
    const b = await call(app, 'POST', '/budgets', { body: { projectId: ids.acme, budgetName: 'Contract budget', startDate: '2026-12-01', endDate: '2027-03-01', billingType: 'FIXED_FEE', budgetAmount: 1000, budgetHours: 1.65, revenueRecognitionType: 'CUSTOM_REVENUE_RECOGNITION', customRevenueRecognitionConfigId: cfg.customRevenueRecognitionConfigId }, query: { includeAllFields: true } });
    await expectOp('create-budget', 201, b);
    ids.budget = b.body.budgetId;
    await expectOp('get-budget', 200, await call(app, 'GET', `/budgets/${ids.budget}`, { query: { includeAllFields: true } }));
    await expectOp('search-budgets', 200, await call(app, 'GET', '/budgets', { query: { includeAllFields: true, 'projectId.eq': ids.acme, sortBy: 'budgetName' } }));
    await expectOp('update-budget', 200, await call(app, 'PUT', `/budgets/${ids.budget}`, { body: { budgetName: 'Contract budget 2', revenueRecognitionType: 'MANUAL', budgetHours: 2.5 } }));
    await expectOp('update-budget-manual-revenue-recognition-configs', 200, await call(app, 'PUT', `/budgets/${ids.budget}/manual-revenue-recognition-configs`, { body: { manualRevenueRecognitionConfigs: [{ recognitionDate: '2026-12-31', recognisedPercentage: 50 }, { recognitionDate: '2027-01-31', recognisedRevenue: 500 }] }, query: { includeFields: 'manualRevenueRecognitionConfigs' } }));
    const ms = (await call(app, 'GET', '/tasks', { query: { 'projectId.eq': ids.acme, 'taskName.eq': 'Go-live' } })).body.data[0];
    await expectOp('update-budget-milestone-revenue-recognition-configs', 200, await call(app, 'PUT', `/budgets/${ids.budget}/milestone-revenue-recognition-configs`, { body: { milestoneRevenueRecognitionConfigs: [{ sourceType: 'TASK', sourceId: ms.taskId, recognisedPercentage: 100 }] }, query: { includeAllFields: true } }));
    await expectOp('delete-budget', 204, await call(app, 'DELETE', `/budgets/${ids.budget}`));

    const inv = await call(app, 'GET', '/invoices', { query: { includeAllFields: true } });
    await expectOp('search-invoices', 200, inv);
    expect(inv.body.data.length).toBeGreaterThanOrEqual(4);
    const iid = inv.body.data[0].invoiceId;
    await expectOp('get-invoice', 200, await call(app, 'GET', `/invoices/${iid}`, { query: { includeFields: 'notes,attachments' } }));
    await expectOp('get-invoice-line-items', 200, await call(app, 'GET', `/invoices/${iid}/lines`));
    await expectOp('get-invoice-payments', 200, await call(app, 'GET', `/invoices/${iid}/payments`));
  });

  it('covers every implemented operation', () => {
    const missing = Object.keys(handlers).filter((id) => !covered.has(id));
    expect(missing).toEqual([]);
    expect(Object.keys(handlers)).toHaveLength(79);
    expect(app.spec.operations.map((o) => o.operationId).filter((id) => !covered.has(id))).toEqual([]);
  });
});
