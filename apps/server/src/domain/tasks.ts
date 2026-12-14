import { and, eq, inArray, max, or } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import { todayStr } from '../lib/dates.js';
import type { ServiceContext } from './context.js';
import { checkDateOrder, dateInput, diffFields, emitEvent, nonEmpty, statusActuals } from './common.js';
import { loadLookups, statusCategory } from './lookups.js';
import { materializeTasks } from './serialize.js';
import { mustPhase, mustProject, mustStatus, mustTask, resolveUsers, type UserInput } from './refs.js';
import { deleteFieldValuesOf, resolveFieldInputs, writeFieldValues, type FieldValueInput } from './fieldvalues.js';

export interface PeopleInput { members?: UserInput[]; placeholders?: Array<{ placeholderId: number }> }
export interface TaskInput {
  taskName?: string; taskDescription?: string | null; taskPrivateNote?: string | null;
  startDate?: string | null; dueDate?: string | null; effortInMinutes?: number | null; progress?: number; atRisk?: boolean;
  type?: 'TASK' | 'MILESTONE'; project?: { projectId: number }; phase?: { phaseId: number } | null; status?: { value: number };
  fields?: FieldValueInput[]; assignees?: PeopleInput; followers?: PeopleInput; parent?: { taskId: number } | null;
  externalReferenceId?: string | null; private?: boolean;
  /** Not in the public API schema; used by the UI / seed / sync. */
  priority?: { value: number } | null; billable?: boolean; csatEnabled?: boolean; archived?: boolean; kind?: string | null;
}

export async function getTask(db: DB, id: number) {
  await mustTask(db, id);
  return (await materializeTasks(db, [id]))[0];
}

function checkEffort(v: unknown) {
  if (v === undefined || v === null) return;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw badRequest('effortInMinutes must be a non-negative integer', 'effortInMinutes');
}
function checkProgress(v: unknown) {
  if (v === undefined) return;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100) throw badRequest('progress must be an integer between 0 and 100', 'progress');
}
async function mustPriority(db: DB, v: number) {
  const p = await db.query.priorities.findFirst({ where: eq(schema.priorities.value, v) });
  if (!p) throw badRequest(`Unknown priority value ${v}`, 'priority.value');
}
async function mustPlaceholder(db: DB, id: number, path: string) {
  const p = await db.query.templatePlaceholders.findFirst({ where: eq(schema.templatePlaceholders.id, id) });
  if (!p) throw notFound();
  void path;
}

interface ResolvedPeople { users: Array<{ id: number }>; placeholders: number[] }
/** Resolve (and validate) people references up front so a failed reference never leaves a half-written task. */
async function resolvePeople(db: DB, input: PeopleInput | undefined, path: string): Promise<ResolvedPeople> {
  if (!input) return { users: [], placeholders: [] };
  const users = await resolveUsers(db, input.members, `${path}.members`);
  for (const ph of input.placeholders ?? []) await mustPlaceholder(db, ph.placeholderId, `${path}.placeholders`);
  return { users, placeholders: (input.placeholders ?? []).map((p) => p.placeholderId) };
}

async function insertPeople(db: DB, taskId: number, relation: 'ASSIGNEE' | 'FOLLOWER', r: ResolvedPeople) {
  const existing = await db.select().from(schema.taskPeople).where(and(eq(schema.taskPeople.taskId, taskId), eq(schema.taskPeople.relation, relation)));
  for (const u of r.users) {
    if (existing.some((e) => e.userId === u.id)) continue;
    await db.insert(schema.taskPeople).values({ id: await nextId(db), taskId, relation, userId: u.id });
    existing.push({ id: 0, taskId, relation, userId: u.id, placeholderId: null });
  }
  for (const ph of r.placeholders) {
    if (existing.some((e) => e.placeholderId === ph)) continue;
    await db.insert(schema.taskPeople).values({ id: await nextId(db), taskId, relation, placeholderId: ph });
    existing.push({ id: 0, taskId, relation, userId: null, placeholderId: ph });
  }
}

async function addPeople(db: DB, taskId: number, relation: 'ASSIGNEE' | 'FOLLOWER', input: PeopleInput | undefined, path: string) {
  await insertPeople(db, taskId, relation, await resolvePeople(db, input, path));
}

