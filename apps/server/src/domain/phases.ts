import { and, eq, max } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest } from '../lib/errors.js';
import { todayStr } from '../lib/dates.js';
import type { ServiceContext } from './context.js';
import { checkDateOrder, dateInput, diffFields, emitEvent, nonEmpty, statusActuals } from './common.js';
import { loadLookups, statusCategory } from './lookups.js';
import { materializePhases } from './serialize.js';
import { mustPhase, mustProject, mustStatus } from './refs.js';
import { deleteTaskCascade } from './tasks.js';

export interface PhaseInput {
  phaseName?: string; phaseDescription?: string | null; startDate?: string | null; dueDate?: string | null;
  status?: { value: number }; private?: boolean;
  project?: { projectId: number };
}

export async function getPhase(db: DB, id: number) {
  await mustPhase(db, id);
  return (await materializePhases(db, [id]))[0];
}

export async function createPhase(ctx: ServiceContext, input: PhaseInput & { phaseName: string; project: { projectId: number } }, opts: { silent?: boolean } = {}) {
  const { db } = ctx;
  const name = nonEmpty(input.phaseName, 'phaseName');
  const startDate = dateInput(input.startDate, 'startDate'), dueDate = dateInput(input.dueDate, 'dueDate');
  if (!startDate) throw badRequest('startDate is required', 'startDate');
  if (!dueDate) throw badRequest('dueDate is required', 'dueDate');
  checkDateOrder(startDate, dueDate);
  const statusValue = input.status?.value ?? 1;
  await mustStatus(db, 'PHASE', statusValue);
  const project = await mustProject(db, input.project?.projectId);
  const lk = await loadLookups(db);
  const cat = statusCategory(lk, 'PHASE', statusValue);
  const actuals = statusActuals(undefined, cat, { startDateActual: null, dueDateActual: null }, todayStr());
  const [{ m }] = await db.select({ m: max(schema.phases.position) }).from(schema.phases).where(eq(schema.phases.projectId, project.id));
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  await db.insert(schema.phases).values({
    id, projectId: project.id, name, description: input.phaseDescription ?? null, startDate, dueDate, ...actuals,
    statusValue, private: input.private ?? false, position: (m ?? 0) + 1, createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  const after = (await materializePhases(db, [id]))[0];
  if (!opts.silent) await emitEvent(ctx, 'PHASE_CREATED', 'PHASE', id, project.id, null, after);
  return after;
}

export async function updatePhase(ctx: ServiceContext, id: number, patch: PhaseInput) {
  const { db } = ctx;
  const row = await mustPhase(db, id);
  const before = (await materializePhases(db, [id]))[0];
  const set: Partial<typeof schema.phases.$inferInsert> = {};
  if (patch.phaseName !== undefined) set.name = nonEmpty(patch.phaseName, 'phaseName');
  if (patch.phaseDescription !== undefined) set.description = patch.phaseDescription;
  const sd = dateInput(patch.startDate, 'startDate'), dd = dateInput(patch.dueDate, 'dueDate');
  if (sd === null) throw badRequest('startDate cannot be cleared', 'startDate');
  if (dd === null) throw badRequest('dueDate cannot be cleared', 'dueDate');
  if (sd) set.startDate = sd;
  if (dd) set.dueDate = dd;
  checkDateOrder(set.startDate ?? row.startDate, set.dueDate ?? row.dueDate);
  if (patch.private !== undefined) set.private = patch.private;
  if (patch.status && patch.status.value !== row.statusValue) {
    await mustStatus(db, 'PHASE', patch.status.value);
    const lk = await loadLookups(db);
    set.statusValue = patch.status.value;
    Object.assign(set, statusActuals(statusCategory(lk, 'PHASE', row.statusValue), statusCategory(lk, 'PHASE', patch.status.value), row, todayStr()));
  }
  if (Object.keys(set).length === 0) return before;
  await db.update(schema.phases).set({ ...set, updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.phases.id, id));
  const after = (await materializePhases(db, [id]))[0];
  const changed = diffFields(before, after);
  if (changed.length) await emitEvent(ctx, 'PHASE_UPDATED', 'PHASE', id, row.projectId, before, after, changed);
  return after;
}

/** Deletes the phase and, as in Rocketlane, its tasks (TASK_DELETED events first, then PHASE_DELETED). */
export async function deletePhase(ctx: ServiceContext, id: number, opts: { silent?: boolean } = {}) {
  const { db } = ctx;
  const row = await mustPhase(db, id);
  const before = (await materializePhases(db, [id]))[0];
  const tasks = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(and(eq(schema.tasks.phaseId, id), eq(schema.tasks.projectId, row.projectId)));
  for (const t of tasks) {
    const still = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, t.id) });
    if (still) await deleteTaskCascade(ctx, t.id, opts);
  }
  await db.delete(schema.phases).where(eq(schema.phases.id, id));
  if (!opts.silent) await emitEvent(ctx, 'PHASE_DELETED', 'PHASE', id, row.projectId, before, null);
}

/** Reorder a project's phases to match `ids` (UI-only: positions are not part of the API object, so no event). */
export async function reorderPhases(ctx: ServiceContext, projectId: number, ids: number[]) {
  const { db } = ctx;
  await mustProject(db, projectId);
  for (let i = 0; i < ids.length; i++) {
    const ph = await mustPhase(db, ids[i]);
    if (ph.projectId !== projectId) throw badRequest('Phase does not belong to the project', 'ids');
    await db.update(schema.phases).set({ position: i + 1 }).where(eq(schema.phases.id, ids[i]));
  }
}
