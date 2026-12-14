import { and, eq } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import { addDays, todayStr } from '../lib/dates.js';
import type { ServiceContext } from './context.js';
import { checkDateOrder, dateInput, diffFields, emitEvent, nonEmpty, statusActuals } from './common.js';
import { loadLookups, statusCategory, compact } from './lookups.js';
import { materializeProjects } from './serialize.js';
import { mustCompany, mustProject, mustStatus, resolveUser, resolveUsers, type UserInput } from './refs.js';
import { resolveFieldInputs, writeFieldValues, deleteFieldValuesOf, type FieldValueInput } from './fieldvalues.js';
import { createCompany, findCompanyByName } from './companies.js';
import { createPhase } from './phases.js';
import { addTaskAssignees, createTask, deleteTaskCascade } from './tasks.js';
import { deletePhase } from './phases.js';

export interface TemplateSource { templateId: number; startDate: string; prefix?: string }
export interface ProjectInput {
  projectName?: string; startDate?: string | null; dueDate?: string | null; visibility?: 'EVERYONE' | 'MEMBERS';
  owner?: UserInput; teamMembers?: { members?: UserInput[]; customers?: UserInput[]; customerChampion?: UserInput };
  status?: { value: number }; fields?: FieldValueInput[];
  customer?: { companyId?: number; companyName?: string };
  partners?: Array<{ companyId?: number; companyName?: string }>;
  sources?: TemplateSource[];
  placeholders?: Array<{ placeholderId: number; user: UserInput }>;
  annualizedRecurringRevenue?: number | null; projectFee?: number | null; autoAllocation?: boolean; autoCreateCompany?: boolean;
  budgetedHours?: number | null; externalReferenceId?: string | null; currency?: string;
  financials?: Record<string, any>;
  archived?: boolean;
  /** UI-only project columns (not part of the API object). */
  customerDomains?: string[]; logoColor?: string | null;
}

export async function getProject(db: DB, id: number) {
  await mustProject(db, id);
  return (await materializeProjects(db, [id]))[0];
}

async function resolveCompany(ctx: ServiceContext, ref: { companyId?: number; companyName?: string } | undefined, path: string, createIfMissing: boolean, ownerId: number) {
  const { db } = ctx;
  if (!ref || (ref.companyId == null && !ref.companyName)) throw badRequest('companyId or companyName is required', path);
  if (ref.companyId != null) return mustCompany(db, ref.companyId);
  const found = await findCompanyByName(db, ref.companyName!);
  if (found) return found;
  if (!createIfMissing) throw notFound();
  const c = await createCompany(ctx, { companyName: ref.companyName!, accountOwner: { userId: ownerId } });
  return mustCompany(db, c.companyId);
}

async function setMembers(db: DB, projectId: number, role: 'MEMBER' | 'CUSTOMER' | 'CHAMPION', users: Array<{ id: number }>) {
  for (const u of users) {
    const ex = await db.query.projectMembers.findFirst({ where: and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, u.id), eq(schema.projectMembers.role, role)) });
    if (!ex) await db.insert(schema.projectMembers).values({ projectId, userId: u.id, role });
  }
}