export async function createTask(ctx: ServiceContext, input: TaskInput & { taskName: string; project: { projectId: number } }, opts: { silent?: boolean; position?: number } = {}) {
  const { db } = ctx;
  const name = nonEmpty(input.taskName, 'taskName');
  const sd = dateInput(input.startDate, 'startDate'), dd = dateInput(input.dueDate, 'dueDate');
  checkDateOrder(sd, dd);
  checkEffort(input.effortInMinutes); checkProgress(input.progress);
  const statusValue = input.status?.value ?? 1;
  await mustStatus(db, 'TASK', statusValue);
  const project = await mustProject(db, input.project?.projectId);
  let parent = null as null | typeof schema.tasks.$inferSelect;
  if (input.parent) {
    parent = await mustTask(db, input.parent.taskId);
    if (parent.projectId !== project.id) throw badRequest('Parent task must belong to the same project', 'parent.taskId');
  }
  let phaseId: number | null = null;
  if (input.phase?.phaseId != null) {
    const ph = await mustPhase(db, input.phase.phaseId);
    if (ph.projectId !== project.id) throw badRequest('Phase does not belong to the project', 'phase.phaseId');
    phaseId = ph.id;
  } else if (parent) phaseId = parent.phaseId;
  if (input.priority) await mustPriority(db, input.priority.value);
  const lk = await loadLookups(db);
  const fieldRows = resolveFieldInputs(lk, 'TASK', input.fields);
  const assignees = await resolvePeople(db, input.assignees, 'assignees');
  const followers = await resolvePeople(db, input.followers, 'followers');
  const actuals = statusActuals(undefined, statusCategory(lk, 'TASK', statusValue), { startDateActual: null, dueDateActual: null }, todayStr());
  let position = opts.position;
  if (position === undefined) {
    const [{ m }] = await db.select({ m: max(schema.tasks.position) }).from(schema.tasks).where(eq(schema.tasks.projectId, project.id));
    position = (m ?? 0) + 1;
  }
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  await db.insert(schema.tasks).values({
    id, projectId: project.id, phaseId, parentTaskId: parent?.id ?? null, name,
    descriptionHtml: input.taskDescription ?? null, privateNoteHtml: input.taskPrivateNote ?? null,
    type: input.type ?? 'TASK', statusValue, priorityValue: input.priority?.value ?? null,
    startDate: sd ?? null, dueDate: dd ?? null, ...actuals, effortMinutes: input.effortInMinutes ?? null,
    progress: input.progress ?? 0, atRisk: input.atRisk ?? false, archived: input.archived ?? false, private: input.private ?? false,
    billable: input.billable ?? true, csatEnabled: input.csatEnabled ?? false, externalReferenceId: input.externalReferenceId ?? null,
    kind: input.kind ?? null, position, createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  await insertPeople(db, id, 'ASSIGNEE', assignees);
  await insertPeople(db, id, 'FOLLOWER', followers);
  await writeFieldValues(db, 'TASK', id, fieldRows);
  const after = (await materializeTasks(db, [id]))[0];
  if (!opts.silent) await emitEvent(ctx, 'TASK_CREATED', 'TASK', id, project.id, null, after);
  return after;
}

export async function updateTask(ctx: ServiceContext, id: number, patch: TaskInput) {
  const { db } = ctx;
  const row = await mustTask(db, id);
  const before = (await materializeTasks(db, [id]))[0];
  const set: Partial<typeof schema.tasks.$inferInsert> = {};
  if (patch.taskName !== undefined) set.name = nonEmpty(patch.taskName, 'taskName');
  if (patch.taskDescription !== undefined) set.descriptionHtml = patch.taskDescription;
  if (patch.taskPrivateNote !== undefined) set.privateNoteHtml = patch.taskPrivateNote;
  const sd = dateInput(patch.startDate, 'startDate'), dd = dateInput(patch.dueDate, 'dueDate');
  if (sd !== undefined) set.startDate = sd;
  if (dd !== undefined) set.dueDate = dd;
  checkDateOrder(set.startDate !== undefined ? set.startDate : row.startDate, set.dueDate !== undefined ? set.dueDate : row.dueDate);
  if (patch.effortInMinutes !== undefined) { checkEffort(patch.effortInMinutes); set.effortMinutes = patch.effortInMinutes; }
  if (patch.progress !== undefined) { checkProgress(patch.progress); set.progress = patch.progress; }
  if (patch.atRisk !== undefined) set.atRisk = patch.atRisk;
  if (patch.type !== undefined) set.type = patch.type;
  if (patch.externalReferenceId !== undefined) set.externalReferenceId = patch.externalReferenceId;
  if (patch.private !== undefined) set.private = patch.private;
  if (patch.billable !== undefined) set.billable = patch.billable;
  if (patch.csatEnabled !== undefined) set.csatEnabled = patch.csatEnabled;
  if (patch.archived !== undefined) set.archived = patch.archived;
  if (patch.kind !== undefined) set.kind = patch.kind;
  if (patch.priority !== undefined) {
    if (patch.priority) await mustPriority(db, patch.priority.value);
    set.priorityValue = patch.priority?.value ?? null;
  }
  const lk = await loadLookups(db);
  if (patch.status && patch.status.value !== row.statusValue) {
    await mustStatus(db, 'TASK', patch.status.value);
    set.statusValue = patch.status.value;
    Object.assign(set, statusActuals(statusCategory(lk, 'TASK', row.statusValue), statusCategory(lk, 'TASK', patch.status.value), row, todayStr()));
  }
  if (patch.phase !== undefined) {
    if (patch.phase === null) set.phaseId = null;
    else {
      const ph = await mustPhase(db, patch.phase.phaseId);
      if (ph.projectId !== row.projectId) throw badRequest('Phase does not belong to the project', 'phase.phaseId');
      set.phaseId = ph.id;
    }
  }
  const fieldRows = resolveFieldInputs(lk, 'TASK', patch.fields);
  if (Object.keys(set).length) {
    await db.update(schema.tasks).set(set).where(eq(schema.tasks.id, id));
  }
  await writeFieldValues(db, 'TASK', id, fieldRows);
  return finishUpdate(ctx, id, row.projectId, before, Object.keys(set).length > 0 || fieldRows.length > 0);
}

/** Re-read, bump audit fields if anything changed, emit TASK_UPDATED with the changed top-level fields. */
async function finishUpdate(ctx: ServiceContext, id: number, projectId: number, before: any, wrote: boolean) {
  const { db } = ctx;
  let after = (await materializeTasks(db, [id]))[0];
  const changed = diffFields(before, after);
  if (!wrote || changed.length === 0) return after;
  await db.update(schema.tasks).set({ updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.tasks.id, id));
  after = (await materializeTasks(db, [id]))[0];
  await emitEvent(ctx, 'TASK_UPDATED', 'TASK', id, projectId, before, after, changed);
  return after;
}

/** Delete a task and its subtasks (children first), emitting TASK_DELETED for each. */
export async function deleteTaskCascade(ctx: ServiceContext, id: number, opts: { silent?: boolean } = {}) {
  const { db } = ctx;
  const row = await mustTask(db, id);
  const children = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(eq(schema.tasks.parentTaskId, id));
  for (const c of children) await deleteTaskCascade(ctx, c.id, opts);
  const before = (await materializeTasks(db, [id]))[0];
  await db.delete(schema.taskPeople).where(eq(schema.taskPeople.taskId, id));
  await db.delete(schema.taskDependencies).where(or(eq(schema.taskDependencies.taskId, id), eq(schema.taskDependencies.dependsOnTaskId, id)));
  await db.delete(schema.conversations).where(eq(schema.conversations.taskId, id));
  await deleteFieldValuesOf(db, 'TASK', id);
  await db.delete(schema.tasks).where(eq(schema.tasks.id, id));
  if (!opts.silent) await emitEvent(ctx, 'TASK_DELETED', 'TASK', id, row.projectId, before, null);
}
export const deleteTask = deleteTaskCascade;

// ---------------------------------------------------------------- action endpoints (each emits TASK_UPDATED)
async function people(ctx: ServiceContext, id: number, relation: 'ASSIGNEE' | 'FOLLOWER', input: PeopleInput, add: boolean) {
  const { db } = ctx;
  const row = await mustTask(db, id);
  const before = (await materializeTasks(db, [id]))[0];
  const path = relation === 'ASSIGNEE' ? 'assignees' : 'followers';
  if (add) await addPeople(db, id, relation, input, path);
  else {
    const users = await resolveUsers(db, input.members, 'members');
    const uids = users.map((u) => u.id), phs = (input.placeholders ?? []).map((p) => p.placeholderId);
    const cond = [uids.length ? inArray(schema.taskPeople.userId, uids) : undefined, phs.length ? inArray(schema.taskPeople.placeholderId, phs) : undefined].filter(Boolean) as any[];
    if (cond.length) await db.delete(schema.taskPeople).where(and(eq(schema.taskPeople.taskId, id), eq(schema.taskPeople.relation, relation), or(...cond)));
  }
  return finishUpdate(ctx, id, row.projectId, before, true);
}
export const addTaskAssignees = (ctx: ServiceContext, id: number, input: PeopleInput) => people(ctx, id, 'ASSIGNEE', input, true);
export const removeTaskAssignees = (ctx: ServiceContext, id: number, input: PeopleInput) => people(ctx, id, 'ASSIGNEE', input, false);
export const addTaskFollowers = (ctx: ServiceContext, id: number, input: { members?: UserInput[] }) => people(ctx, id, 'FOLLOWER', input, true);
export const removeTaskFollowers = (ctx: ServiceContext, id: number, input: { members?: UserInput[] }) => people(ctx, id, 'FOLLOWER', input, false);

async function reaches(db: DB, from: number, target: number, seen = new Set<number>()): Promise<boolean> {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  const next = await db.select().from(schema.taskDependencies).where(eq(schema.taskDependencies.taskId, from));
  for (const n of next) if (await reaches(db, n.dependsOnTaskId, target, seen)) return true;
  return false;
}

export async function addTaskDependencies(ctx: ServiceContext, id: number, input: { dependencies: Array<{ taskId: number }> }) {
  const { db } = ctx;
  const row = await mustTask(db, id);
  const before = (await materializeTasks(db, [id]))[0];
  for (let i = 0; i < input.dependencies.length; i++) {
    const dep = await mustTask(db, input.dependencies[i].taskId);
    const path = `dependencies.${i}.taskId`;
    if (dep.id === id) throw badRequest('A task cannot depend on itself', path);
    if (dep.projectId !== row.projectId) throw badRequest('Dependencies must belong to the same project', path);
    if (await reaches(db, dep.id, id)) throw badRequest('Dependency would create a cycle', path);
    const exists = await db.query.taskDependencies.findFirst({ where: and(eq(schema.taskDependencies.taskId, id), eq(schema.taskDependencies.dependsOnTaskId, dep.id)) });
    if (!exists) await db.insert(schema.taskDependencies).values({ taskId: id, dependsOnTaskId: dep.id });
  }
  return finishUpdate(ctx, id, row.projectId, before, true);
}

export async function removeTaskDependencies(ctx: ServiceContext, id: number, input: { dependencies: Array<{ taskId: number }> }) {
  const { db } = ctx;
  const row = await mustTask(db, id);
  const before = (await materializeTasks(db, [id]))[0];
  const ids = input.dependencies.map((d) => d.taskId).filter((x) => x != null);
  if (ids.length) await db.delete(schema.taskDependencies).where(and(eq(schema.taskDependencies.taskId, id), inArray(schema.taskDependencies.dependsOnTaskId, ids)));
  return finishUpdate(ctx, id, row.projectId, before, true);
}

export async function moveTaskToPhase(ctx: ServiceContext, id: number, input: { phase: { phaseId: number } }) {
  const { db } = ctx;
  const row = await mustTask(db, id);
  const before = (await materializeTasks(db, [id]))[0];
  const ph = await mustPhase(db, input.phase?.phaseId);
  if (ph.projectId !== row.projectId) throw badRequest('Phase does not belong to the task\'s project', 'phase.phaseId');
  await db.update(schema.tasks).set({ phaseId: ph.id }).where(eq(schema.tasks.id, id));
  // Subtasks follow their parent.
  await db.update(schema.tasks).set({ phaseId: ph.id }).where(eq(schema.tasks.parentTaskId, id));
  return finishUpdate(ctx, id, row.projectId, before, true);
}
