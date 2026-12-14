import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp, call } from './helpers.js';

let app: FastifyInstance;
const ids: Record<string, number> = {};
beforeAll(async () => {
  app = await testApp();
  const users = (await call(app, 'GET', '/users', { query: { pageSize: 100 } })).body.data;
  for (const n of ['Shrey', 'Karthik', 'Priya', 'Rachel']) ids[n] = users.find((u: any) => u.firstName === n).userId;
  const projects = (await call(app, 'GET', '/projects', { query: { pageSize: 100 } })).body.data;
  ids.acme2 = projects.find((p: any) => p.projectName === '[Sample] Acme 2 week onboarding').projectId;
  ids.modert = projects.find((p: any) => p.projectName === '[Sample] Modert 5 week onboarding').projectId;
  ids.acme = projects.find((p: any) => p.projectName === 'Acme Onboarding').projectId;
});
afterAll(async () => { await app.close(); });

const err = (r: any, status = 400) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body.errors[0]; };
const te = (body: any, query?: any) => call(app, 'POST', '/time-entries', { body, query });

describe('seed', () => {
  it('Acme 2 week project tracks exactly 2h 00m, with allocations and a default budget', async () => {
    const p = (await call(app, 'GET', `/projects/${ids.acme2}`, { query: { includeFields: 'trackedHours,trackedMinutes,allocatedHours,allocatedMinutes,billableMinutes' } })).body;
    expect(p).toMatchObject({ trackedHours: 2, trackedMinutes: 120 });
    expect(p.allocatedMinutes).toBeGreaterThan(0);
    const b = (await call(app, 'GET', '/budgets', { query: { 'projectId.eq': ids.acme2 } })).body.data;
    expect(b.find((x: any) => x.budgetName === 'Default Project Budget')).toMatchObject({ isDefault: true, billingType: 'FIXED_FEE' });
    // the default budget carries the tracked time (screenshot 09/12)
    expect(b.find((x: any) => x.isDefault).budgetFinancialsMetrics.trackedMinutes).toBe(120);
  });

  it('covers every billing type, custom configs, spaces with documents, time-offs, invoices with lines and payments', async () => {
    const budgets = (await call(app, 'GET', '/budgets', { query: { pageSize: 100 } })).body.data;
    expect(new Set(budgets.map((b: any) => b.billingType))).toEqual(new Set(['FIXED_FEE', 'TIME_AND_MATERIAL', 'SUBSCRIPTION', 'NON_BILLABLE']));
    expect(budgets.some((b: any) => b.revenueRecognitionType === 'CUSTOM_REVENUE_RECOGNITION' && b.customRevenueRecognitionConfigId)).toBe(true);
    expect((await call(app, 'GET', '/custom-revenue-recognition-configs')).body.data).toHaveLength(2);
    const spaces = (await call(app, 'GET', '/spaces', { query: { projectId: ids.acme2 } })).body.data;
    expect(spaces.length).toBeGreaterThanOrEqual(1);
    const docs = (await call(app, 'GET', '/space-documents', { query: { projectId: ids.modert } })).body.data;
    expect(docs.length).toBeGreaterThanOrEqual(2);
    expect((await call(app, 'GET', '/time-offs')).body.data.length).toBeGreaterThanOrEqual(3);
    const t = (await call(app, 'GET', '/time-entries', { query: { pageSize: 100 } })).body;
    expect(t.pagination.totalRecordCount).toBeGreaterThan(100);
    const dates = (await call(app, 'GET', '/time-entries', { query: { pageSize: 100, sortBy: 'date', sortOrder: 'ASC' } })).body.data.map((e: any) => e.date);
    expect(dates[0] >= '2026-09-01' && dates.at(-1)! <= '2026-12-31').toBe(true);
    const invs = (await call(app, 'GET', '/invoices', { query: { 'companyId.eq': (await call(app, 'GET', '/companies', { query: { 'companyName.eq': 'Acme' } })).body.data[0]?.companyId ?? 0 } })).body;
    expect(invs.data.length).toBe(2);
  });

  it('invoice amounts are derived from lines and payments', async () => {
    const inv = (await call(app, 'GET', '/invoices', { query: { 'invoiceNumber.eq': 'INV-1002' } })).body.data[0];
    expect(inv).toMatchObject({ subTotal: 15000, tax: 1200, amount: 16200, amountPaid: 8000, amountWrittenOff: 100, amountOutstanding: 8100, status: 'PARTIALLY_PAID' });
    expect(inv.notes).toBeUndefined();
    const lines = (await call(app, 'GET', `/invoices/${inv.invoiceId}/lines`)).body.data;
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ sourceType: 'PROJECT', sourceId: ids.acme, taxCode: { taxCodeRate: 8 } });
    const pays = (await call(app, 'GET', `/invoices/${inv.invoiceId}/payments`)).body.data;
    expect(pays.map((p: any) => p.paymentRecordType)).toEqual(['PAID', 'WRITE_OFF']);
    expect((await call(app, 'GET', `/invoices/${inv.invoiceId}`, { query: { includeFields: 'notes' } })).body).toHaveProperty('invoiceNumber', 'INV-1002');
    expect((await call(app, 'GET', '/invoices/999999/lines')).status).toBe(404);
  });
});

