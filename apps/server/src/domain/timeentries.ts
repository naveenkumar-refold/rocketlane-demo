import { and, eq } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import type { ServiceContext } from './context.js';
import { dateInput, isNil } from './common.js';
import { compact, loadLookups, userRef, type Lookups } from './lookups.js';
import { mustPhase, mustProject, mustTask, resolveUser, type UserInput } from './refs.js';
import { rowsIn } from './common.js';
import type { Shape } from './serialize.js';

export const MAX_DAY_MINUTES = 1440;
type TimeEntryRow = typeof schema.timeEntries.$inferSelect;

export const TIME_ENTRY_SHAPE: Shape = {
  defaults: ['timeEntryId', 'date', 'minutes', 'activityName', 'project', 'task', 'projectPhase', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy',
    'billable', 'user', 'category', 'budget', 'fields'],
  include: { notes: ['notes'], sourceType: ['sourceType'], deleted: ['deleted'], status: ['status'], submittedBy: ['submittedBy'], submittedAt: ['submittedAt'],
    approvedBy: ['approvedBy'], approvedAt: ['approvedAt'], rejectedBy: ['rejectedBy'], rejectedAt: ['rejectedAt'], costRate: ['costRate'], billRate: ['billRate'] },
};

/** Time entries as full API objects. Deleted entries are included (flagged `deleted`); callers filter. */
export async function materializeTimeEntries(db: DB, ids?: number[], lkIn?: Lookups): Promise<any[]> {
  const lk = lkIn ?? await loadLookups(db);
  const rows = ids ? await rowsIn(db, schema.timeEntries, schema.timeEntries.id, ids) : await db.select().from(schema.timeEntries);
  rows.sort((a, b) => a.id - b.id);
  const [projects, phases, tasks, budgets] = await Promise.all([
    db.select().from(schema.projects), db.select().from(schema.phases), db.select().from(schema.tasks), db.select().from(schema.budgets),
  ]);
  const P = new Map(projects.map((r) => [r.id, r])), PH = new Map(phases.map((r) => [r.id, r])), T = new Map(tasks.map((r) => [r.id, r])), B = new Map(budgets.map((r) => [r.id, r]));
  return rows.map((e) => {
    const x: any = e.extra ?? {};
    const task = e.taskId != null ? T.get(e.taskId) : undefined;
    const phase = PH.get(e.phaseId ?? task?.phaseId ?? -1);
    const project = P.get(e.projectId ?? task?.projectId ?? phase?.projectId ?? -1);
    const cat = e.categoryId != null ? lk.categories.get(e.categoryId) : undefined;
    const bud = e.budgetId != null ? B.get(e.budgetId) : undefined;
    const sourceType = x.sourceType ?? (task ? (task.type === 'MILESTONE' ? 'MILESTONE' : 'TASK') : e.phaseId != null ? 'PHASE' : e.projectId != null ? 'PROJECT' : 'ADHOC');
    const ref = (id: number | null | undefined) => userRef(lk, id);
    return compact({
      timeEntryId: e.id, date: e.date, minutes: e.minutes, activityName: e.activityName,
      project: project ? { projectName: project.name, projectId: project.id } : undefined,
      task: task ? { taskName: task.name, taskId: task.id } : undefined,
      projectPhase: phase ? { phaseId: phase.id, phaseName: phase.name } : undefined,
      createdAt: e.createdAt, updatedAt: e.updatedAt, createdBy: ref(e.createdBy), updatedBy: ref(e.updatedBy),
      billable: e.billable, user: ref(e.userId), notes: e.notes,
      category: cat ? { categoryName: cat.name, categoryId: cat.id } : undefined,
      sourceType, status: e.status ?? 'NOT_SUBMITTED',
      submittedBy: ref(x.submittedBy), submittedAt: x.submittedAt, approvedBy: ref(x.approvedBy), approvedAt: x.approvedAt,
      rejectedBy: ref(x.rejectedBy), rejectedAt: x.rejectedAt, deleted: e.deleted,
      costRate: x.costRate, billRate: x.billRate,
      budget: bud ? { budgetId: bud.id, budgetName: bud.name } : undefined,
      fields: [],
    });
  });
}

async function mustEntry(db: DB, id: number): Promise<TimeEntryRow> {
  const r = await db.query.timeEntries.findFirst({ where: eq(schema.timeEntries.id, id) });
  if (!r || r.deleted) throw notFound();
  return r;
}

export async function getTimeEntry(db: DB, id: number) {
  await mustEntry(db, id);
  return (await materializeTimeEntries(db, [id]))[0];
}

function checkMinutes(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) throw badRequest('minutes must be an integer', 'minutes');
  if (v < 0) throw badRequest('Minutes is negative', 'minutes');
  if (v < 1) throw badRequest('minutes must be at least 1', 'minutes');
  if (v > MAX_DAY_MINUTES) throw badRequest(`minutes cannot exceed ${MAX_DAY_MINUTES}`, 'minutes');
  return v;
}

/** A user's total for one date must stay within 24 hours. */
async function checkDailyCap(db: DB, userId: number, date: string, minutes: number, exceptId?: number) {
  const rows = await db.select().from(schema.timeEntries).where(and(eq(schema.timeEntries.userId, userId), eq(schema.timeEntries.date, date)));
  const other = rows.filter((r) => !r.deleted && r.id !== exceptId).reduce((s, r) => s + r.minutes, 0);
  if (other + minutes > MAX_DAY_MINUTES) {
    throw badRequest(`Total time for ${date} would be ${other + minutes} minutes; a user can track at most ${MAX_DAY_MINUTES} minutes per day`, 'minutes');
  }
}

