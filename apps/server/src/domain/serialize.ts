/**
 * Materialise rows as full public-API-shaped objects (every field the API can return).
 * Response shaping (default set + includeFields) is a separate step: see `shape` below.
 * The same full objects are used as `before` / `after` in domain events.
 */
import { schema, type DB } from '../db/client.js';
import { daysBetween, todayStr, workingDays } from '../lib/dates.js';
import { compact, loadLookups, statusCategory, statusObj, userRef, type Lookups } from './lookups.js';
import { loadFieldValues } from './fieldvalues.js';
import { group, rowsIn } from './common.js';

type Row<T extends { $inferSelect: any }> = T['$inferSelect'];
const ORDER = <T extends { position: number; id: number }>(a: T, b: T) => a.position - b.position || a.id - b.id;

// ---------------------------------------------------------------- shaping
export interface Shape {
  defaults: string[];
  /** includeFields enum value -> API keys it unlocks (default: same name). */
  include?: Record<string, string[]>;
}

export function shape<T extends Record<string, any>>(obj: T, s: Shape, includeFieldsIn: string[] | string = [], all = false): Record<string, any> {
  if (all) return obj;
  const keys = new Set(s.defaults);
  // some operations (search-time-entries) declare includeFields as a plain comma-separated string
  const includeFields = typeof includeFieldsIn === 'string' ? includeFieldsIn.split(',').map((x) => x.trim()).filter(Boolean) : includeFieldsIn;
  for (const f of includeFields) for (const k of s.include?.[f] ?? [f]) keys.add(k);
  const out: Record<string, any> = {};
  for (const k of keys) if (k in obj && obj[k] !== undefined) out[k] = obj[k];
  if (out.financials && !keys.has('financials.metrics')) {
    const { metrics: _m, ...rest } = out.financials;
    out.financials = rest;
  }
  return out;
}

export const PROJECT_SHAPE: Shape = {
  defaults: ['projectId', 'projectName', 'startDate', 'dueDate', 'createdAt', 'updatedAt', 'owner', 'teamMembers', 'status', 'fields',
    'customer', 'partnerCompanies', 'archived', 'visibility', 'createdBy', 'updatedBy', 'currency', 'financials'],
  include: { currentPhase: ['currentPhases'], plannedDuration: ['plannedDurationInDays'], metrics: ['financials.metrics'] },
};
export const PHASE_SHAPE: Shape = {
  defaults: ['phaseId', 'phaseName', 'project', 'phaseDescription', 'startDate', 'dueDate', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'status', 'private'],
};
export const TASK_SHAPE: Shape = {
  defaults: ['taskId', 'taskName', 'taskDescription', 'startDate', 'dueDate', 'archived', 'effortInMinutes', 'progress', 'atRisk', 'createdAt', 'updatedAt',
    'createdBy', 'updatedBy', 'project', 'status', 'fields', 'revenueRecognitionTask', 'revenueRecognitionDetails', 'totalAllocatedMins', 'private'],
};
/** Task action endpoints return the default fields plus only the changed collection. */
export const taskActionShape = (extra: string): Shape => ({ defaults: [...TASK_SHAPE.defaults, extra] });
export const USER_SHAPE: Shape = {
  defaults: ['userId', 'email', 'firstName', 'lastName', 'type', 'status', 'fields', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy'],
  include: { holidayCalendar: ['holidayCalendar'] },
};
export const FIELD_SHAPE: Shape = {
  defaults: ['fieldId', 'fieldLabel', 'fieldDescription', 'fieldType', 'objectType', 'ratingScale', 'createdBy', 'updatedBy', 'createdAt', 'updatedAt', 'enabled', 'private'],
  include: { options: ['fieldOptions'] },
};
export const COMPANY_SHAPE: Shape = {
  defaults: ['companyId', 'companyName', 'visibility', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'description', 'accountOwner', 'fields'],
};

/** Optional keys of a shape: those that includeFields can unlock (enum values of the spec). */
export const subset = (obj: Record<string, any>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));

// ---------------------------------------------------------------- projects
const pctInt = (n: number) => Math.round(n);