describe('time entries', () => {
  it('needs exactly one source', async () => {
    err(await te({ date: '2026-12-01', minutes: 30 }));
    err(await te({ date: '2026-12-01', minutes: 30, activityName: 'x', project: { projectId: ids.acme } }));
    err(await te({ date: '2026-12-01', minutes: 30, project: { projectId: ids.acme }, projectPhase: { phaseId: 1 } }));
    const ok = await te({ date: '2026-12-01', minutes: 30, project: { projectId: ids.acme } }, { includeFields: 'sourceType' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ sourceType: 'PROJECT', project: { projectId: ids.acme }, user: { userId: ids.Shrey }, billable: true });
    err(await te({ date: '2026-12-01', minutes: 30, task: { taskId: 999999 } }), 404);
  });

  it('task and phase sources resolve their project; sourceType follows the source', async () => {
    const task = (await call(app, 'GET', '/tasks', { query: { 'projectId.eq': ids.acme, 'taskName.eq': 'Go-live', includeAllFields: true } })).body.data[0];
    const r = await te({ date: '2027-01-04', minutes: 20, task: { taskId: task.taskId }, user: { emailId: 'priya.raman@refold.example' } }, { includeFields: 'sourceType' });
    expect(r.body).toMatchObject({ sourceType: 'MILESTONE', task: { taskId: task.taskId }, project: { projectId: ids.acme }, user: { userId: ids.Priya } });
    const ph = await te({ date: '2027-01-04', minutes: 20, projectPhase: { phaseId: task.phase.phaseId } }, { includeFields: 'sourceType' });
    expect(ph.body).toMatchObject({ sourceType: 'PHASE' });
    const ad = await te({ date: '2027-01-04', minutes: 20, activityName: 'Pre-sales' }, { includeFields: 'sourceType' });
    expect(ad.body).toMatchObject({ sourceType: 'ADHOC' });
    expect(ad.body.project).toBeUndefined();
  });

  it('validates minutes and caps a user\'s day at 1,440 minutes', async () => {
    expect(err(await te({ date: '2027-02-01', minutes: -5, activityName: 'x' }))).toMatchObject({ errorMessage: 'Bad Request: Minutes is negative', field: 'minutes' });
    err(await te({ date: '2027-02-01', minutes: 0, activityName: 'x' }));
    err(await te({ date: '2027-02-01', minutes: 1441, activityName: 'x' }));
    err(await te({ date: '2027-02-30', minutes: 10, activityName: 'x' }));
    const a = await te({ date: '2027-02-02', minutes: 1000, activityName: 'a', user: { userId: ids.Rachel } });
    expect(a.status).toBe(201);
    expect(err(await te({ date: '2027-02-02', minutes: 441, activityName: 'b', user: { userId: ids.Rachel } })).field).toBe('minutes');
    expect((await te({ date: '2027-02-02', minutes: 440, activityName: 'b', user: { userId: ids.Rachel } })).status).toBe(201);
    // another user is unaffected
    expect((await te({ date: '2027-02-02', minutes: 600, activityName: 'c', user: { userId: ids.Karthik } })).status).toBe(201);
    // update re-checks the cap, excluding the entry itself
    const up = (id: number, body: any) => call(app, 'PUT', `/time-entries/${id}`, { body });
    err(await up(a.body.timeEntryId, { date: '2027-02-02', minutes: 1001 }));
    expect((await up(a.body.timeEntryId, { date: '2027-02-02', minutes: 1000, notes: 'same' })).status).toBe(200);
  });

  it('update requires date and minutes; only editable fields change; delete is soft', async () => {
    const c = await te({ date: '2027-03-01', minutes: 60, activityName: 'Orig', notes: 'n1' }, { includeFields: 'notes' });
    const id = c.body.timeEntryId;
    expect(err(await call(app, 'PUT', `/time-entries/${id}`, { body: { minutes: 30 } })).field).toBe('date');
    expect(err(await call(app, 'PUT', `/time-entries/${id}`, { body: { date: '2027-03-01' } })).field).toBe('minutes');
    expect(err(await call(app, 'PUT', `/time-entries/${id}`, { body: { date: '2027-03-01', minutes: -1 } })).errorMessage).toBe('Bad Request: Minutes is negative');
    const u = await call(app, 'PUT', `/time-entries/${id}`, { body: { date: '2027-03-01', minutes: 45, activityName: 'New', billable: false, notes: 'n2', project: { projectId: ids.acme } }, query: { includeFields: 'notes' } });
    expect(u.body).toMatchObject({ minutes: 45, activityName: 'New', billable: false, notes: 'n2' });
    expect(u.body.project).toBeUndefined();
    expect((await call(app, 'DELETE', `/time-entries/${id}`)).status).toBe(204);
    expect((await call(app, 'GET', `/time-entries/${id}`)).status).toBe(404);
    const listed = (q: any) => call(app, 'GET', '/time-entries', { query: { 'activityName.eq': 'New', ...q } }).then((r) => r.body.data);
    expect(await listed({})).toHaveLength(0);
    const withDeleted = await listed({ 'includeDeleted.eq': true, includeFields: 'deleted' });
    expect(withDeleted).toHaveLength(1);
    expect(withDeleted[0].deleted).toBe(true);
    // defaults hide the includeFields-only properties
    expect(c.body.sourceType).toBeUndefined();
  });

  it('tracked time feeds project metrics and the default budget; categories are listed', async () => {
    const metric = async () => (await call(app, 'GET', `/projects/${ids.acme2}`, { query: { includeFields: 'trackedMinutes,billableMinutes,nonBillableMinutes' } })).body;
    const before = await metric();
    const e = await te({ date: '2027-03-02', minutes: 75, project: { projectId: ids.acme2 }, billable: false });
    expect((await metric()).trackedMinutes).toBe(before.trackedMinutes + 75);
    expect((await metric()).nonBillableMinutes).toBe(before.nonBillableMinutes + 75);
    expect(e.body.budget).toMatchObject({ budgetName: 'Default Project Budget' });
    await call(app, 'DELETE', `/time-entries/${e.body.timeEntryId}`);
    expect((await metric()).trackedMinutes).toBe(before.trackedMinutes);
    const cats = (await call(app, 'GET', '/time-entries/categories')).body.data;
    expect(cats.map((c: any) => c.categoryName)).toEqual(['Meeting', 'Development', 'Training']);
    err(await te({ date: '2027-03-02', minutes: 5, activityName: 'x', category: { categoryId: 999999 } }), 404);
  });

  it('search and list filters', async () => {
    const r = await call(app, 'GET', '/time-entries/search', { query: { 'user.eq': ids.Rachel, 'date.ge': '2026-09-14', 'date.le': '2026-09-25', sortBy: 'minutes', sortOrder: 'ASC', 'approvalStatus.eq': 'APPROVED' } });
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(3);
    const mins = r.body.data.map((e: any) => e.minutes);
    expect(mins).toEqual([...mins].sort((a: number, b: number) => a - b));
    expect(r.body.data.every((e: any) => e.user.userId === ids.Rachel)).toBe(true);
  });
});