async function resolveCategory(db: DB, c: { categoryId?: number; categoryName?: string } | null | undefined): Promise<number | null | undefined> {
  if (c === undefined) return undefined;
  if (c === null) return null;
  const all = await db.select().from(schema.timeEntryCategories);
  const found = c.categoryId != null ? all.find((x) => x.id === c.categoryId) : all.find((x) => x.name.toLowerCase() === String(c.categoryName ?? '').toLowerCase());
  if (!found) throw notFound();
  return found.id;
}

export interface TimeEntryInput {
  date?: string; minutes?: number; activityName?: string | null; project?: { projectId: number }; task?: { taskId: number }; projectPhase?: { phaseId: number };
  billable?: boolean; user?: UserInput; notes?: string | null; category?: { categoryId?: number; categoryName?: string } | null; budget?: { budgetId: number } | null;
}

export async function createTimeEntry(ctx: ServiceContext, input: TimeEntryInput) {
  const { db } = ctx;
  if (isNil(input.date)) throw badRequest('date is required', 'date');
  const date = dateInput(input.date, 'date')!;
  const minutes = checkMinutes(input.minutes);
  const hasActivity = typeof input.activityName === 'string' && input.activityName.trim() !== '';
  const sources = [hasActivity, !!input.task, !!input.projectPhase, !!input.project].filter(Boolean).length;
  if (sources === 0) throw badRequest('One of activityName, task, projectPhase or project is required', 'activityName');
  if (sources > 1) throw badRequest('Only one of activityName, task, projectPhase or project can be provided', 'activityName');

  const user = input.user && (input.user.userId != null || input.user.emailId) ? await resolveUser(db, input.user, 'user') : null;
  const userId = user?.id ?? ctx.actor.user.userId;
  let projectId: number | null = null, phaseId: number | null = null, taskId: number | null = null;
  if (input.task) { const t = await mustTask(db, input.task.taskId); taskId = t.id; projectId = t.projectId; }
  else if (input.projectPhase) { const p = await mustPhase(db, input.projectPhase.phaseId); phaseId = p.id; projectId = p.projectId; }
  else if (input.project) projectId = (await mustProject(db, input.project.projectId)).id;
  const categoryId = (await resolveCategory(db, input.category)) ?? null;

  let budgetId: number | null = null;
  if (input.budget) {
    const b = await db.query.budgets.findFirst({ where: eq(schema.budgets.id, input.budget.budgetId) });
    if (!b) throw notFound();
    if (projectId == null || b.projectId !== projectId) throw badRequest('budget does not belong to the time entry\'s project', 'budget.budgetId');
    budgetId = b.id;
  } else if (projectId != null) {
    budgetId = (await db.query.budgets.findFirst({ where: and(eq(schema.budgets.projectId, projectId), eq(schema.budgets.isDefault, true)) }))?.id ?? null;
  }

  await checkDailyCap(db, userId, date, minutes);
  const id = await nextId(db), now = Date.now(), actor = ctx.actor.user.userId;
  await db.insert(schema.timeEntries).values({
    id, userId, date, minutes, activityName: hasActivity ? input.activityName! : null, projectId, phaseId, taskId, categoryId, budgetId,
    billable: input.billable ?? true, notes: input.notes ?? null, status: 'NOT_SUBMITTED', deleted: false, extra: null,
    createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
  });
  return getTimeEntry(db, id);
}

/** Update: `date` and `minutes` are mandatory (the daily total is re-checked); activityName, notes, billable, category are optional. */
export async function updateTimeEntry(ctx: ServiceContext, id: number, input: TimeEntryInput) {
  const { db } = ctx;
  const cur = await mustEntry(db, id);
  if (isNil(input.date)) throw badRequest('date is required', 'date');
  if (isNil(input.minutes)) throw badRequest('minutes is required', 'minutes');
  const date = dateInput(input.date, 'date')!;
  const minutes = checkMinutes(input.minutes);
  await checkDailyCap(db, cur.userId, date, minutes, id);
  const set: Partial<TimeEntryRow> = { date, minutes, updatedAt: Date.now(), updatedBy: ctx.actor.user.userId };
  // activityName only applies to ad-hoc entries (the other sources are named by their task/phase/project)
  if (input.activityName !== undefined && cur.taskId == null && cur.phaseId == null && cur.projectId == null) {
    if (typeof input.activityName !== 'string' || input.activityName.trim() === '') throw badRequest('activityName cannot be empty', 'activityName');
    set.activityName = input.activityName;
  }
  if (input.notes !== undefined) set.notes = input.notes;
  if (input.billable !== undefined) set.billable = input.billable;
  const cat = await resolveCategory(db, input.category);
  if (cat !== undefined) set.categoryId = cat;
  await db.update(schema.timeEntries).set(set).where(eq(schema.timeEntries.id, id));
  return getTimeEntry(db, id);
}

/** Soft delete: the entry stays visible with `includeDeleted.eq=true`. */
export async function deleteTimeEntry(ctx: ServiceContext, id: number) {
  await mustEntry(ctx.db, id);
  await ctx.db.update(schema.timeEntries).set({ deleted: true, updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.timeEntries.id, id));
}

export async function listCategories(db: DB) {
  const rows = await db.select().from(schema.timeEntryCategories);
  return rows.sort((a, b) => a.id - b.id).map((c) => ({ categoryName: c.name, categoryId: c.id }));
}