export async function materializeProjects(db: DB, ids?: number[], lkIn?: Lookups): Promise<any[]> {
  const lk = lkIn ?? await loadLookups(db);
  const rows = ids ? await rowsIn(db, schema.projects, schema.projects.id, ids) : await db.select().from(schema.projects);
  rows.sort((a, b) => a.id - b.id);
  const pids = rows.map((r) => r.id);
  const [members, phases, tasks, entries, allocs, templates, fv] = await Promise.all([
    rowsIn(db, schema.projectMembers, schema.projectMembers.projectId, pids),
    rowsIn(db, schema.phases, schema.phases.projectId, pids),
    rowsIn(db, schema.tasks, schema.tasks.projectId, pids),
    rowsIn(db, schema.timeEntries, schema.timeEntries.projectId, pids),
    rowsIn(db, schema.resourceAllocations, schema.resourceAllocations.projectId, pids),
    db.select().from(schema.templates),
    loadFieldValues(db, lk, 'PROJECT', pids),
  ]);
  const mBy = group(members, (m) => m.projectId), phBy = group(phases, (m) => m.projectId), tBy = group(tasks, (m) => m.projectId);
  const eBy = group(entries.filter((e) => !e.deleted), (m) => m.projectId ?? 0), aBy = group(allocs, (m) => m.projectId);
  const tpl = new Map(templates.map((t) => [t.id, t]));
  const today = todayStr();

  return rows.map((p) => {
    const mem = mBy.get(p.id) ?? [];
    const ref = (uid: number) => userRef(lk, uid);
    const customers = mem.filter((m: any) => m.role === 'CUSTOMER').map((m: any) => ref(m.userId)).filter(Boolean);
    const champ = mem.find((m: any) => m.role === 'CHAMPION');
    const myTasks = (tBy.get(p.id) ?? []).filter((t: any) => !t.archived);
    const done = myTasks.filter((t: any) => statusCategory(lk, 'TASK', t.statusValue) === 'DONE').length;
    const progress = myTasks.length ? pctInt((done / myTasks.length) * 100) : 0;
    const tracked = (eBy.get(p.id) ?? []).reduce((s: number, e: any) => s + e.minutes, 0);
    const billable = (eBy.get(p.id) ?? []).filter((e: any) => e.billable).reduce((s: number, e: any) => s + e.minutes, 0);
    const allocated = (aBy.get(p.id) ?? []).reduce((s: number, a: any) => s + a.minutesPerDay * workingDays(a.startDate, a.endDate), 0);
    const budgetedMin = (p.budgetedHours ?? 0) * 60;
    const extra: any = p.extra ?? {};
    const fin = extra.financials ?? {};
    const planned = p.startDate && p.dueDate ? daysBetween(p.startDate, p.dueDate) : undefined;
    const currentPhases = (phBy.get(p.id) ?? []).sort(ORDER).filter((ph: any) => statusCategory(lk, 'PHASE', ph.statusValue) === 'IN_PROGRESS')
      .map((ph: any) => ({ phaseId: ph.id, phaseName: ph.name }));
    const customer = p.customerCompanyId != null ? lk.companies.get(p.customerCompanyId) : undefined;
    const inferred = inferProgress(lk, p, progress, today);
    const sources = ((p.templateIds as any[]) ?? []).map((s) => compact({
      templateId: s.templateId, templateName: tpl.get(s.templateId)?.name, prefix: s.prefix, startDate: s.startDate,
    }));
    return compact({
      projectId: p.id, projectName: p.name, startDate: p.startDate, dueDate: p.dueDate,
      createdAt: p.createdAt, updatedAt: p.updatedAt,
      owner: ref(p.ownerId),
      teamMembers: compact({ members: mem.filter((m: any) => m.role === 'MEMBER').map((m: any) => ref(m.userId)).filter(Boolean), customers, customerChampion: champ ? ref((champ as any).userId) : undefined }),
      status: statusObj(lk, 'PROJECT', p.statusValue),
      fields: fv.get(p.id) ?? [],
      customer: customer ? compact({ companyId: customer.id, companyName: customer.name, companyUrl: customer.url ?? undefined }) : undefined,
      partnerCompanies: ((extra.partnerCompanyIds as number[]) ?? []).map((id) => lk.companies.get(id)).filter(Boolean)
        .map((c: any) => compact({ companyId: c.id, companyName: c.name, companyUrl: c.url ?? undefined })),
      archived: p.archived, visibility: p.visibility, createdBy: ref(p.createdBy ?? p.ownerId), updatedBy: ref(p.updatedBy ?? p.ownerId),
      currency: p.currency ?? undefined,
      financials: compact({
        contractType: fin.contractType ?? 'NON_BILLABLE',
        revenueRecognitionType: fin.revenueRecognitionType,
        fixedFeeContract: fin.contractType === 'FIXED_FEE' ? { fixedFee: fin.fixedFeeContract?.fixedFee ?? p.projectFee ?? 0 } : undefined,
        timeAndMaterialContract: fin.contractType === 'TIME_AND_MATERIAL' ? fin.timeAndMaterialContract : undefined,
        subscriptionContract: fin.contractType === 'SUBSCRIPTION' ? fin.subscriptionContract : undefined,
        metrics: {
          actualRevenue: 0, estimatedRevenue: 0, actualCost: 0, estimatedCost: 0, actualProfit: 0, estimatedProfit: 0,
          actualProfitMargin: 0, estimatedProfitMargin: 0, estimateAtCompletion: Math.round(tracked / 6) / 10,
          estimationToCompletionInHours: Math.max(0, Math.round((allocated - tracked) / 6) / 10), ...(extra.metrics ?? {}),
        },
      }),
      // optional (includeFields)
      annualizedRecurringRevenue: p.annualizedRecurringRevenue ?? undefined, projectFee: p.projectFee ?? undefined,
      allocatedHours: Math.floor(allocated / 60), allocatedMinutes: allocated,
      budgetedHours: p.budgetedHours ?? undefined,
      percentageBudgetedHoursConsumed: budgetedMin > 0 ? Math.round((tracked / budgetedMin) * 10000) / 100 : 0,
      percentageBudgetConsumed: 0,
      billableHours: Math.floor(billable / 60), billableMinutes: billable,
      nonBillableHours: Math.floor((tracked - billable) / 60), nonBillableMinutes: tracked - billable,
      trackedHours: Math.floor(tracked / 60), trackedMinutes: tracked,
      progressPercentage: progress,
      startDateActual: p.startDateActual ?? undefined, dueDateActual: p.dueDateActual ?? undefined,
      currentPhases, autoAllocation: p.autoAllocation, sources, inferredProgress: inferred,
      plannedDurationInDays: planned,
      projectAgeInDays: p.startDateActual ? daysBetween(p.startDateActual, p.dueDateActual ?? today) : undefined,
      customersInvited: customers.length,
      customersJoined: customers.filter((c: any) => lk.users.get(c.userId)?.status === 'ACTIVE').length,
      externalReferenceId: p.externalReferenceId ?? undefined,
      remainingMinutes: budgetedMin > 0 ? Math.round(budgetedMin - tracked) : undefined,
      remainingHours: budgetedMin > 0 ? Math.floor((budgetedMin - tracked) / 60) : undefined,
    });
  });
}