describe('time-offs', () => {
  const off = (body: any) => call(app, 'POST', '/time-offs', { body: { user: { userId: ids.Priya }, startDate: '2027-04-05', endDate: '2027-04-06', ...body } });

  it('derives durationInMinutes from the user\'s capacity (2400 min over 5 working days)', async () => {
    expect((await off({ type: 'FULL_DAY' })).body.durationInMinutes).toBe(480);
    expect((await off({ type: 'HALF_DAY' })).body.durationInMinutes).toBe(240);
    expect((await off({ type: 'FULL_DAY', durationInMinutes: 30 })).body.durationInMinutes).toBe(480);
    expect((await off({ type: 'CUSTOM', durationInMinutes: 100 })).body.durationInMinutes).toBe(100);
    expect((await off({ type: 'CUSTOM', durationInMinutes: 99999 })).body.durationInMinutes).toBe(2400);
    expect(err(await off({ type: 'CUSTOM' })).field).toBe('durationInMinutes');
  });

  it('validates users and dates; get, list, filter and delete', async () => {
    err(await off({ type: 'FULL_DAY', startDate: '2027-04-07' }));
    err(await off({ type: 'FULL_DAY', user: { userId: 999999 } }), 404);
    err(await off({ type: 'FULL_DAY', user: {} }));
    err(await off({ type: 'FULL_DAY', notifyUsers: { others: [{ userId: 999999 }] } }), 404);
    const c = await off({ type: 'HALF_DAY', note: 'Dentist', notifyUsers: { projectOwners: true, others: [{ emailId: 'shrey.jariwala@refold.example' }] } });
    expect(c.status).toBe(201);
    expect(c.body.createdBy.userId).toBe(ids.Shrey);
    expect(c.body.note).toBeUndefined();
    const g = await call(app, 'GET', `/time-offs/${c.body.timeOffId}`, { query: { includeFields: 'note,notifyUsers' } });
    expect(g.body).toMatchObject({ note: 'Dentist', notifyUsers: { projectOwners: true, others: [{ userId: ids.Shrey }] } });
    const l = await call(app, 'GET', '/time-offs', { query: { 'userId.eq': ids.Priya, 'startDate.ge': '2027-04-01' } });
    expect(l.body.data.length).toBeGreaterThanOrEqual(5);
    expect(l.body.data.every((t: any) => t.user.userId === ids.Priya)).toBe(true);
    expect((await call(app, 'DELETE', `/time-offs/${c.body.timeOffId}`)).status).toBe(204);
    expect((await call(app, 'GET', `/time-offs/${c.body.timeOffId}`)).status).toBe(404);
    expect((await call(app, 'PUT', `/time-offs/${l.body.data[0].timeOffId}`, { body: {} })).status).toBeGreaterThanOrEqual(404);
  });
});

