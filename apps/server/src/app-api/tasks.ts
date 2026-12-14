import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { loadLookups, statusCategory, type Lookups } from '../domain/lookups.js';
import { materializeTasks } from '../domain/serialize.js';
import {
  addTaskAssignees, addTaskDependencies, createTask, deleteTask, moveTaskToPhase, removeTaskAssignees, removeTaskDependencies, updateTask, type TaskInput,
} from '../domain/tasks.js';
import { addConversationMessage, listConversation } from '../domain/conversations.js';
import { mustProject, mustTask } from '../domain/refs.js';
import { todayStr } from '../lib/dates.js';
import { uiContext } from './session.js';
import { body, fullName, pid, statusInfo } from './util.js';

export interface TaskFilter {
  projectId?: number; phaseId?: number; parentId?: number; view?: string; userId?: number; incomplete?: boolean; includeSubtasks?: boolean; q?: string;
}

export async function taskRows(db: DB, lk: Lookups, f: TaskFilter) {
  const [tasks, phases, projects, people] = await Promise.all([
    db.select().from(schema.tasks), db.select().from(schema.phases), db.select().from(schema.projects), db.select().from(schema.taskPeople),
  ]);
  const today = todayStr();
  const phaseOrder = new Map<number, number>();
  const byProject = new Map<number, typeof phases>();
  for (const p of phases) (byProject.get(p.projectId) ?? byProject.set(p.projectId, []).get(p.projectId)!).push(p);
  for (const list of byProject.values()) list.sort((a, b) => a.position - b.position || a.id - b.id).forEach((p, i) => phaseOrder.set(p.id, i));
  const phaseBy = new Map(phases.map((p) => [p.id, p]));
  const projBy = new Map(projects.map((p) => [p.id, p]));
  const assigneesOf = (tid: number) => people.filter((p) => p.taskId === tid && p.relation === 'ASSIGNEE');
  const subCount = new Map<number, number>();
  for (const t of tasks) if (t.parentTaskId != null) subCount.set(t.parentTaskId, (subCount.get(t.parentTaskId) ?? 0) + 1);

  let list = tasks.filter((t) => !t.archived);
  if (f.projectId != null) list = list.filter((t) => t.projectId === f.projectId);
  if (f.phaseId != null) list = list.filter((t) => t.phaseId === f.phaseId);
  if (f.parentId != null) list = list.filter((t) => t.parentTaskId === f.parentId);
  else if (!f.includeSubtasks) list = list.filter((t) => t.parentTaskId == null);
  const cat = (t: (typeof tasks)[number]) => statusCategory(lk, 'TASK', t.statusValue);
  if (f.incomplete) list = list.filter((t) => cat(t) !== 'DONE');
  switch (f.view) {
    case 'mine': list = list.filter((t) => assigneesOf(t.id).some((a) => a.userId === f.userId)); break;
    case 'created': list = list.filter((t) => t.createdBy === f.userId); break;
    case 'overdue': list = list.filter((t) => t.dueDate && t.dueDate < today && cat(t) !== 'DONE'); break;
    case 'unassigned': list = list.filter((t) => assigneesOf(t.id).length === 0); break;
    case 'nodue': list = list.filter((t) => !t.dueDate); break;
    case 'atrisk': list = list.filter((t) => t.atRisk); break;
    case 'blocked': list = list.filter((t) => lk.statuses.get(`TASK:${t.statusValue}`)?.label === 'Blocked'); break;
    case 'milestones': list = list.filter((t) => t.type === 'MILESTONE'); break;
  }
  if (f.q) list = list.filter((t) => t.name.toLowerCase().includes(f.q!.toLowerCase()));
  list.sort((a, b) => a.projectId - b.projectId || (phaseOrder.get(a.phaseId ?? -1) ?? 999) - (phaseOrder.get(b.phaseId ?? -1) ?? 999) || a.position - b.position || a.id - b.id);
  return list.map((t) => {
    const ph = t.phaseId != null ? phaseBy.get(t.phaseId) : undefined;
    const pr = projBy.get(t.projectId);
    const company = pr?.customerCompanyId != null ? lk.companies.get(pr.customerCompanyId) : undefined;
    return {
      taskId: t.id, name: t.name, type: t.type, kind: t.kind, coverImage: t.coverImage, private: t.private, atRisk: t.atRisk, progress: t.progress,
      status: statusInfo(lk, 'TASK', t.statusValue), phase: ph ? { phaseId: ph.id, name: ph.name, index: phaseOrder.get(ph.id) ?? 0 } : null,
      project: { projectId: t.projectId, name: pr?.name ?? '', customerName: company?.name ?? '' },
      assignees: assigneesOf(t.id).map((a) => (a.userId != null
        ? { userId: a.userId, name: fullName(lk.users.get(a.userId)) }
        : { userId: null, placeholderId: a.placeholderId, name: lk.placeholders.get(a.placeholderId!)?.name ?? 'Placeholder' })),
      priority: t.priorityValue != null ? { value: t.priorityValue, label: lk.priorities.get(t.priorityValue)?.label ?? '' } : null,
      startDate: t.startDate, dueDate: t.dueDate, createdBy: t.createdBy, parentId: t.parentTaskId, subtaskCount: subCount.get(t.id) ?? 0,
      position: t.position,
    };
  });
}

