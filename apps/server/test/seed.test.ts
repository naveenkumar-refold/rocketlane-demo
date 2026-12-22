import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp, call } from './helpers.js';
import { schema } from '../src/db/client.js';
import { resetAndSeed, seedIfEmpty } from '../src/db/seed/index.js';

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });

const project = async (name: string) => (await call(app, 'GET', '/projects', { query: { 'projectName.eq': name, includeAllFields: true } })).body.data[0];
const tasksOf = async (projectId: number, sorted = true) =>
  (await call(app, 'GET', '/tasks', { query: { 'projectId.eq': projectId, pageSize: 100, includeAllFields: true, ...(sorted ? { sortBy: 'taskName', sortOrder: 'ASC' } : {}) } })).body.data;

describe('seed', () => {
  it('people: exact emails, types, capacity; first user is the admin who owns the dev key', async () => {
    const users = (await call(app, 'GET', '/users', { query: { includeAllFields: true, pageSize: 100 } })).body.data;
    expect(users).toHaveLength(16);
    expect(users[0]).toMatchObject({ email: 'shrey.jariwala@refold.example', permission: { permissionName: 'Account Admin' }, company: { companyName: 'refold' } });
    const byEmail = (e: string) => users.find((u: any) => u.email === e);
    for (const e of ['karthik.ramaiah@refold.example', 'rachel@refold.example', 'richard.knox@refold.example', 'paul@refold.example', 'arnav.saxena@refold.example', 'amitmishra@refold.example', 'priya.raman@refold.example', 'sam.kumar@refold.example', 'safwaan@refold.example']) {
      expect(byEmail(e), e).toMatchObject({ type: 'TEAM_MEMBER', capacityInMinutes: 2400 });
    }
    expect(byEmail('rachel@refold.example').lastName).toBe('');
    expect(byEmail('safwaan@refold.example')).toMatchObject({ firstName: 'Safwaan', lastName: 'C' });
    for (const e of ['nina.patel@partnerco.example', 'leo.brandt@partnerco.example']) expect(byEmail(e)).toMatchObject({ type: 'PARTNER', company: { companyName: 'PartnerCo' } });
    expect(byEmail('jordan.lee@acme.example')).toMatchObject({ type: 'CUSTOMER', company: { companyName: 'Acme' } });
    expect(byEmail('omar.haddad@modert.example').company.companyName).toBe('Modert');
    expect(byEmail('elena.ruiz@globex.example').company.companyName).toBe('Globex');
    const keys = await app.db.select().from(schema.apiKeys);
    expect(keys.map((k) => k.name)).toEqual(['Default (mock)', 'Refold', 'SalesforceIntegration']);
    expect(keys[0].userId).toBe(users[0].userId);
    const u = await app.db.select().from(schema.users);
    expect(u.every((x) => x.avatarColor)).toBe(true);
  });

  it('reference data', async () => {
    const st = await app.db.select().from(schema.statuses);
    const label = (t: string) => st.filter((s) => s.objectType === t).map((s) => `${s.value}:${s.label}:${s.category}`);
    expect(label('TASK')).toEqual(['1:To do:TODO', '2:In progress:IN_PROGRESS', '3:Completed:DONE', '4:Blocked:IN_PROGRESS', '5:Ready for engineering:IN_PROGRESS']);
    expect(label('PHASE')).toEqual(['1:To do:TODO', '2:In progress:IN_PROGRESS', '3:Completed:DONE']);
    expect(label('PROJECT')).toEqual(['1:Proposed:TODO', '2:In progress:IN_PROGRESS', '3:On hold:IN_PROGRESS', '4:Completed:DONE']);
    expect((await app.db.select().from(schema.priorities)).map((p) => `${p.value}:${p.label}`)).toEqual(['1:High', '2:Medium', '3:Low', '4:Critical']);
    expect((await app.db.select().from(schema.timeEntryCategories)).map((c) => c.name)).toEqual(['Meeting', 'Development', 'Training']);
    expect((await app.db.select().from(schema.templatePlaceholders)).map((p) => p.name)).toEqual(['Project Manager', 'Implementation Consultant', 'Customer Success', 'Engineer']);
  });

  it('companies each have an account owner', async () => {
    const cs = (await call(app, 'GET', '/companies', { query: { includeFields: 'companyUrl' } })).body.data;
    expect(cs.map((c: any) => c.companyName)).toEqual(['refold', 'PartnerCo', 'Acme', 'Modert', 'Globex', 'Sally Supervisor']);
    expect(cs.every((c: any) => c.accountOwner?.userId)).toBe(true);
    expect(cs.find((c: any) => c.companyName === 'Acme')).toMatchObject({ companyUrl: 'https://acme.example', accountOwner: { firstName: 'Karthik' } });
  });

  it('custom fields cover every type; native task fields are marked', async () => {
    const f = (await call(app, 'GET', '/fields', { query: { pageSize: 100 } })).body.data;
    expect(new Set(f.map((x: any) => x.fieldType))).toEqual(new Set(['TEXT', 'MULTI_LINE_TEXT', 'NUMBER', 'YES_OR_NO', 'DATE', 'SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'SINGLE_USER', 'MULTIPLE_USER', 'RATING', 'NOTE']));
    expect(f.filter((x: any) => x.objectType === 'PROJECT')).toHaveLength(9);
    expect(f.filter((x: any) => x.objectType === 'TASK')).toHaveLength(6);
    const native = (await app.db.select().from(schema.fields)).filter((x) => x.native);
    expect(native.map((n) => n.label).sort()).toEqual(['Effort', 'Priority', 'Progress', 'Status']);
    const note = (await call(app, 'GET', '/fields', { query: { 'fieldType.eq': 'NOTE', includeFields: 'options' } })).body.data[0];
    expect(note.fieldOptions.map((o: any) => o.optionLabel)).toEqual(['sales', 'support']);
  });

  it('templates: Simple Onboarding structure', async () => {
    const t = (await app.db.select().from(schema.templates)).find((x) => x.name === 'Simple Onboarding')!;
    expect(t.folder).toBe('Uncategorized');
    const phases = (await app.db.select().from(schema.templatePhases)).filter((p) => p.templateId === t.id);
    expect(phases.map((p) => p.name)).toEqual(['Kickoff & Readiness', 'Solutioning & Planning', 'Implementation', 'Go-live']);
    const tt = (await app.db.select().from(schema.templateTasks)).filter((x) => x.templatePhaseId === phases[0].id);
    expect(tt.map((x) => x.name)).toEqual(['Sales & Presales Hand-off', 'Prepare for kick-off', 'Kick-off meeting', 'Requirements and Scope Finalisation', 'Kick-off', 'User Data Sheet', 'Data']);
    expect(tt.find((x) => x.name === 'Requirements and Scope Finalisation')!.type).toBe('MILESTONE');
    expect(tt.find((x) => x.name === 'Data')!.parentTemplateTaskId).toBe(tt.find((x) => x.name === 'User Data Sheet')!.id);
    expect((await app.db.select().from(schema.templates)).map((x) => x.name)).toContain('[SAMPLE] Simple Template');
  });

  it('[Sample] Acme 2 week onboarding matches the screenshots', async () => {
    const p = await project('[Sample] Acme 2 week onboarding');
    expect(p).toMatchObject({ customer: { companyName: 'Acme' }, owner: { firstName: 'Shrey' }, status: { label: 'In progress' }, startDate: '2026-09-19', dueDate: '2026-11-16', annualizedRecurringRevenue: 10000, projectFee: 5000, currency: 'USD' });
    expect(p.sources[0].templateName).toBe('[SAMPLE] Simple Template');
    const ph = (await call(app, 'GET', '/phases', { query: { projectId: p.projectId, sortBy: 'startDate', sortOrder: 'ASC', includeAllFields: true } })).body.data;
    expect(ph.map((x: any) => [x.phaseName, x.startDate, x.dueDate, x.status.label])).toEqual([
      ['Pre-Kickoff', '2026-09-19', '2026-09-21', 'In progress'], ['Kickoff', '2026-09-22', '2026-09-23', 'In progress'],
      ['Setup and Launch', '2026-09-24', '2026-10-05', 'In progress'], ['Post Launch', '2026-10-14', '2026-11-16', 'To do'],
    ]);
    const ts = await tasksOf(p.projectId, false);
    expect(ts).toHaveLength(16);
    const task = (n: string) => ts.find((t: any) => t.taskName === n);
    expect(task('Kickoff call')).toMatchObject({ type: 'MILESTONE', status: { label: 'Completed' }, startDate: '2026-09-22', dueDate: '2026-09-23' });
    expect(task('Account setup').taskDescription).toContain('Hope you have all the resources needed');
    expect(task('Account setup').assignees.members.map((m: any) => m.firstName)).toEqual(['Paul', 'Richard']);
    expect(task('Sales to onboarding handoff')).toMatchObject({ private: true });
    expect(ts.filter((t: any) => t.private).map((t: any) => t.taskName)).toEqual(['Sales to onboarding handoff', 'Schedule kick-off meeting', 'Sales hand-off']);
    const conv = await app.db.select().from(schema.conversations);
    expect(conv.map((c) => c.body)).toEqual([
      'Rachel We\'d like to add customer data to the account. Can you delete all the sample data added?',
      'Richard We have deleted the sample data. You can now add your customer records to your account.',
    ]);
    expect(new Date(conv[0].createdAt).toISOString()).toBe('2026-09-24T17:00:00.000Z');
    const kinds = (await app.db.select().from(schema.tasks)).filter((t) => t.projectId === p.projectId && t.kind);
    expect(kinds.map((k) => k.kind).sort()).toEqual(['form', 'form', 'form', 'sheet', 'sheet', 'sheet']);
    expect(p.teamMembers.members.map((m: any) => m.firstName)).toEqual(['Karthik', 'Rachel', 'Richard', 'Paul']);
  });

  it('72 tasks across the two sample projects; Modert has 6 phases, subtasks, milestones and dependencies', async () => {
    const acme = await project('[Sample] Acme 2 week onboarding'), modert = await project('[Sample] Modert 5 week onboarding');
    const a = await tasksOf(acme.projectId), m = await tasksOf(modert.projectId);
    expect(a.length + m.length).toBe(72);
    expect(m).toHaveLength(56);
    const ph = (await call(app, 'GET', '/phases', { query: { projectId: modert.projectId, sortBy: 'startDate', sortOrder: 'ASC' } })).body.data.map((x: any) => x.phaseName);
    expect(ph).toEqual(['Pre kick-off', 'Kick-off Preparation', 'Implementation & Setup', 'Training & Enablement', 'Go-live', 'Hypercare']);
    expect(modert).toMatchObject({ startDate: '2026-09-14', dueDate: '2026-10-19', customer: { companyName: 'Modert' } });
    const charter = m.find((t: any) => t.taskName === 'Create Project Charter');
    expect(charter).toMatchObject({ status: { label: 'Completed' }, startDate: '2026-09-16', dueDate: '2026-09-18', private: true });
    expect(charter.assignees.members[0].firstName).toBe('Rachel');
    expect(charter.taskDescription).toMatch(/Business Goals.*Top 3 priorities.*Target timelines.*ROI expected/s);
    expect(m.filter((t: any) => t.parent?.taskId === charter.taskId).length).toBeGreaterThanOrEqual(3);
    expect(m.find((t: any) => t.taskName === 'Sales & Presales Hand-off')).toMatchObject({ status: { label: 'Completed' }, assignees: { members: [{ firstName: 'Karthik' }] } });
    expect(m.some((t: any) => t.taskName === 'Create Kick-off Deck')).toBe(true);
    expect(m.filter((t: any) => t.type === 'MILESTONE').length).toBeGreaterThan(3);
    expect(m.filter((t: any) => t.dependencies.length).length).toBeGreaterThan(3);
  });

  it('proposed, empty projects', async () => {
    for (const [name, due] of [['Sally Supervisor Opportunity', '2027-01-27'], ['Test Project For Acme 2', '2026-12-24'], ['Test Opportunity', undefined]] as const) {
      const p = await project(name);
      expect(p.status.label).toBe('Proposed');
      expect(p.dueDate).toBe(due);
      expect(await tasksOf(p.projectId)).toHaveLength(0);
    }
    expect((await project('Sally Supervisor Opportunity')).customer.companyName).toBe('Sally Supervisor');
  });

  it('Acme Onboarding: 24 tasks, 8 in Engineering setup, 3 Ready for engineering, Configure SSO', async () => {
    const p = await project('Acme Onboarding');
    expect(p).toMatchObject({ startDate: '2026-11-23', dueDate: '2027-01-29', status: { label: 'In progress' }, owner: { firstName: 'Shrey' }, customer: { companyName: 'Acme' } });
    const f = (n: string) => p.fields.find((x: any) => x.fieldLabel === n);
    expect(f('Project type')).toMatchObject({ fieldValue: 1, fieldValueLabel: 'Implementation' });
    expect(f('Needs engineering')).toMatchObject({ fieldValue: true, fieldValueLabel: 'Yes' });
    const ph = (await call(app, 'GET', '/phases', { query: { projectId: p.projectId, sortBy: 'startDate', sortOrder: 'ASC' } })).body.data;
    expect(ph.map((x: any) => x.phaseName)).toEqual(['Kickoff', 'Engineering setup', 'Data migration', 'Go-live']);
    const ts = await tasksOf(p.projectId);
    expect(ts).toHaveLength(24);
    const eng = ts.filter((t: any) => t.phase.phaseName === 'Engineering setup');
    expect(eng).toHaveLength(8);
    expect(eng.filter((t: any) => t.status.label === 'Ready for engineering')).toHaveLength(3);
    for (const n of ['Kickoff call', 'Share SOW and timeline', 'Import customer data']) expect(ts.some((t: any) => t.taskName === n), n).toBe(true);
    const sso = ts.find((t: any) => t.taskName === 'Configure SSO');
    expect(sso).toMatchObject({ status: { label: 'In progress' }, dueDate: '2026-12-18', effortInMinutes: 360, assignees: { members: [{ firstName: 'Priya', lastName: 'Raman' }] } });
    const sub = ts.find((t: any) => t.taskName === 'Collect IdP metadata');
    expect(sub.parent.taskId).toBe(sso.taskId);
    expect(sso.fields.map((x: any) => x.fieldLabel)).toEqual(expect.arrayContaining(['Team', 'Tags']));
  });

  it('Globex Rollout', async () => {
    const p = await project('Globex Rollout');
    expect(p).toMatchObject({ startDate: '2026-12-01', dueDate: '2027-02-26', customer: { companyName: 'Globex' } });
    const ph = (await call(app, 'GET', '/phases', { query: { projectId: p.projectId, sortBy: 'startDate', sortOrder: 'ASC', includeAllFields: true } })).body.data;
    expect(ph.map((x: any) => x.phaseName).sort()).toEqual(['Configuration', 'Discovery', 'Go-live', 'Integration build']);
    expect(ph.find((x: any) => x.phaseName === 'Configuration')).toMatchObject({ startDate: '2026-12-01', dueDate: '2026-12-19', status: { label: 'In progress' } });
    const ts = await tasksOf(p.projectId);
    expect(ts).toHaveLength(14);
    const sso = ts.find((t: any) => t.taskName === 'Configure SSO');
    expect(sso.phase.phaseName).toBe('Configuration');
    expect(ts.find((t: any) => t.taskName === 'Collect IdP metadata').parent.taskId).toBe(sso.taskId);
  });

  it('is deterministic: reseeding yields identical ids and data', async () => {
    const snap = async () => JSON.stringify([(await call(app, 'GET', '/tasks', { query: { pageSize: 100, sortBy: 'taskName', includeAllFields: true } })).body.data.map((t: any) => [t.taskId, t.taskName, t.createdAt]), (await call(app, 'GET', '/projects', { query: { includeAllFields: true } })).body.data.map((p: any) => [p.projectId, p.createdAt])]);
    const before = await snap();
    await resetAndSeed(app.db);
    expect(await snap()).toBe(before);
  });
});

describe('seedIfEmpty on a database from an older stage', () => {
  it('rebuilds a database that has users but no statuses, so projects can be created', async () => {
    const old = await testApp();
    try {
      await old.db.delete(schema.projects);
      await old.db.delete(schema.statuses);
      await seedIfEmpty(old.db);
      expect((await old.db.select().from(schema.statuses)).length).toBeGreaterThan(0);
      const created = await call(old, 'POST', '/projects', { body: { projectName: 'After reseed', customer: { companyName: 'Acme' }, status: { value: 1 } } });
      expect(created.status).toBe(201);
      expect(created.body.status).toMatchObject({ value: 1, label: 'Proposed' });
    } finally { await old.close(); }
  });
});