describe('resource allocations', () => {
  it('requires the date range and returns allocations inside it', async () => {
    expect((await call(app, 'GET', '/resource-allocations')).status).toBe(400);
    const all = (await call(app, 'GET', '/resource-allocations', { query: { startDate: '2026-09-01', endDate: '2027-03-01', includeFields: 'member,placeholder,duration,task' } })).body.data;
    expect(all.some((a: any) => a.allocationFor === 'TEAM_MEMBER' && a.member?.role?.roleName)).toBe(true);
    const ph = all.find((a: any) => a.allocationFor === 'PLACEHOLDER');
    expect(ph.placeholder.placeholderName).toBeTruthy();
    expect(ph.member).toBeUndefined();
    const a = all[0];
    expect(a.secondsPerDay).toBe(a.minutesPerDay * 60);
    expect(a.duration.minutes).toBe(a.minutesPerDay * a.duration.daysConsider);
    const narrow = (await call(app, 'GET', '/resource-allocations', { query: { startDate: '2026-12-01', endDate: '2026-12-31', 'projectId.eq': ids.acme } })).body.data;
    expect(narrow.length).toBeGreaterThan(0);
    expect(narrow.every((x: any) => x.startDate >= '2026-12-01' && x.endDate <= '2026-12-31' && x.project.projectId === ids.acme)).toBe(true);
    expect(narrow[0].member).toBeUndefined();
    expect((await call(app, 'POST', '/resource-allocations', { body: {} })).status).toBeGreaterThanOrEqual(404);
  });
});