async function taskDetail(app: FastifyInstance, id: number) {
  const { db } = app;
  const lk = await loadLookups(db);
  const row = await mustTask(db, id);
  const api = (await materializeTasks(db, [id], lk))[0];
  const project = await mustProject(db, row.projectId);
  const phases = (await db.select().from(schema.phases).where(eq(schema.phases.projectId, row.projectId))).sort((a, b) => a.position - b.position || a.id - b.id);
  const subtasks = await taskRows(db, lk, { parentId: id });
  const parent = row.parentTaskId != null ? await db.query.tasks.findFirst({ where: eq(schema.tasks.id, row.parentTaskId) }) : null;
  const fvs = new Map<number, any>(((api.fields as any[]) ?? []).map((f) => [f.fieldId, f]));
  const defs = [...lk.fields.values()].filter((f) => f.objectType === 'TASK' && !f.native && f.enabled).sort((a, b) => a.position - b.position);
  const customFields = defs.map((f) => ({
    fieldId: f.id, label: f.label, type: f.type, section: f.section ?? 'Custom fields', description: f.description,
    options: (lk.options.get(f.id) ?? []).map((o) => ({ value: o.value, label: o.label, color: o.color })),
    value: fvs.get(f.id)?.fieldValue ?? null, valueLabel: fvs.get(f.id)?.fieldValueLabel ?? null,
  }));
  const people = await db.select().from(schema.taskPeople).where(eq(schema.taskPeople.taskId, id));
  const assignees = people.filter((p) => p.relation === 'ASSIGNEE').map((a) => (a.userId != null
    ? { userId: a.userId, name: fullName(lk.users.get(a.userId)) } : { userId: null, placeholderId: a.placeholderId, name: lk.placeholders.get(a.placeholderId!)?.name ?? 'Placeholder' }));
  const followers = people.filter((p) => p.relation === 'FOLLOWER').map((a) => ({ userId: a.userId, name: fullName(lk.users.get(a.userId!)) }));
  const budget = (await db.select().from(schema.budgets).where(eq(schema.budgets.projectId, row.projectId))).find((b) => b.isDefault);
  const createdBy = row.createdBy != null ? lk.users.get(row.createdBy) : undefined;
  return {
    ...api, taskId: id, name: row.name, description: row.descriptionHtml ?? '', privateNote: row.privateNoteHtml ?? '',
    kind: row.kind, coverImage: row.coverImage, isPrivate: row.private,
    statusInfo: statusInfo(lk, 'TASK', row.statusValue), phaseId: row.phaseId, parentId: row.parentTaskId, parentName: parent?.name ?? null,
    projectId: row.projectId, projectName: project.name, phases: phases.map((p) => ({ phaseId: p.id, name: p.name })),
    assigneeList: assignees, followerList: followers, subtasks, customFields, budgetName: budget?.name ?? null,
    createdByName: fullName(createdBy), conversation: await listConversation(db, id),
    dependencyList: await Promise.all(((api.dependencies as any[]) ?? []).map(async (d) => {
      const t = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, d.taskId) });
      return { taskId: d.taskId, name: d.taskName, statusInfo: t ? statusInfo(lk, 'TASK', t.statusValue) : null };
    })),
  };
}

/** Translate the SPA's flat patch into a domain TaskInput. */
function toInput(b: any): TaskInput {
  const p: TaskInput = {};
  if ('name' in b) p.taskName = b.name;
  if ('description' in b) p.taskDescription = b.description;
  if ('privateNote' in b) p.taskPrivateNote = b.privateNote;
  for (const k of ['startDate', 'dueDate', 'progress', 'atRisk', 'type', 'private', 'kind'] as const) if (k in b) (p as any)[k] = b[k];
  if ('effortInMinutes' in b) p.effortInMinutes = b.effortInMinutes;
  if ('statusValue' in b && b.statusValue != null) p.status = { value: b.statusValue };
  if ('priorityValue' in b) p.priority = b.priorityValue == null ? null : { value: b.priorityValue };
  if ('fields' in b) p.fields = b.fields;
  return p;
}

