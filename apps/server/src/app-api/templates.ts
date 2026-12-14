import type { FastifyInstance } from 'fastify';
import { eq, or } from 'drizzle-orm';
import { schema, nextId } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import { loadLookups } from '../domain/lookups.js';
import { nonEmpty } from '../domain/common.js';
import { body, fullName, pid } from './util.js';

async function templateDetail(app: FastifyInstance, id: number) {
  const { db } = app;
  const t = await db.query.templates.findFirst({ where: eq(schema.templates.id, id) });
  if (!t) throw notFound();
  const lk = await loadLookups(db);
  const [phases, tasks] = await Promise.all([
    db.select().from(schema.templatePhases).where(eq(schema.templatePhases.templateId, id)),
    db.select().from(schema.templateTasks).where(eq(schema.templateTasks.templateId, id)),
  ]);
  const ord = (a: { position: number; id: number }, b: { position: number; id: number }) => a.position - b.position || a.id - b.id;
  const taskOut = (x: typeof tasks[number]) => ({
    taskId: x.id, name: x.name, description: x.description ?? '', type: x.type, startOffsetDays: x.startOffsetDays, durationDays: x.durationDays, effortMinutes: x.effortMinutes,
    private: x.private, parentId: x.parentTemplateTaskId, phaseId: x.templatePhaseId,
    placeholders: ((x.placeholderIds as number[]) ?? []).map((pidv) => ({ placeholderId: pidv, name: lk.placeholders.get(pidv)?.name ?? '?' })),
  });
  return {
    templateId: t.id, name: t.name, folder: t.folder, description: t.description, durationDays: t.durationDays,
    updatedAt: t.updatedAt, createdAt: t.createdAt, updatedByName: fullName(lk.users.get(t.updatedBy ?? -1)), createdByName: fullName(lk.users.get(t.createdBy ?? -1)),
    phases: phases.sort(ord).map((p) => ({
      phaseId: p.id, name: p.name, description: p.description ?? '', startOffsetDays: p.startOffsetDays, durationDays: p.durationDays, private: p.private,
      tasks: tasks.filter((x) => x.templatePhaseId === p.id).sort(ord).map(taskOut),
    })),
  };
}

async function touch(app: FastifyInstance, templateId: number, userId: number) {
  await app.db.update(schema.templates).set({ updatedAt: Date.now(), updatedBy: userId }).where(eq(schema.templates.id, templateId));
}