describe('spaces and documents', () => {
  it('create, validate, update, filter, cascade delete', async () => {
    err(await call(app, 'POST', '/spaces', { body: { spaceName: 'x', project: { projectId: 999999 } } }), 404);
    err(await call(app, 'POST', '/spaces', { body: { spaceName: ' ', project: { projectId: ids.acme } } }));
    const s = (await call(app, 'POST', '/spaces', { body: { spaceName: 'Handover', project: { projectId: ids.acme } } })).body;
    expect(s).toMatchObject({ spaceName: 'Handover', private: false, project: { projectId: ids.acme, projectName: 'Acme Onboarding' } });
    expect((await call(app, 'PUT', `/spaces/${s.spaceId}`, { body: { spaceName: 'Handover 2', private: true } })).body).toMatchObject({ spaceName: 'Handover 2', private: true });
    err(await call(app, 'POST', '/space-documents', { body: { space: { spaceId: s.spaceId }, spaceDocumentType: 'EMBEDDED_DOCUMENT' } }));
    err(await call(app, 'POST', '/space-documents', { body: { space: { spaceId: 999999 }, spaceDocumentType: 'ROCKETLANE_DOCUMENT' } }), 404);
    const tpl = (await app.db.query.templates.findFirst())!;
    const d1 = (await call(app, 'POST', '/space-documents', { body: { space: { spaceId: s.spaceId }, spaceDocumentType: 'ROCKETLANE_DOCUMENT', source: { templateId: tpl.id } } })).body;
    expect(d1).toMatchObject({ spaceDocumentName: tpl.name, source: { templateId: tpl.id }, private: true });
    const d2 = (await call(app, 'POST', '/space-documents', { body: { spaceDocumentName: 'Link', space: { spaceId: s.spaceId }, spaceDocumentType: 'EMBEDDED_DOCUMENT', url: 'https://example.com' } })).body;
    err(await call(app, 'PUT', `/space-documents/${d1.spaceDocumentId}`, { body: { url: 'https://example.com' } }));
    const list = (await call(app, 'GET', '/space-documents', { query: { projectId: ids.acme, 'spaceId.eq': s.spaceId, sortBy: 'spaceTabName', sortOrder: 'ASC' } })).body.data;
    expect(list.map((d: any) => d.spaceDocumentName)).toEqual(['Link', tpl.name].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
    expect((await call(app, 'GET', '/space-documents', { query: { projectId: ids.modert, 'spaceId.eq': s.spaceId } })).body.data).toHaveLength(0);
    expect((await call(app, 'GET', '/spaces', { query: { projectId: ids.acme, 'spaceName.eq': 'Handover 2' } })).body.data).toHaveLength(1);
    expect((await call(app, 'DELETE', `/spaces/${s.spaceId}`)).status).toBe(204);
    expect((await call(app, 'GET', `/space-documents/${d2.spaceDocumentId}`)).status).toBe(404);
    expect((await call(app, 'GET', '/spaces', { query: { projectId: 999999 } })).status).toBe(404);
  });
});

describe('budgets', () => {
  const mk = (body: any, query?: any) => call(app, 'POST', '/budgets', { body: { projectId: ids.acme, budgetName: 'B', startDate: '2027-01-01', endDate: '2027-06-30', billingType: 'FIXED_FEE', ...body }, query });

  it('budgetHours is hours as a decimal and stored as whole minutes (1.65 = 1 h 39 min)', async () => {
    const b = (await mk({ budgetHours: 1.65, budgetAmount: 500 })).body;
    expect(b.budgetHours).toBe(1.65);
    expect(b.budgetFinancialsMetrics.remainingMinutes).toBe(99);
    expect((await call(app, 'PUT', `/budgets/${b.budgetId}`, { body: { budgetHours: 0.1 } })).body.budgetFinancialsMetrics.remainingMinutes).toBe(6);
    expect((await call(app, 'PUT', `/budgets/${b.budgetId}`, { body: { budgetHours: 1.333 } })).body.budgetHours).toBe(1.33);
    err(await mk({ budgetHours: -1 }));
    // partial update keeps everything else
    const u = (await call(app, 'PUT', `/budgets/${b.budgetId}`, { body: { budgetName: 'Renamed' } })).body;
    expect(u).toMatchObject({ budgetName: 'Renamed', budgetAmount: 500, billingType: 'FIXED_FEE' });
  });

  it('validates the create body', async () => {
    err(await mk({ projectId: 999999 }), 404);
    err(await mk({ endDate: '2026-12-31' }));
    err(await mk({ billingType: 'WEIRD' }));
    err(await mk({ budgetName: '' }));
    expect(err(await mk({ billingType: 'SUBSCRIPTION' })).field).toBe('subscriptionContract');
    expect(err(await mk({ status: { value: 99 } })).field).toBe('status.value');
  });

  it('CUSTOM_REVENUE_RECOGNITION requires an existing config of the same billing type', async () => {
    const cfgs = (await call(app, 'GET', '/custom-revenue-recognition-configs')).body.data;
    const fixed = cfgs.find((c: any) => c.billingType === 'FIXED_FEE').customRevenueRecognitionConfigId;
    const tm = cfgs.find((c: any) => c.billingType === 'TIME_AND_MATERIAL').customRevenueRecognitionConfigId;
    expect(err(await mk({ revenueRecognitionType: 'CUSTOM_REVENUE_RECOGNITION' })).field).toBe('customRevenueRecognitionConfigId');
    err(await mk({ revenueRecognitionType: 'CUSTOM_REVENUE_RECOGNITION', customRevenueRecognitionConfigId: 999999 }), 404);
    err(await mk({ revenueRecognitionType: 'CUSTOM_REVENUE_RECOGNITION', customRevenueRecognitionConfigId: tm }));
    const ok = (await mk({ revenueRecognitionType: 'CUSTOM_REVENUE_RECOGNITION', customRevenueRecognitionConfigId: fixed })).body;
    expect(ok).toMatchObject({ revenueRecognitionType: 'CUSTOM_REVENUE_RECOGNITION', customRevenueRecognitionConfigId: fixed });
    // switching to another type drops the config; switching to custom on update needs the config too
    const sw = (await call(app, 'PUT', `/budgets/${ok.budgetId}`, { body: { revenueRecognitionType: 'MANUAL' } })).body;
    expect(sw.customRevenueRecognitionConfigId).toBeUndefined();
    expect(err(await call(app, 'PUT', `/budgets/${ok.budgetId}`, { body: { revenueRecognitionType: 'CUSTOM_REVENUE_RECOGNITION' } })).field).toBe('customRevenueRecognitionConfigId');
  });

  it('contract blocks follow the billing type; the first budget of a project is its default', async () => {
    const sub = { subscriptionFrequency: 'QUARTERLY', subscriptionStartDate: '2027-01-01', periodMinutes: 300, periodBudget: 900, noOfPeriods: 4 };
    const s = (await mk({ billingType: 'SUBSCRIPTION', subscriptionContract: sub })).body;
    expect(s.subscriptionContract).toEqual(sub);
    expect(s.timeAndMaterialContract).toBeUndefined();
    const t = (await mk({ billingType: 'TIME_AND_MATERIAL', timeAndMaterialContract: { rateCard: { rateCardId: 21 } } })).body;
    expect(t.timeAndMaterialContract.rateCard).toEqual({ rateCardId: 21, rateCardName: 'US Project rate' });
    expect(t.subscriptionContract).toBeUndefined();
    expect(t.isDefault).toBe(false);
    const created = (await call(app, 'POST', '/projects', { body: { projectName: 'Budget host', customer: { companyName: 'Acme' } } })).body.projectId;
    expect((await mk({ projectId: created })).body.isDefault).toBe(true);
  });

  it('recognition plans are replaced wholesale and only returned via includeFields', async () => {
    const b = (await mk({ budgetAmount: 1000 })).body;
    const manual = (body: any, query?: any) => call(app, 'PUT', `/budgets/${b.budgetId}/manual-revenue-recognition-configs`, { body, query });
    const full = { includeFields: 'manualRevenueRecognitionConfigs,milestoneRevenueRecognitionConfigs' };
    expect(b.manualRevenueRecognitionConfigs).toBeUndefined();
    expect(b.milestoneRevenueRecognitionConfigs).toBeUndefined();

    const first = await manual({ manualRevenueRecognitionConfigs: [{ recognitionDate: '2027-02-01', recognisedPercentage: 25 }, { recognitionDate: '2027-01-15', recognisedRevenue: 250 }] }, full);
    expect(first.status).toBe(200);
    expect(first.body.manualRevenueRecognitionConfigs.map((m: any) => [m.recognitionDate, m.recognisedRevenue, m.recognisedPercentage])).toEqual([['2027-01-15', 250, 25], ['2027-02-01', 250, 25]]);
    const oldIds = first.body.manualRevenueRecognitionConfigs.map((m: any) => m.manualRevenueRecognitionConfigId);
    expect(first.body.milestoneRevenueRecognitionConfigs).toEqual([]);
    expect(first.body.manualRevenueRecognitionConfigs[0].manualRevenueRecognitionConfigId).toBeGreaterThan(0);
    // not in the default representation
    expect((await call(app, 'GET', `/budgets/${b.budgetId}`)).body.manualRevenueRecognitionConfigs).toBeUndefined();
    expect((await call(app, 'GET', '/budgets', { query: { 'budgetId.eq': b.budgetId } })).body.data[0].manualRevenueRecognitionConfigs).toBeUndefined();

    // a second PUT replaces the whole plan
    const second = await manual({ manualRevenueRecognitionConfigs: [{ recognitionDate: '2027-03-01', recognisedPercentage: 100 }] }, full);
    expect(second.body.manualRevenueRecognitionConfigs).toHaveLength(1);
    expect(second.body.manualRevenueRecognitionConfigs[0]).toMatchObject({ recognitionDate: '2027-03-01', recognisedRevenue: 1000 });
    expect(oldIds).not.toContain(second.body.manualRevenueRecognitionConfigs[0].manualRevenueRecognitionConfigId);
    expect((await manual({ manualRevenueRecognitionConfigs: [] }, full)).body.manualRevenueRecognitionConfigs).toEqual([]);
    expect((await call(app, 'GET', `/budgets/${b.budgetId}`, { query: { includeFields: 'manualRevenueRecognitionConfigs' } })).body.manualRevenueRecognitionConfigs).toEqual([]);

    // validation
    expect(err(await manual({ manualRevenueRecognitionConfigs: [{ recognitionDate: '2027-02-30', recognisedRevenue: 1 }] })).field).toBe('manualRevenueRecognitionConfigs.0.recognitionDate');
    expect(err(await manual({ manualRevenueRecognitionConfigs: [{ recognitionDate: '2027-02-01' }] })).field).toBe('manualRevenueRecognitionConfigs.0');
    err(await manual({ manualRevenueRecognitionConfigs: [{ recognitionDate: '2027-02-01', recognisedPercentage: 60 }, { recognitionDate: '2027-03-01', recognisedPercentage: 60 }] }));
    err(await manual({}));
    err(await call(app, 'PUT', '/budgets/999999/manual-revenue-recognition-configs', { body: { manualRevenueRecognitionConfigs: [] } }), 404);

    // milestone plan: tasks of the budget's project only
    const goLive = (await call(app, 'GET', '/tasks', { query: { 'projectId.eq': ids.acme, 'taskName.eq': 'Go-live' } })).body.data[0].taskId;
    const other = (await call(app, 'GET', '/tasks', { query: { 'projectId.eq': ids.modert, pageSize: 1 } })).body.data[0].taskId;
    const ms = (body: any) => call(app, 'PUT', `/budgets/${b.budgetId}/milestone-revenue-recognition-configs`, { body, query: full });
    const m1 = await ms({ milestoneRevenueRecognitionConfigs: [{ sourceType: 'TASK', sourceId: goLive, recognisedPercentage: 40 }] });
    expect(m1.body.milestoneRevenueRecognitionConfigs[0]).toMatchObject({ sourceType: 'TASK', sourceId: goLive, recognisedRevenue: 400, recognisedPercentage: 40 });
    err(await ms({ milestoneRevenueRecognitionConfigs: [{ sourceType: 'TASK', sourceId: other, recognisedPercentage: 10 }] }));
    err(await ms({ milestoneRevenueRecognitionConfigs: [{ sourceType: 'TASK', sourceId: 999999, recognisedPercentage: 10 }] }), 404);
    // the manual plan is untouched by a milestone PUT
    expect((await call(app, 'GET', `/budgets/${b.budgetId}`, { query: full })).body.manualRevenueRecognitionConfigs).toEqual([]);
  });

  it('search filters, delete detaches time entries, custom fields', async () => {
    const b = (await mk({ budgetName: 'Searchable one', budgetAmount: 123 })).body;
    const q = (query: any) => call(app, 'GET', '/budgets', { query }).then((r) => r.body.data.map((x: any) => x.budgetId));
    expect(await q({ 'budgetName.cn': 'searchable', 'budgetAmount.ge': 100 })).toEqual([b.budgetId]);
    expect(await q({ 'billingType.oneOf': 'SUBSCRIPTION,NON_BILLABLE', 'isDefault.eq': true })).toEqual([]);
    expect((await q({ 'companyId.eq': (await call(app, 'GET', `/projects/${ids.acme}`)).body.customer.companyId })).length).toBeGreaterThan(3);
    const e = (await te({ date: '2027-05-03', minutes: 30, project: { projectId: ids.acme }, budget: { budgetId: b.budgetId } })).body;
    expect(e.budget.budgetId).toBe(b.budgetId);
    expect((await call(app, 'GET', `/budgets/${b.budgetId}`)).body.budgetFinancialsMetrics.trackedMinutes).toBe(30);
    err(await te({ date: '2027-05-03', minutes: 30, project: { projectId: ids.modert }, budget: { budgetId: b.budgetId } }));
    expect((await call(app, 'DELETE', `/budgets/${b.budgetId}`)).status).toBe(204);
    expect((await call(app, 'GET', `/budgets/${b.budgetId}`)).status).toBe(404);
    expect((await call(app, 'GET', `/time-entries/${e.timeEntryId}`)).body.budget).toBeUndefined();
    const f = (await call(app, 'POST', '/fields', { body: { fieldLabel: 'Cost centre', fieldType: 'TEXT', objectType: 'BUDGET' } })).body;
    const withField = (await mk({ fields: [{ fieldId: f.fieldId, fieldValue: 'CC-9' }] })).body;
    expect(withField.fields).toEqual([expect.objectContaining({ fieldId: f.fieldId, fieldValue: 'CC-9' })]);
  });
});

describe('list parameters', () => {
  it('every filter, sort and includeFields value declared by the spec is accepted', async () => {
    const ops: Array<[string, string, Record<string, string>]> = [
      ['get-all-time-entries', '/time-entries', {}], ['search-time-entries', '/time-entries/search', {}], ['get-all-timeoffs', '/time-offs', {}],
      ['get-all-resource-allocations', '/resource-allocations', { startDate: '2026-01-01', endDate: '2027-12-31' }],
      ['get-all-spaces', '/spaces', { projectId: String(ids.acme) }], ['get-all-space-documents', '/space-documents', { projectId: String(ids.acme) }],
      ['search-budgets', '/budgets', {}], ['search-invoices', '/invoices', {}],
    ];
    for (const [opId, path, extra] of ops) {
      const op = app.spec.operations.find((o) => o.operationId === opId)!;
      const params = (op.op.parameters as any[]).filter((p) => p.in === 'query' && p.name.includes('.'));
      expect(params.length, opId).toBeGreaterThan(2);
      for (const p of params) {
        const sch = p.schema ?? {};
        const ex = Array.isArray(sch.items?.enum) ? sch.items.enum[0] : sch.enum?.[0] ?? (sch.type === 'boolean' || /^is[A-Z]/.test(p.name) ? 'true'
          : /At\./.test(p.name) ? '1' : /Date|date/.test(p.name) ? '2026-01-01' : sch.type === 'number' || sch.type === 'integer' || /Id|At\.|status\.|amount|Hours|project\.|task\.|user\.|category\.|Phase\./i.test(p.name) ? '1' : 'x');
        const r = await call(app, 'GET', path, { query: { ...extra, [p.name]: ex } });
        expect(r.status, `${opId} ${p.name}=${ex} -> ${JSON.stringify(r.body)}`).toBe(200);
      }
      for (const sortBy of (op.op.parameters as any[]).find((p) => p.name === 'sortBy')?.schema.enum ?? []) {
        expect((await call(app, 'GET', path, { query: { ...extra, sortBy, sortOrder: 'ASC' } })).status, `${opId} sortBy ${sortBy}`).toBe(200);
      }
      const inc = (op.op.parameters as any[]).find((p) => p.name === 'includeFields')?.schema;
      const vals = inc?.items?.enum ?? [];
      if (vals.length) expect((await call(app, 'GET', path, { query: { ...extra, includeFields: vals.join(',') } })).status, `${opId} includeFields`).toBe(200);
    }
  });
});

describe('read-only resources', () => {
  it('invoices, custom revenue recognition configs and resource allocations have no write endpoints', async () => {
    for (const [m, path] of [['POST', '/invoices'], ['PUT', '/invoices/200'], ['DELETE', '/invoices/200'], ['POST', '/invoices/200/lines'], ['POST', '/invoices/200/payments'],
      ['POST', '/custom-revenue-recognition-configs'], ['PUT', '/custom-revenue-recognition-configs/200'], ['DELETE', '/custom-revenue-recognition-configs/200'],
      ['POST', '/resource-allocations'], ['DELETE', '/resource-allocations/200'], ['PUT', '/time-offs/200']] as const) {
      const r = await call(app, m, path, { body: {} });
      expect([404, 405], `${m} ${path}`).toContain(r.status);
    }
  });

  it('reads of unknown ids are 404', async () => {
    for (const p of ['/invoices/999999', '/custom-revenue-recognition-configs/999999', '/budgets/999999', '/spaces/999999', '/space-documents/999999', '/time-offs/999999', '/time-entries/999999']) {
      expect((await call(app, 'GET', p)).status, p).toBe(404);
    }
  });

  it('list endpoints page and reject bad filters', async () => {
    const p1 = await call(app, 'GET', '/time-entries', { query: { pageSize: 10 } });
    expect(p1.body.pagination).toMatchObject({ pageSize: 10, hasMore: true });
    const p2 = await call(app, 'GET', '/time-entries', { query: { pageToken: p1.body.pagination.nextPageToken } });
    expect(p2.body.data[0].timeEntryId).not.toBe(p1.body.data[0].timeEntryId);
    expect((await call(app, 'GET', '/invoices', { query: { 'bogus.eq': 1 } })).status).toBe(400);
    expect((await call(app, 'GET', '/invoices', { query: { 'dateOfIssue.ge': 'nope' } })).status).toBe(400);
    expect((await call(app, 'GET', '/invoices', { query: { sortBy: 'invoiceNumber', sortOrder: 'ASC' } })).body.data[0].invoiceNumber).toBe('INV-1001');
  });
});