export async function createProject(ctx: ServiceContext, input: ProjectInput & { projectName: string; customer: NonNullable<ProjectInput['customer']> }) {
  const { db } = ctx;
  const name = nonEmpty(input.projectName, 'projectName');
  const owner = input.owner ? await resolveUser(db, input.owner, 'owner') : await resolveUser(db, { userId: ctx.actor.user.userId }, 'owner');
  const customer = await resolveCompany(ctx, input.customer, 'customer', input.autoCreateCompany !== false, owner.id);
  const partners = [];
  for (let i = 0; i < (input.partners ?? []).length; i++) partners.push(await resolveCompany(ctx, input.partners![i], `partners.${i}`, false, owner.id));
  let startDate = dateInput(input.startDate, 'startDate'), dueDate = dateInput(input.dueDate, 'dueDate');
  const sources = input.sources ?? [];
  if (sources.length && !startDate) throw badRequest('startDate is required when sources are given', 'startDate');
  const tpls: Array<typeof schema.templates.$inferSelect> = [];
  for (let i = 0; i < sources.length; i++) {
    const t = await db.query.templates.findFirst({ where: eq(schema.templates.id, sources[i].templateId) });
    if (!t) throw notFound();
    tpls.push(t);
    dateInput(sources[i].startDate, `sources.${i}.startDate`);
  }
  if (sources.length && !dueDate) {
    dueDate = sources.map((s, i) => addDays(s.startDate, Math.max((tpls[i].durationDays ?? 1) - 1, 0))).sort().pop()!;
  }
  checkDateOrder(startDate, dueDate);
  const statusValue = input.status?.value ?? 1;
  await mustStatus(db, 'PROJECT', statusValue);
  const lk = await loadLookups(db);
  const fieldRows = resolveFieldInputs(lk, 'PROJECT', input.fields);
  const members = await resolveUsers(db, input.teamMembers?.members, 'teamMembers.members');
  const customers = await resolveUsers(db, input.teamMembers?.customers, 'teamMembers.customers');
  const champion = input.teamMembers?.customerChampion ? await resolveUser(db, input.teamMembers.customerChampion, 'teamMembers.customerChampion') : null;
  if (input.budgetedHours != null && input.budgetedHours < 0) throw badRequest('budgetedHours must not be negative', 'budgetedHours');
  const actuals = statusActuals(undefined, statusCategory(lk, 'PROJECT', statusValue), { startDateActual: null, dueDateActual: null }, todayStr());
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  await db.insert(schema.projects).values({
    id, name, customerCompanyId: customer.id, ownerId: owner.id, statusValue, startDate: startDate ?? null, dueDate: dueDate ?? null, ...actuals,
    visibility: input.visibility ?? 'EVERYONE', currency: input.currency ?? 'USD',
    annualizedRecurringRevenue: input.annualizedRecurringRevenue ?? null, projectFee: input.projectFee ?? null,
    budgetedHours: input.budgetedHours ?? null, autoAllocation: input.autoAllocation ?? false, externalReferenceId: input.externalReferenceId ?? null,
    templateIds: [], extra: { partnerCompanyIds: partners.map((p) => p.id), financials: input.financials ?? undefined },
    createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  await setMembers(db, id, 'MEMBER', members);
  await setMembers(db, id, 'CUSTOMER', customers);
  if (champion) await setMembers(db, id, 'CHAMPION', [champion]);
  await writeFieldValues(db, 'PROJECT', id, fieldRows);
  const created = (await materializeProjects(db, [id]))[0];
  await emitEvent(ctx, 'PROJECT_CREATED', 'PROJECT', id, id, null, created);
  for (const s of sources) await applyTemplate(ctx, id, s);
  for (let i = 0; i < (input.placeholders ?? []).length; i++) {
    await assignPlaceholders(ctx, id, [input.placeholders![i]]);
  }
  return (await materializeProjects(db, [id]))[0];
}

export async function updateProject(ctx: ServiceContext, id: number, patch: ProjectInput) {
  const { db } = ctx;
  const row = await mustProject(db, id);
  const before = (await materializeProjects(db, [id]))[0];
  const set: Partial<typeof schema.projects.$inferInsert> = {};
  if (patch.projectName !== undefined) set.name = nonEmpty(patch.projectName, 'projectName');
  const sd = dateInput(patch.startDate, 'startDate'), dd = dateInput(patch.dueDate, 'dueDate');
  if (sd !== undefined) set.startDate = sd;
  if (dd !== undefined) set.dueDate = dd;
  checkDateOrder(set.startDate !== undefined ? set.startDate : row.startDate, set.dueDate !== undefined ? set.dueDate : row.dueDate);
  if (patch.visibility !== undefined) set.visibility = patch.visibility;
  if (patch.owner) set.ownerId = (await resolveUser(db, patch.owner, 'owner')).id;
  if (patch.annualizedRecurringRevenue !== undefined) set.annualizedRecurringRevenue = patch.annualizedRecurringRevenue;
  if (patch.projectFee !== undefined) set.projectFee = patch.projectFee;
  if (patch.autoAllocation !== undefined) set.autoAllocation = patch.autoAllocation;
  if (patch.budgetedHours !== undefined) {
    if (patch.budgetedHours !== null && patch.budgetedHours < 0) throw badRequest('budgetedHours must not be negative', 'budgetedHours');
    set.budgetedHours = patch.budgetedHours;
  }
  if (patch.externalReferenceId !== undefined) set.externalReferenceId = patch.externalReferenceId;
  if (patch.archived !== undefined) set.archived = patch.archived;
  if (patch.customerDomains !== undefined) set.customerDomains = patch.customerDomains;
  if (patch.logoColor !== undefined) set.logoColor = patch.logoColor;
  const lk = await loadLookups(db);
  if (patch.status && patch.status.value !== row.statusValue) {
    await mustStatus(db, 'PROJECT', patch.status.value);
    set.statusValue = patch.status.value;
    Object.assign(set, statusActuals(statusCategory(lk, 'PROJECT', row.statusValue), statusCategory(lk, 'PROJECT', patch.status.value), row, todayStr()));
  }
  const fieldRows = resolveFieldInputs(lk, 'PROJECT', patch.fields);
  if (Object.keys(set).length) await db.update(schema.projects).set(set).where(eq(schema.projects.id, id));
  await writeFieldValues(db, 'PROJECT', id, fieldRows);
  return finishProjectUpdate(ctx, id, before, Object.keys(set).length > 0 || fieldRows.length > 0);
}

async function finishProjectUpdate(ctx: ServiceContext, id: number, before: any, wrote: boolean, eventType: 'PROJECT_UPDATED' | 'PROJECT_ARCHIVED' = 'PROJECT_UPDATED') {
  const { db } = ctx;
  let after = (await materializeProjects(db, [id]))[0];
  const changed = diffFields(before, after);
  if (!wrote || changed.length === 0) return after;
  await db.update(schema.projects).set({ updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.projects.id, id));
  after = (await materializeProjects(db, [id]))[0];
  await emitEvent(ctx, eventType, 'PROJECT', id, id, before, after, changed);
  return after;
}

export async function archiveProject(ctx: ServiceContext, id: number) {
  const { db } = ctx;
  await mustProject(db, id);
  const before = (await materializeProjects(db, [id]))[0];
  await db.update(schema.projects).set({ archived: true }).where(eq(schema.projects.id, id));
  return finishProjectUpdate(ctx, id, before, true, 'PROJECT_ARCHIVED');
}

/** Cascades: TASK_DELETED per task (subtasks first), PHASE_DELETED per phase, then PROJECT_DELETED. */
export async function deleteProject(ctx: ServiceContext, id: number) {
  const { db } = ctx;
  await mustProject(db, id);
  const before = (await materializeProjects(db, [id]))[0];
  const rootIds = (await db.select().from(schema.tasks).where(eq(schema.tasks.projectId, id))).filter((t) => t.parentTaskId == null).map((t) => t.id);
  for (const t of rootIds) if (await db.query.tasks.findFirst({ where: eq(schema.tasks.id, t) })) await deleteTaskCascade(ctx, t);
  for (const t of await db.select({ id: schema.tasks.id }).from(schema.tasks).where(eq(schema.tasks.projectId, id))) await deleteTaskCascade(ctx, t.id);
  for (const p of (await db.select().from(schema.phases).where(eq(schema.phases.projectId, id))).sort((a, b) => a.position - b.position)) await deletePhase(ctx, p.id);
  const spaces = await db.select().from(schema.spaces).where(eq(schema.spaces.projectId, id));
  for (const s of spaces) await db.delete(schema.spaceDocuments).where(eq(schema.spaceDocuments.spaceId, s.id));
  await db.delete(schema.spaces).where(eq(schema.spaces.projectId, id));
  await db.delete(schema.budgets).where(eq(schema.budgets.projectId, id));
  await db.delete(schema.resourceAllocations).where(eq(schema.resourceAllocations.projectId, id));
  await db.update(schema.timeEntries).set({ deleted: true }).where(eq(schema.timeEntries.projectId, id));
  await db.delete(schema.projectMembers).where(eq(schema.projectMembers.projectId, id));
  await db.delete(schema.projectPlaceholders).where(eq(schema.projectPlaceholders.projectId, id));
  await deleteFieldValuesOf(db, 'PROJECT', id);
  await db.delete(schema.projects).where(eq(schema.projects.id, id));
  await emitEvent(ctx, 'PROJECT_DELETED', 'PROJECT', id, id, before, null);
}

// ---------------------------------------------------------------- members
export async function addProjectMembers(ctx: ServiceContext, id: number, input: { members?: UserInput[]; customers?: UserInput[] }) {
  const { db } = ctx;
  await mustProject(db, id);
  const before = (await materializeProjects(db, [id]))[0];
  const members = await resolveUsers(db, input.members, 'members');
  const customers = await resolveUsers(db, input.customers, 'customers');
  await setMembers(db, id, 'MEMBER', members);
  await setMembers(db, id, 'CUSTOMER', customers);
  return finishProjectUpdate(ctx, id, before, true);
}

export async function removeProjectMembers(ctx: ServiceContext, id: number, input: { members: UserInput[] }) {
  const { db } = ctx;
  const row = await mustProject(db, id);
  const before = (await materializeProjects(db, [id]))[0];
  const users = await resolveUsers(db, input.members, 'members');
  for (const u of users) {
    if (u.id === row.ownerId) throw badRequest('The project owner cannot be removed from the project', 'members');
    await db.delete(schema.projectMembers).where(and(eq(schema.projectMembers.projectId, id), eq(schema.projectMembers.userId, u.id)));
  }
  return finishProjectUpdate(ctx, id, before, true);
}

// ---------------------------------------------------------------- templates
/** Instantiate a template's phases, tasks and placeholders into a project (offsets from `source.startDate`). */
export async function applyTemplate(ctx: ServiceContext, projectId: number, source: TemplateSource) {
  const { db } = ctx;
  const project = await mustProject(db, projectId);
  const tpl = await db.query.templates.findFirst({ where: eq(schema.templates.id, source.templateId) });
  if (!tpl) throw notFound();
  const start = dateInput(source.startDate, 'startDate');
  if (!start) throw badRequest('startDate is required', 'startDate');
  const pre = source.prefix ? `${source.prefix} ` : '';
  const tphases = (await db.select().from(schema.templatePhases).where(eq(schema.templatePhases.templateId, tpl.id))).sort((a, b) => a.position - b.position || a.id - b.id);
  const ttasks = (await db.select().from(schema.templateTasks).where(eq(schema.templateTasks.templateId, tpl.id))).sort((a, b) => a.position - b.position || a.id - b.id);
  const phaseOf = new Map<number, number>(), taskOf = new Map<number, number>();
  const placeholderIds = new Set<number>();
  for (const tp of tphases) {
    const ps = addDays(start, tp.startOffsetDays);
    const p = await createPhase(ctx, {
      phaseName: pre + tp.name, phaseDescription: tp.description, startDate: ps, dueDate: addDays(ps, Math.max(tp.durationDays - 1, 0)),
      private: tp.private, project: { projectId },
    });
    phaseOf.set(tp.id, p.phaseId);
  }
  // Parents are created before their subtasks.
  const pending = [...ttasks];
  let guard = pending.length + 1;
  while (pending.length && guard-- > 0) {
    for (let i = 0; i < pending.length; i++) {
      const tt = pending[i];
      if (tt.parentTemplateTaskId != null && !taskOf.has(tt.parentTemplateTaskId)) continue;
      pending.splice(i--, 1);
      const ts = addDays(start, tt.startOffsetDays);
      const phs = ((tt.placeholderIds as number[]) ?? []);
      phs.forEach((x) => placeholderIds.add(x));
      const t = await createTask(ctx, {
        taskName: pre + tt.name, taskDescription: tt.description, type: tt.type === 'MILESTONE' ? 'MILESTONE' : 'TASK',
        kind: tt.type === 'FORM' ? 'form' : tt.type === 'SHEET' ? 'sheet' : null, project: { projectId },
        phase: tt.templatePhaseId != null && phaseOf.has(tt.templatePhaseId) ? { phaseId: phaseOf.get(tt.templatePhaseId)! } : undefined,
        parent: tt.parentTemplateTaskId != null ? { taskId: taskOf.get(tt.parentTemplateTaskId)! } : undefined,
        startDate: ts, dueDate: addDays(ts, Math.max(tt.durationDays - 1, 0)), effortInMinutes: tt.effortMinutes, private: tt.private,
        assignees: phs.length ? { placeholders: phs.map((placeholderId) => ({ placeholderId })) } : undefined,
      });
      taskOf.set(tt.id, t.taskId);
    }
  }
  const existing = await db.select().from(schema.projectPlaceholders).where(eq(schema.projectPlaceholders.projectId, projectId));
  for (const pid of placeholderIds) {
    if (!existing.some((e) => e.placeholderId === pid)) await db.insert(schema.projectPlaceholders).values({ id: await nextId(db), projectId, placeholderId: pid });
  }
  // Record the source and extend the project's dates to cover the template.
  const before = (await materializeProjects(db, [projectId]))[0];
  const sources = [...((project.templateIds as TemplateSource[]) ?? []), compact({ templateId: tpl.id, prefix: source.prefix, startDate: start })];
  const end = addDays(start, Math.max((tpl.durationDays ?? 1) - 1, 0));
  const set: Partial<typeof schema.projects.$inferInsert> = { templateIds: sources as any };
  if (!project.startDate) set.startDate = start;
  if (!project.dueDate || project.dueDate < end) set.dueDate = end;
  await db.update(schema.projects).set(set).where(eq(schema.projects.id, projectId));
  return finishProjectUpdate(ctx, projectId, before, true);
}

export async function importTemplates(ctx: ServiceContext, projectId: number, sources: TemplateSource[]) {
  await mustProject(ctx.db, projectId);
  for (const s of sources) if (!(await ctx.db.query.templates.findFirst({ where: eq(schema.templates.id, s.templateId) }))) throw notFound();
  for (const s of sources) await applyTemplate(ctx, projectId, s);
  return getProject(ctx.db, projectId);
}

// ---------------------------------------------------------------- placeholders
export async function listProjectPlaceholders(db: DB, projectId: number) {
  const p = await mustProject(db, projectId);
  const lk = await loadLookups(db);
  const rows = (await db.select().from(schema.projectPlaceholders).where(eq(schema.projectPlaceholders.projectId, projectId))).sort((a, b) => a.id - b.id);
  return rows.map((r) => {
    const ph = lk.placeholders.get(r.placeholderId);
    const role = ph?.roleId != null ? lk.roles.get(ph.roleId) : undefined;
    return {
      placeholderId: r.placeholderId, placeholderName: ph?.name ?? '', project: { projectId, projectName: p.name },
      role: role ? { roleId: role.id, roleName: role.name } : undefined, placeholderType: 'NATIVE' as const,
      createdAt: p.createdAt, updatedAt: p.updatedAt,
      userId: r.userId,
    };
  });
}

export async function placeholderAssignments(db: DB, projectId: number) {
  const lk = await loadLookups(db);
  const list = await listProjectPlaceholders(db, projectId);
  return list.map((p) => {
    const u = p.userId != null ? lk.users.get(p.userId) : undefined;
    const role = u?.roleId != null ? lk.roles.get(u.roleId) : undefined;
    return compact({
      placeholder: { placeholderId: p.placeholderId, placeholderName: p.placeholderName },
      placeholderStatus: u ? 'ASSIGNED' : 'UNASSIGNED',
      user: u ? compact({ emailId: u.email, userId: u.id, firstName: u.firstName, lastName: u.lastName, role: role?.name }) : undefined,
    });
  });
}

/**
 * Assign real users to the project's placeholders. The user joins the project as a member if needed, and
 * tasks assigned to the placeholder get the user as assignee (TASK_UPDATED per task).
 */
export async function assignPlaceholders(ctx: ServiceContext, projectId: number, input: Array<{ placeholderId: number; user: UserInput }>) {
  const { db } = ctx;
  const row = await mustProject(db, projectId);
  const before = (await materializeProjects(db, [projectId]))[0];
  const resolved = [];
  for (let i = 0; i < input.length; i++) {
    const pp = await db.query.projectPlaceholders.findFirst({ where: and(eq(schema.projectPlaceholders.projectId, projectId), eq(schema.projectPlaceholders.placeholderId, input[i].placeholderId)) });
    if (!pp) throw notFound();
    resolved.push({ pp, user: await resolveUser(db, input[i].user, `${i}.user`) });
  }
  for (const { pp, user } of resolved) {
    await db.update(schema.projectPlaceholders).set({ userId: user.id }).where(eq(schema.projectPlaceholders.id, pp.id));
    if (user.id !== row.ownerId) await setMembers(db, projectId, user.type === 'CUSTOMER' ? 'CUSTOMER' : 'MEMBER', [user]);
    const tasks = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(eq(schema.tasks.projectId, projectId));
    for (const t of tasks) {
      const has = await db.query.taskPeople.findFirst({ where: and(eq(schema.taskPeople.taskId, t.id), eq(schema.taskPeople.relation, 'ASSIGNEE'), eq(schema.taskPeople.placeholderId, pp.placeholderId)) });
      if (has) await addTaskAssignees(ctx, t.id, { members: [{ userId: user.id }] });
    }
  }
  await finishProjectUpdate(ctx, projectId, before, true);
  return { project: (await materializeProjects(db, [projectId]))[0], placeholders: await placeholderAssignments(db, projectId) };
}

export async function unassignPlaceholders(ctx: ServiceContext, projectId: number, input: Array<{ placeholderId: number }>) {
  const { db } = ctx;
  await mustProject(db, projectId);
  for (const i of input) {
    const pp = await db.query.projectPlaceholders.findFirst({ where: and(eq(schema.projectPlaceholders.projectId, projectId), eq(schema.projectPlaceholders.placeholderId, i.placeholderId)) });
    if (!pp) throw notFound();
    await db.update(schema.projectPlaceholders).set({ userId: null }).where(eq(schema.projectPlaceholders.id, pp.id));
  }
  return { project: (await materializeProjects(db, [projectId]))[0], placeholders: await placeholderAssignments(db, projectId) };
}