export async function taskRoutes(app: FastifyInstance) {
  app.get('/app/tasks', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const lk = await loadLookups(app.db);
    const rows = await taskRows(app.db, lk, {
      projectId: q.projectId ? Number(q.projectId) : undefined, phaseId: q.phaseId ? Number(q.phaseId) : undefined,
      view: q.view, userId: req.user!.userId, incomplete: q.incomplete === '1', includeSubtasks: q.includeSubtasks === '1', q: q.q,
    });
    return { data: rows };
  });

  app.get('/app/tasks/:id', async (req) => taskDetail(app, pid(req)));

  app.post('/app/tasks', async (req) => {
    const b = body(req);
    const input: any = { ...toInput(b), taskName: b.name, project: { projectId: b.projectId } };
    if (b.phaseId) input.phase = { phaseId: b.phaseId };
    if (b.parentTaskId) input.parent = { taskId: b.parentTaskId };
    if (b.assigneeIds?.length) input.assignees = { members: b.assigneeIds.map((userId: number) => ({ userId })) };
    const t = await createTask(uiContext(app, req), input);
    return taskDetail(app, t.taskId);
  });

  app.patch('/app/tasks/:id', async (req) => {
    const id = pid(req), b = body(req), ctx = uiContext(app, req);
    const patch = toInput(b);
    if (Object.keys(patch).length) await updateTask(ctx, id, patch);
    if (b.phaseId != null) {
      const cur = await mustTask(app.db, id);
      if (cur.phaseId !== b.phaseId) await moveTaskToPhase(ctx, id, { phase: { phaseId: b.phaseId } });
    }
    if (Array.isArray(b.assigneeIds)) {
      const cur = (await app.db.select().from(schema.taskPeople).where(eq(schema.taskPeople.taskId, id))).filter((p) => p.relation === 'ASSIGNEE' && p.userId != null).map((p) => p.userId!);
      const add = b.assigneeIds.filter((u: number) => !cur.includes(u)), rem = cur.filter((u) => !b.assigneeIds.includes(u));
      if (add.length) await addTaskAssignees(ctx, id, { members: add.map((userId: number) => ({ userId })) });
      if (rem.length) await removeTaskAssignees(ctx, id, { members: rem.map((userId: number) => ({ userId })) });
    }
    return taskDetail(app, id);
  });

  app.post('/app/tasks/:id/duplicate', async (req) => {
    const id = pid(req);
    const src = await mustTask(app.db, id);
    const full = (await materializeTasks(app.db, [id]))[0];
    const input: any = {
      taskName: `${src.name} (copy)`, project: { projectId: src.projectId }, taskDescription: src.descriptionHtml, startDate: src.startDate, dueDate: src.dueDate,
      effortInMinutes: src.effortMinutes, type: src.type, private: src.private, priority: src.priorityValue != null ? { value: src.priorityValue } : undefined,
      fields: ((full.fields as any[]) ?? []).map((f) => ({ fieldId: f.fieldId, fieldValue: f.fieldValue })), kind: src.kind,
      assignees: { members: ((full.assignees?.members as any[]) ?? []).map((m) => ({ userId: m.userId })) },
    };
    if (src.phaseId) input.phase = { phaseId: src.phaseId };
    if (src.parentTaskId) input.parent = { taskId: src.parentTaskId };
    const t = await createTask(uiContext(app, req), input);
    return taskDetail(app, t.taskId);
  });

  app.delete('/app/tasks/:id', async (req, reply) => { await deleteTask(uiContext(app, req), pid(req)); reply.code(204).send(); });

  app.post('/app/tasks/:id/conversations', async (req) => addConversationMessage(uiContext(app, req), pid(req), body(req)));

  app.post('/app/tasks/:id/dependencies', async (req) => {
    const id = pid(req);
    await addTaskDependencies(uiContext(app, req), id, { dependencies: [{ taskId: body(req).taskId }] });
    return taskDetail(app, id);
  });
  app.delete('/app/tasks/:id/dependencies/:depId', async (req) => {
    const id = pid(req);
    await removeTaskDependencies(uiContext(app, req), id, { dependencies: [{ taskId: pid(req, 'depId') }] });
    return taskDetail(app, id);
  });
}