export async function templateRoutes(app: FastifyInstance) {
  const { db } = app;
  app.get('/app/templates', async () => {
    const lk = await loadLookups(db);
    const [ts, ph, tk] = await Promise.all([db.select().from(schema.templates), db.select().from(schema.templatePhases), db.select().from(schema.templateTasks)]);
    return {
      data: ts.sort((a, b) => a.id - b.id).map((t) => ({
        templateId: t.id, name: t.name, folder: t.folder, description: t.description, updatedAt: t.updatedAt, createdAt: t.createdAt,
        updatedByName: fullName(lk.users.get(t.updatedBy ?? -1)), createdByName: fullName(lk.users.get(t.createdBy ?? -1)),
        phaseCount: ph.filter((p) => p.templateId === t.id).length, taskCount: tk.filter((x) => x.templateId === t.id).length,
      })),
    };
  });
  app.get('/app/templates/:id', async (req) => templateDetail(app, pid(req)));
  app.post('/app/templates', async (req) => {
    const b = body(req), now = Date.now(), uid = req.user!.userId, id = await nextId(db);
    await db.insert(schema.templates).values({ id, name: nonEmpty(b.name, 'name'), folder: b.folder ?? null, description: b.description ?? null, durationDays: b.durationDays ?? null, createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid });
    return templateDetail(app, id);
  });
  app.patch('/app/templates/:id', async (req) => {
    const id = pid(req), b = body(req);
    const set: any = {};
    for (const k of ['name', 'folder', 'description', 'durationDays']) if (k in b) set[k] = b[k];
    if ('name' in set) nonEmpty(set.name, 'name');
    if (Object.keys(set).length) await db.update(schema.templates).set(set).where(eq(schema.templates.id, id));
    await touch(app, id, req.user!.userId);
    return templateDetail(app, id);
  });
  app.delete('/app/templates/:id', async (req, reply) => {
    const id = pid(req);
    await db.delete(schema.templateTasks).where(eq(schema.templateTasks.templateId, id));
    await db.delete(schema.templatePhases).where(eq(schema.templatePhases.templateId, id));
    await db.delete(schema.templates).where(eq(schema.templates.id, id));
    reply.code(204).send();
  });

  // phases
  app.post('/app/templates/:id/phases', async (req) => {
    const id = pid(req), b = body(req);
    const existing = await db.select().from(schema.templatePhases).where(eq(schema.templatePhases.templateId, id));
    const last = existing.sort((a, c) => a.position - c.position).at(-1);
    const pidNew = await nextId(db);
    await db.insert(schema.templatePhases).values({
      id: pidNew, templateId: id, name: nonEmpty(b.name ?? 'New phase', 'name'), description: b.description ?? null,
      startOffsetDays: b.startOffsetDays ?? (last ? last.startOffsetDays + last.durationDays : 0), durationDays: b.durationDays ?? 1, position: (last?.position ?? 0) + 1,
    });
    await touch(app, id, req.user!.userId);
    return templateDetail(app, id);
  });
  app.patch('/app/template-phases/:id', async (req) => {
    const id = pid(req), b = body(req);
    const row = await db.query.templatePhases.findFirst({ where: eq(schema.templatePhases.id, id) });
    if (!row) throw notFound();
    const set: any = {};
    for (const k of ['name', 'description', 'startOffsetDays', 'durationDays', 'private']) if (k in b) set[k] = b[k];
    if ('name' in set) nonEmpty(set.name, 'name');
    if (Object.keys(set).length) await db.update(schema.templatePhases).set(set).where(eq(schema.templatePhases.id, id));
    await touch(app, row.templateId, req.user!.userId);
    return templateDetail(app, row.templateId);
  });
  app.delete('/app/template-phases/:id', async (req) => {
    const id = pid(req);
    const row = await db.query.templatePhases.findFirst({ where: eq(schema.templatePhases.id, id) });
    if (!row) throw notFound();
    await db.delete(schema.templateTasks).where(eq(schema.templateTasks.templatePhaseId, id));
    await db.delete(schema.templatePhases).where(eq(schema.templatePhases.id, id));
    await touch(app, row.templateId, req.user!.userId);
    return templateDetail(app, row.templateId);
  });

  // tasks
  app.post('/app/templates/:id/tasks', async (req) => {
    const id = pid(req), b = body(req);
    const phase = await db.query.templatePhases.findFirst({ where: eq(schema.templatePhases.id, b.phaseId) });
    if (!phase || phase.templateId !== id) throw badRequest('phaseId must belong to the template', 'phaseId');
    const existing = await db.select().from(schema.templateTasks).where(or(eq(schema.templateTasks.templatePhaseId, phase.id)));
    const last = existing.sort((a, c) => a.position - c.position).at(-1);
    await db.insert(schema.templateTasks).values({
      id: await nextId(db), templateId: id, templatePhaseId: phase.id, parentTemplateTaskId: b.parentId ?? null, name: nonEmpty(b.name ?? 'New task', 'name'),
      type: b.type ?? 'TASK', startOffsetDays: b.startOffsetDays ?? phase.startOffsetDays, durationDays: b.durationDays ?? 1, position: (last?.position ?? 0) + 1,
    });
    await touch(app, id, req.user!.userId);
    return templateDetail(app, id);
  });
  app.patch('/app/template-tasks/:id', async (req) => {
    const id = pid(req), b = body(req);
    const row = await db.query.templateTasks.findFirst({ where: eq(schema.templateTasks.id, id) });
    if (!row) throw notFound();
    const set: any = {};
    for (const k of ['name', 'description', 'type', 'startOffsetDays', 'durationDays', 'effortMinutes', 'private', 'placeholderIds']) if (k in b) set[k] = b[k];
    if ('name' in set) nonEmpty(set.name, 'name');
    if (Object.keys(set).length) await db.update(schema.templateTasks).set(set).where(eq(schema.templateTasks.id, id));
    await touch(app, row.templateId, req.user!.userId);
    return templateDetail(app, row.templateId);
  });
  app.delete('/app/template-tasks/:id', async (req) => {
    const id = pid(req);
    const row = await db.query.templateTasks.findFirst({ where: eq(schema.templateTasks.id, id) });
    if (!row) throw notFound();
    await db.delete(schema.templateTasks).where(eq(schema.templateTasks.parentTemplateTaskId, id));
    await db.delete(schema.templateTasks).where(eq(schema.templateTasks.id, id));
    await touch(app, row.templateId, req.user!.userId);
    return templateDetail(app, row.templateId);
  });
}