function inferProgress(lk: Lookups, p: Row<typeof schema.projects>, progress: number, today: string): string {
  if (statusCategory(lk, 'PROJECT', p.statusValue) !== 'IN_PROGRESS' || !p.startDate || !p.dueDate) return 'NONE';
  const total = Math.max(1, daysBetween(p.startDate, p.dueDate));
  const elapsed = Math.min(100, Math.max(0, (daysBetween(p.startDate, today) / total) * 100));
  if (progress > elapsed + 15) return 'AHEAD_OF_TIME';
  if (progress < elapsed - 15) return 'RUNNING_LATE';
  return 'ON_TRACK';
}

// ---------------------------------------------------------------- phases
export async function materializePhases(db: DB, ids?: number[], lkIn?: Lookups): Promise<any[]> {
  const lk = lkIn ?? await loadLookups(db);
  const rows = ids ? await rowsIn(db, schema.phases, schema.phases.id, ids) : await db.select().from(schema.phases);
  const projects = new Map((await db.select({ id: schema.projects.id, name: schema.projects.name }).from(schema.projects)).map((p) => [p.id, p.name]));
  const phaseBudgets = await defaultBudgetsByProject(db);
  return rows.sort(ORDER).map((p) => compact({
    phaseId: p.id, phaseName: p.name, project: { projectId: p.projectId, projectName: projects.get(p.projectId) ?? '' },
    phaseDescription: p.description ?? undefined, startDate: p.startDate, dueDate: p.dueDate,
    startDateActual: p.startDateActual ?? undefined, dueDateActual: p.dueDateActual ?? undefined,
    createdAt: p.createdAt, updatedAt: p.updatedAt, createdBy: userRef(lk, p.createdBy), updatedBy: userRef(lk, p.updatedBy),
    status: statusObj(lk, 'PHASE', p.statusValue), budgets: phaseBudgets.get(p.projectId) ?? [], private: p.private,
  }));
}

/** Each task and phase reports its project's default budget (D64). */
async function defaultBudgetsByProject(db: DB): Promise<Map<number, { budgetId: number; budgetName: string }[]>> {
  const rows = await db.select({ id: schema.budgets.id, name: schema.budgets.name, projectId: schema.budgets.projectId, isDefault: schema.budgets.isDefault }).from(schema.budgets);
  const m = new Map<number, { budgetId: number; budgetName: string }[]>();
  for (const b of rows) if (b.isDefault) m.set(b.projectId, [{ budgetId: b.id, budgetName: b.name }]);
  return m;
}

