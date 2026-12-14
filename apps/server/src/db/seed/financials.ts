import { schema, nextId, ts, type DB } from './helpers.js';
import { addDays } from '../../lib/dates.js';
import { timeOffDuration } from '../../domain/timeoffs.js';

/**
 * Time entries, time-offs, resource allocations, spaces and documents, budgets, custom revenue recognition configs,
 * invoices. Deterministic and silent (direct inserts, no events). Rows are looked up by name, so this only depends on
 * the people / project seeds having run.
 */
export async function seedFinancials(db: DB): Promise<void> {
  const users = new Map((await db.select().from(schema.users)).map((u) => [u.firstName, u]));
  const uid = (first: string) => users.get(first)!.id;
  const projects = new Map((await db.select().from(schema.projects)).map((p) => [p.name, p]));
  const tasksAll = await db.select().from(schema.tasks), phasesAll = await db.select().from(schema.phases);
  const cats = new Map((await db.select().from(schema.timeEntryCategories)).map((c) => [c.name, c.id]));
  const placeholders = new Map((await db.select().from(schema.templatePlaceholders)).map((p) => [p.name, p]));
  const companies = new Map((await db.select().from(schema.companies)).map((c) => [c.name, c.id]));
  const shrey = uid('Shrey');
  const pid = (name: string) => projects.get(name)!.id;
  const ACME2 = '[Sample] Acme 2 week onboarding', MODERT = '[Sample] Modert 5 week onboarding', ACME = 'Acme Onboarding', GLOBEX = 'Globex Rollout';
  const taskId = (project: string, name: string) => tasksAll.find((t) => t.projectId === pid(project) && t.name === name)!.id;
  const phaseId = (project: string, name: string) => phasesAll.find((p) => p.projectId === pid(project) && p.name === name)!.id;

  // ---------------------------------------------------------------- custom revenue recognition configs
  const cfgFixed = await nextId(db), cfgTm = await nextId(db);
  await db.insert(schema.customRevRecConfigs).values([
    { id: cfgFixed, name: 'Tracked hours by custom measure', billingType: 'FIXED_FEE' },
    { id: cfgTm, name: 'Milestone and usage blend', billingType: 'TIME_AND_MATERIAL' },
  ]);

  // ---------------------------------------------------------------- budgets
  const created = ts(2026, 9, 15);
  const budgetIds: Record<string, number> = {};
  interface B { key: string; project: string; name: string; type: string; rr?: string; cfg?: number; start: string; end: string; amount?: number; minutes?: number; def?: boolean;
    rateCard?: number; sub?: any; manual?: Array<[string, number]>; milestone?: Array<[string, number]> }
  const budgets: B[] = [
    { key: 'acme2', project: ACME2, name: 'Default Project Budget', type: 'FIXED_FEE', rr: 'TRACKED_HOURS_BY_PERIOD_HOURS', start: '2026-09-19', end: '2026-11-16', amount: 5000, minutes: 40 * 60, def: true },
    { key: 'acme2tm', project: ACME2, name: 'Training add-on', type: 'TIME_AND_MATERIAL', rr: 'TRACKED_HOURS_BY_PERIOD_HOURS', start: '2026-10-05', end: '2026-11-16', amount: 1500, minutes: 10 * 60, rateCard: 21 },
    { key: 'modert', project: MODERT, name: 'Default Project Budget', type: 'TIME_AND_MATERIAL', rr: 'CUSTOM_REVENUE_RECOGNITION', cfg: cfgTm, start: '2026-09-14', end: '2026-10-19', amount: 40000, minutes: 200 * 60, def: true, rateCard: 21 },
    { key: 'modertFixed', project: MODERT, name: 'Implementation fixed fee', type: 'FIXED_FEE', rr: 'MANUAL', start: '2026-09-14', end: '2026-10-19', amount: 25000, minutes: 160 * 60, manual: [['2026-09-30', 40], ['2026-10-31', 60]] },
    { key: 'modertSub', project: MODERT, name: 'Success subscription', type: 'SUBSCRIPTION', rr: 'TRACKED_HOURS_BY_PERIOD_HOURS', start: '2026-10-01', end: '2027-09-30', amount: 30000, minutes: 120 * 60,
      sub: { subscriptionFrequency: 'MONTHLY', subscriptionStartDate: '2026-10-01', periodMinutes: 600, periodBudget: 2500, noOfPeriods: 12 } },
    { key: 'modertInternal', project: MODERT, name: 'Internal enablement', type: 'NON_BILLABLE', start: '2026-09-14', end: '2026-10-19', minutes: 20 * 60 },
    { key: 'acme', project: ACME, name: 'Default Project Budget', type: 'FIXED_FEE', rr: 'MILESTONE_BASED', start: '2026-11-23', end: '2027-01-29', amount: 18000, minutes: 120 * 60, def: true,
      milestone: [['Go-live', 100]] },
    { key: 'globex', project: GLOBEX, name: 'Default Project Budget', type: 'FIXED_FEE', rr: 'CUSTOM_REVENUE_RECOGNITION', cfg: cfgFixed, start: '2026-12-01', end: '2027-02-26', amount: 72000, minutes: 400 * 60, def: true },
  ];
  for (const b of budgets) {
    const id = await nextId(db);
    budgetIds[b.key] = id;
    const manual = (b.manual ?? []).map(([date, pct]) => ({ id: 0, recognitionDate: date, recognisedRevenue: ((b.amount ?? 0) * pct) / 100, recognisedPercentage: pct }));
    for (const m of manual) m.id = await nextId(db);
    const milestone: any[] = [];
    for (const [name, pct] of b.milestone ?? []) milestone.push({ id: await nextId(db), sourceType: 'TASK', sourceId: taskId(b.project, name), recognisedRevenue: ((b.amount ?? 0) * pct) / 100, recognisedPercentage: pct });
    await db.insert(schema.budgets).values({
      id, projectId: pid(b.project), name: b.name, billingType: b.type, revenueRecognitionType: b.rr ?? null, customRevRecConfigId: b.cfg ?? null, currency: 'USD',
      startDate: b.start, endDate: b.end, amount: b.amount ?? null, hours: b.minutes != null ? b.minutes / 60 : null, isDefault: !!b.def,
      extra: { statusValue: 2, rateCardId: b.rateCard ?? null, subscription: b.sub ?? null, manual, milestone },
      createdAt: created, updatedAt: created, createdBy: shrey, updatedBy: shrey,
    });
  }
  const defaultBudget: Record<string, number> = { [ACME2]: budgetIds.acme2, [MODERT]: budgetIds.modert, [ACME]: budgetIds.acme, [GLOBEX]: budgetIds.globex };

  // ---------------------------------------------------------------- time entries
  const approver = shrey;
  const entry = async (o: { user: string; date: string; minutes: number; project?: string; task?: string; phase?: string; activity?: string; cat?: string; billable?: boolean; notes?: string }) => {
    const projectName = o.project;
    const tId = o.task && projectName ? taskId(projectName, o.task) : null;
    const phId = o.phase && projectName ? phaseId(projectName, o.phase) : null;
    const status = o.date < '2026-11-01' ? 'APPROVED' : o.date < '2026-12-01' ? 'SUBMITTED' : 'NOT_SUBMITTED';
    const at = Date.parse(o.date + 'T18:00:00Z');
    await db.insert(schema.timeEntries).values({
      id: await nextId(db), userId: uid(o.user), date: o.date, minutes: o.minutes, activityName: o.activity ?? null,
      projectId: projectName && !o.activity ? pid(projectName) : null, phaseId: phId, taskId: tId, categoryId: o.cat ? cats.get(o.cat)! : null,
      budgetId: projectName && !o.activity ? defaultBudget[projectName] ?? null : null, billable: o.billable ?? true, notes: o.notes ?? null, status, deleted: false,
      extra: status === 'APPROVED' ? { submittedBy: uid(o.user), submittedAt: at, approvedBy: approver, approvedAt: at + 86_400_000 }
        : status === 'SUBMITTED' ? { submittedBy: uid(o.user), submittedAt: at } : null,
      createdAt: at, updatedAt: at, createdBy: uid(o.user), updatedBy: uid(o.user),
    });
  };

  // Acme 2 week project: exactly 2h 00m tracked in total (screenshot 12).
  await entry({ user: 'Rachel', date: '2026-09-22', minutes: 45, project: ACME2, task: 'Kickoff call', cat: 'Meeting' });
  await entry({ user: 'Karthik', date: '2026-09-24', minutes: 30, project: ACME2, task: 'Share set up documents', cat: 'Development' });
  await entry({ user: 'Richard', date: '2026-09-23', minutes: 30, project: ACME2, phase: 'Kickoff', cat: 'Meeting', notes: 'Goals workshop' });
  await entry({ user: 'Paul', date: '2026-09-25', minutes: 15, project: ACME2, cat: 'Development', billable: false, notes: 'Account setup review' });

  const weekdays = (from: string, to: string) => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w !== 0 && w !== 6) out.push(d); }
    return out;
  };
  const SIZES = [60, 90, 120, 180, 240, 45];
  const CATS = ['Meeting', 'Development', 'Training', 'Development'];
  const spread = async (project: string, from: string, to: string, who: string[], taskNames: string[]) => {
    const days = weekdays(from, to);
    for (let d = 0; d < days.length; d++) {
      for (let u = 0; u < who.length; u++) {
        if ((d + u) % 3 === 2) continue;                                  // not everyone logs time every day
        const k = d * 7 + u * 3;
        const minutes = SIZES[k % SIZES.length];
        const cat = CATS[(d + u) % CATS.length];
        if ((d + u) % 11 === 5) { await entry({ user: who[u], date: days[d], minutes: 60, activity: 'Internal sync', cat: 'Meeting', billable: false }); continue; }
        if (k % 5 === 0) await entry({ user: who[u], date: days[d], minutes, project, cat, notes: cat === 'Training' ? 'Customer enablement' : undefined });
        else await entry({ user: who[u], date: days[d], minutes, project, task: taskNames[k % taskNames.length], cat });
      }
    }
  };
  await spread(MODERT, '2026-09-14', '2026-10-09', ['Rachel', 'Karthik', 'Richard', 'Paul', 'Shrey'],
    ['Create Project Charter', 'Kick-off meeting', 'Document requirements', 'Configure workspace', 'Data migration plan', 'Build integrations']);
  await spread(ACME, '2026-11-23', '2026-12-11', ['Karthik', 'Richard', 'Priya'], ['Kickoff call', 'Configure SSO'].filter((n) => tasksAll.some((t) => t.projectId === pid(ACME) && t.name === n)));
  await spread(GLOBEX, '2026-12-01', '2026-12-11', ['Arnav', 'Priya', 'Amit'], ['Discovery workshop', 'Document current process', 'Configure SSO']);
  await entry({ user: 'Shrey', date: '2026-12-02', minutes: 120, activity: 'Pre-Sales campaign', cat: 'Meeting', billable: false });
  await entry({ user: 'Sam', date: '2026-12-03', minutes: 180, activity: 'Product training', cat: 'Training', billable: false });

  // ---------------------------------------------------------------- time-offs
  const tof = async (user: string, start: string, end: string, type: string, note: string, custom?: number, notify?: { projectOwners: boolean; others: string[] }) => {
    await db.insert(schema.timeOffs).values({
      id: await nextId(db), userId: uid(user), startDate: start, endDate: end, type, durationMinutes: timeOffDuration(users.get(user)!.capacityMinutes, type, custom), note,
      notifyUserIds: notify ? { projectOwners: notify.projectOwners, others: notify.others.map(uid) } : null, createdAt: ts(2026, 11, 2), createdBy: uid(user),
    });
  };
  await tof('Karthik', '2026-11-26', '2026-11-27', 'FULL_DAY', 'Thanksgiving');
  await tof('Rachel', '2026-12-18', '2026-12-18', 'HALF_DAY', 'Dentist', undefined, { projectOwners: true, others: [] });
  await tof('Priya', '2026-12-10', '2026-12-10', 'CUSTOM', 'Bank appointment', 120);
  await tof('Amit', '2026-12-28', '2026-12-31', 'FULL_DAY', 'Year-end break', undefined, { projectOwners: true, others: ['Shrey'] });

  // ---------------------------------------------------------------- resource allocations
  const alloc = async (project: string, who: string | null, ph: string | null, start: string, end: string, minutesPerDay: number, type: 'HARD' | 'SOFT', taskNames: string[] = [], workType?: 'TASK' | 'PHASE' | 'MILESTONE') => {
    const ids = taskNames.map((n) => taskId(project, n));
    const roleId = who ? users.get(who)!.roleId : placeholders.get(ph!)!.roleId;
    void roleId;
    await db.insert(schema.resourceAllocations).values({
      id: await nextId(db), projectId: pid(project), userId: who ? uid(who) : null, placeholderId: ph ? placeholders.get(ph)!.id : null, roleId: roleId ?? null,
      startDate: start, endDate: end, minutesPerDay, allocationType: type,
      extra: { taskIds: ids, workId: ids[0], workType: ids.length ? workType ?? 'TASK' : undefined, includeSaturday: false, includeSunday: false, budgetId: defaultBudget[project] },
      createdAt: created, updatedAt: created, createdBy: shrey, updatedBy: shrey,
    });
  };
  await alloc(ACME2, 'Karthik', null, '2026-09-22', '2026-10-02', 120, 'HARD', ['Account setup']);
  await alloc(ACME2, null, 'Implementation Consultant', '2026-10-05', '2026-10-09', 240, 'SOFT');
  await alloc(MODERT, 'Richard', null, '2026-09-24', '2026-10-07', 240, 'HARD', ['Configure workspace']);
  await alloc(MODERT, 'Rachel', null, '2026-09-14', '2026-10-19', 120, 'HARD');
  await alloc(MODERT, null, 'Engineer', '2026-10-08', '2026-10-12', 180, 'SOFT');
  await alloc(ACME, 'Priya', null, '2026-12-07', '2026-12-24', 360, 'HARD');
  await alloc(ACME, 'Karthik', null, '2026-11-23', '2026-12-04', 120, 'HARD');
  await alloc(GLOBEX, 'Arnav', null, '2026-12-01', '2026-12-19', 240, 'HARD');
  await alloc(GLOBEX, null, 'Project Manager', '2026-12-21', '2027-01-29', 120, 'SOFT');

  // ---------------------------------------------------------------- spaces and documents
  for (const p of [...projects.values()].sort((a, b) => a.id - b.id)) {
    const sid = await nextId(db);
    await db.insert(schema.spaces).values({ id: sid, projectId: p.id, name: 'Project Space', private: false, createdAt: p.createdAt, updatedAt: p.createdAt, createdBy: p.ownerId, updatedBy: p.ownerId });
    const docs: Array<[string, string, string | null, boolean]> = [
      ['Welcome', 'ROCKETLANE_DOCUMENT', null, false], ['Project plan', 'ROCKETLANE_DOCUMENT', null, false],
      ['Kick-off deck', 'EMBEDDED_DOCUMENT', 'https://docs.google.com/presentation/d/kickoff-deck-example/edit', false],
    ];
    if (p.name === ACME2) {
      const internal = await nextId(db);
      await db.insert(schema.spaces).values({ id: internal, projectId: p.id, name: 'Internal notes', private: true, createdAt: p.createdAt, updatedAt: p.createdAt, createdBy: p.ownerId, updatedBy: p.ownerId });
      await db.insert(schema.spaceDocuments).values({ id: await nextId(db), spaceId: internal, name: 'Account strategy', type: 'ROCKETLANE_DOCUMENT', private: true, createdAt: p.createdAt, updatedAt: p.createdAt, createdBy: p.ownerId, updatedBy: p.ownerId });
    }
    for (const [name, type, url, priv] of docs) {
      await db.insert(schema.spaceDocuments).values({ id: await nextId(db), spaceId: sid, name, type, url, private: priv, createdAt: p.createdAt + 60_000, updatedAt: p.createdAt + 60_000, createdBy: p.ownerId, updatedBy: p.ownerId });
    }
  }

  // ---------------------------------------------------------------- invoices
  const tax = (rate: number, base: number) => ({
    taxCode: { taxCodeId: 301, taxCodeName: `Sales tax ${rate}%`, taxCodeRate: rate, taxCodeAmount: Math.round(base * rate) / 100 },
    taxComponents: [{ taxComponentId: 401, taxComponentName: 'State tax', taxComponentRate: rate, taxComponentAmount: Math.round(base * rate) / 100, taxComponentType: 'SALES_TAX' }],
  });
  interface L { project: string; budget: number; description: string; quantity: number; unitPrice: number; taxRate?: number }
  interface Pay { type: 'PAID' | 'WRITE_OFF' | 'CREDIT_NOTE'; date: string; amount: number; notes?: string }
  const invoice = async (company: string, number: string, issue: string, due: string, status: string, lines: L[], payments: Pay[], notes?: string, attach?: boolean) => {
    const id = await nextId(db), at = Date.parse(issue + 'T10:00:00Z');
    const projectIds = [...new Set(lines.map((l) => pid(l.project)))], budgetIds2 = [...new Set(lines.map((l) => l.budget))];
    await db.insert(schema.invoices).values({
      id, companyId: companies.get(company)!, invoiceNumber: number, dateOfIssue: issue, dueDate: due, currency: 'USD', status,
      extra: {
        projectIds, budgetIds: budgetIds2, notes, fields: [],
        attachments: attach ? [{ attachmentId: await nextId(db), attachmentName: `${number}.pdf`, createdAt: at, location: `https://files.rocketlane.example/invoices/${number}.pdf`, thumbLocation: `https://files.rocketlane.example/invoices/${number}.png`, visibility: true }] : [],
      },
      createdAt: at, updatedAt: at, createdBy: shrey, updatedBy: shrey,
    });
    for (const l of lines) {
      const amount = l.quantity * l.unitPrice;
      await db.insert(schema.invoiceLines).values({
        id: await nextId(db), invoiceId: id,
        data: { description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, amount, sourceId: pid(l.project), sourceType: 'PROJECT', ...(l.taxRate ? tax(l.taxRate, amount) : {}), budgetId: l.budget },
      });
    }
    for (const p of payments) {
      await db.insert(schema.invoicePayments).values({ id: await nextId(db), invoiceId: id, data: { paymentRecordType: p.type, paymentDate: p.date, amount: p.amount, ...(p.notes ? { notes: p.notes } : {}) } });
    }
  };
  await invoice('Acme', 'INV-1001', '2026-09-30', '2026-10-30', 'PAID',
    [{ project: ACME2, budget: budgetIds.acme2, description: 'Onboarding implementation (fixed fee)', quantity: 1, unitPrice: 5000, taxRate: 8 }],
    [{ type: 'PAID', date: '2026-10-12', amount: 5400, notes: 'Wire transfer' }], 'Thank you for your business.', true);
  await invoice('Acme', 'INV-1002', '2026-12-01', '2026-12-31', 'PARTIALLY_PAID',
    [{ project: ACME, budget: budgetIds.acme, description: 'Kickoff milestone', quantity: 1, unitPrice: 6000, taxRate: 8 },
      { project: ACME, budget: budgetIds.acme, description: 'Engineering setup (60 h)', quantity: 60, unitPrice: 150, taxRate: 8 }],
    [{ type: 'PAID', date: '2026-12-10', amount: 8000, notes: 'First instalment' }, { type: 'WRITE_OFF', date: '2026-12-11', amount: 100, notes: 'Rounding adjustment' }]);
  await invoice('Modert', 'INV-2001', '2026-10-05', '2026-11-04', 'PAID',
    [{ project: MODERT, budget: budgetIds.modert, description: 'Implementation consulting (Sep)', quantity: 80, unitPrice: 150 },
      { project: MODERT, budget: budgetIds.modert, description: 'Data migration (Sep)', quantity: 24, unitPrice: 175 },
      { project: MODERT, budget: budgetIds.modertFixed, description: 'Fixed fee milestone 1', quantity: 1, unitPrice: 10000 }],
    [{ type: 'PAID', date: '2026-10-28', amount: 26200 }], undefined, true);
  await invoice('Modert', 'INV-2002', '2026-11-01', '2026-12-01', 'OVERDUE',
    [{ project: MODERT, budget: budgetIds.modertSub, description: 'Success subscription (Oct)', quantity: 1, unitPrice: 2500 }], [], 'Second reminder sent on 2026-12-08.');
}