// ---------------------------------------------------------------- tasks
export async function materializeTasks(db: DB, ids?: number[], lkIn?: Lookups): Promise<any[]> {
  const lk = lkIn ?? await loadLookups(db);
  const rows = ids ? await rowsIn(db, schema.tasks, schema.tasks.id, ids) : await db.select().from(schema.tasks);
  rows.sort((a, b) => a.id - b.id);
  const tids = rows.map((r) => r.id);
  const [people, deps, fv, projects, phases, allTasks] = await Promise.all([
    rowsIn(db, schema.taskPeople, schema.taskPeople.taskId, tids),
    rowsIn(db, schema.taskDependencies, schema.taskDependencies.taskId, tids),
    loadFieldValues(db, lk, 'TASK', tids),
    db.select({ id: schema.projects.id, name: schema.projects.name }).from(schema.projects),
    db.select({ id: schema.phases.id, name: schema.phases.name }).from(schema.phases),
    db.select({ id: schema.tasks.id, name: schema.tasks.name }).from(schema.tasks),
  ]);
  const pName = new Map(projects.map((p) => [p.id, p.name])), phName = new Map(phases.map((p) => [p.id, p.name])), tName = new Map(allTasks.map((p) => [p.id, p.name]));
  const peopleBy = group(people, (p) => p.taskId), depsBy = group(deps, (d) => d.taskId);
  const budgetsBy = await defaultBudgetsByProject(db);
  const roleOf = (placeholderId: number) => {
    const ph = lk.placeholders.get(placeholderId);
    const role = ph?.roleId != null ? lk.roles.get(ph.roleId) : undefined;
    return role ? { roleId: role.id, roleName: role.name } : undefined;
  };
  const split = (list: any[]) => ({
    members: list.filter((p) => p.userId != null).map((p) => userRef(lk, p.userId)).filter(Boolean),
    placeholders: list.filter((p) => p.placeholderId != null).map((p) => compact({
      placeholderId: p.placeholderId, placeholderName: lk.placeholders.get(p.placeholderId)?.name ?? '', role: roleOf(p.placeholderId),
    })),
  });
  return rows.map((t) => {
    const ppl = (peopleBy.get(t.id) ?? []).sort((a: any, b: any) => a.id - b.id);
    const cat = t.timeEntryCategoryId != null ? lk.categories.get(t.timeEntryCategoryId) : undefined;
    const prio = t.priorityValue != null ? lk.priorities.get(t.priorityValue) : undefined;
    return compact({
      taskId: t.id, taskName: t.name, taskDescription: t.descriptionHtml ?? undefined, startDate: t.startDate, dueDate: t.dueDate,
      archived: t.archived, effortInMinutes: t.effortMinutes, progress: t.progress, atRisk: t.atRisk,
      createdAt: t.createdAt, updatedAt: t.updatedAt, createdBy: userRef(lk, t.createdBy), updatedBy: userRef(lk, t.updatedBy),
      project: { projectId: t.projectId, projectName: pName.get(t.projectId) ?? '' },
      status: statusObj(lk, 'TASK', t.statusValue), fields: fv.get(t.id) ?? [],
      revenueRecognitionTask: false, revenueRecognitionDetails: [], totalAllocatedMins: 0,
      startDateActual: t.startDateActual, dueDateActual: t.dueDateActual, type: t.type,
      phase: t.phaseId != null ? { phaseId: t.phaseId, phaseName: phName.get(t.phaseId) ?? '' } : undefined,
      assignees: split(ppl.filter((p: any) => p.relation === 'ASSIGNEE')),
      followers: split(ppl.filter((p: any) => p.relation === 'FOLLOWER')),
      dependencies: (depsBy.get(t.id) ?? []).map((d: any) => ({ taskId: d.dependsOnTaskId, taskName: tName.get(d.dependsOnTaskId) ?? '' })),
      parent: t.parentTaskId != null ? { taskId: t.parentTaskId, taskName: tName.get(t.parentTaskId) ?? '' } : undefined,
      externalReferenceId: t.externalReferenceId, billable: t.billable,
      timeEntryCategory: cat ? { categoryId: cat.id, categoryName: cat.name } : undefined,
      budgets: budgetsBy.get(t.projectId) ?? [], csatEnabled: t.csatEnabled,
      priority: prio ? { value: prio.value, label: prio.label } : undefined,
      taskPrivateNote: t.privateNoteHtml ?? undefined, private: t.private,
    });
  });
}

// ---------------------------------------------------------------- users
export async function materializeUsers(db: DB, ids?: number[], lkIn?: Lookups): Promise<any[]> {
  const lk = lkIn ?? await loadLookups(db);
  const rows = ids ? await rowsIn(db, schema.users, schema.users.id, ids) : await db.select().from(schema.users);
  const fv = await loadFieldValues(db, lk, 'USER', rows.map((r) => r.id));
  return rows.sort((a, b) => a.id - b.id).map((u) => {
    const role = u.roleId != null ? lk.roles.get(u.roleId) : undefined;
    const co = u.companyId != null ? lk.companies.get(u.companyId) : undefined;
    const perm = u.permissionId != null ? lk.permissions.get(u.permissionId) : undefined;
    const cal = u.holidayCalendarId != null ? lk.calendars.get(u.holidayCalendarId) : undefined;
    return compact({
      userId: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, type: u.type, status: u.status,
      role: role ? { roleId: role.id, roleName: role.name } : undefined,
      company: co ? { companyId: co.id, companyName: co.name } : undefined,
      permission: perm ? { permissionId: perm.id, permissionName: perm.name } : undefined,
      fields: fv.get(u.id) ?? [],
      capacityInMinutes: u.capacityMinutes, holidayCalendar: cal ? { calenderId: cal.id, calenderName: cal.name } : undefined,
      profilePictureUrl: u.profilePictureUrl ?? undefined,
      createdAt: u.createdAt, createdBy: userRef(lk, u.createdBy), updatedAt: u.updatedAt, updatedBy: userRef(lk, u.updatedBy),
    });
  });
}

// ---------------------------------------------------------------- fields
export async function materializeFields(db: DB, ids?: number[], lkIn?: Lookups, includeNative = false): Promise<any[]> {
  const lk = lkIn ?? await loadLookups(db);
  let rows = ids ? await rowsIn(db, schema.fields, schema.fields.id, ids) : await db.select().from(schema.fields);
  if (!includeNative) rows = rows.filter((f) => !f.native);
  return rows.sort(ORDER).map((f) => compact({
    fieldId: f.id, fieldLabel: f.label, fieldDescription: f.description ?? undefined, fieldType: f.type, objectType: f.objectType,
    fieldOptions: (lk.options.get(f.id) ?? []).map((o) => compact({ optionValue: o.value, optionLabel: o.label, optionColor: o.color ?? 'GRAY' })),
    ratingScale: f.ratingScale ?? undefined, createdBy: userRef(lk, f.createdBy), updatedBy: userRef(lk, f.updatedBy),
    createdAt: f.createdAt, updatedAt: f.updatedAt, enabled: f.enabled, private: f.private,
  }));
}

// ---------------------------------------------------------------- companies
export function noteApi(lk: Lookups, n: Row<typeof schema.companyNotes>) {
  const f = lk.fields.get(n.fieldId);
  const opts = lk.options.get(n.fieldId) ?? [];
  return compact({
    noteId: n.id, fieldId: n.fieldId, fieldLabel: f?.label ?? '', noteTitle: n.title, noteText: n.text ?? '',
    tags: ((n.tagIds as number[]) ?? []).map((id) => opts.find((o) => o.value === id)).filter(Boolean)
      .map((o: any) => ({ tagId: o.value, label: o.label, color: String(o.color ?? 'GRAY').toLowerCase() })),
    createdAt: n.createdAt, updatedAt: n.updatedAt,
  });
}

export async function materializeCompanies(db: DB, ids?: number[], lkIn?: Lookups): Promise<any[]> {
  const lk = lkIn ?? await loadLookups(db);
  const rows = ids ? await rowsIn(db, schema.companies, schema.companies.id, ids) : await db.select().from(schema.companies);
  const cids = rows.map((r) => r.id);
  const [fv, notes] = await Promise.all([loadFieldValues(db, lk, 'COMPANY', cids), rowsIn(db, schema.companyNotes, schema.companyNotes.companyId, cids)]);
  const nBy = group(notes, (n) => n.companyId);
  return rows.sort((a, b) => a.id - b.id).map((c) => compact({
    companyId: c.id, companyName: c.name, companyUrl: c.url ?? undefined, visibility: c.visibility ?? 'EVERYONE',
    createdAt: c.createdAt, updatedAt: c.updatedAt, createdBy: userRef(lk, c.createdBy), updatedBy: userRef(lk, c.updatedBy),
    description: c.description ?? undefined, accountOwner: userRef(lk, c.accountOwnerId), fields: fv.get(c.id) ?? [],
    notes: (nBy.get(c.id) ?? []).sort((a: any, b: any) => a.id - b.id).map((n: any) => noteApi(lk, n)),
  }));
}

