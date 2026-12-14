import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '../db/client.js';
import { loadLookups } from '../domain/lookups.js';
import { materializePhases } from '../domain/serialize.js';
import { createPhase, deletePhase, getPhase, reorderPhases, updatePhase } from '../domain/phases.js';
import { mustPhase, mustProject } from '../domain/refs.js';
import { uiContext } from './session.js';
import { body, pid, statusInfo } from './util.js';
import { taskRows } from './tasks.js';

async function phaseDetail(app: FastifyInstance, id: number) {
  const lk = await loadLookups(app.db);
  const row = await mustPhase(app.db, id);
  const api = (await materializePhases(app.db, [id], lk))[0];
  const project = await mustProject(app.db, row.projectId);
  const siblings = (await app.db.select().from(schema.phases).where(eq(schema.phases.projectId, row.projectId))).sort((a, b) => a.position - b.position || a.id - b.id);
  const tasks = await taskRows(app.db, lk, { phaseId: id, includeSubtasks: false });
  return {
    ...api, name: row.name, description: row.description ?? '', projectId: row.projectId, projectName: project.name,
    statusInfo: statusInfo(lk, 'PHASE', row.statusValue), taskCount: tasks.length, tasks,
    siblings: siblings.map((s) => ({ phaseId: s.id, name: s.name })),
  };
}

export async function phaseRoutes(app: FastifyInstance) {
  app.get('/app/projects/:id/phases', async (req) => {
    const id = pid(req);
    const lk = await loadLookups(app.db);
    const rows = (await app.db.select().from(schema.phases).where(eq(schema.phases.projectId, id))).sort((a, b) => a.position - b.position || a.id - b.id);
    return { data: rows.map((p) => ({ phaseId: p.id, name: p.name, startDate: p.startDate, dueDate: p.dueDate, private: p.private, status: statusInfo(lk, 'PHASE', p.statusValue) })) };
  });
  app.post('/app/projects/:id/phases/reorder', async (req) => { await reorderPhases(uiContext(app, req), pid(req), body(req).ids ?? []); return { ok: true }; });

  app.get('/app/phases/:id', async (req) => phaseDetail(app, pid(req)));
  app.post('/app/phases', async (req) => {
    const b = body(req);
    const ph = await createPhase(uiContext(app, req), {
      phaseName: b.name, startDate: b.startDate, dueDate: b.dueDate, phaseDescription: b.description ?? null, project: { projectId: b.projectId },
      status: b.statusValue != null ? { value: b.statusValue } : undefined, private: b.private,
    });
    return phaseDetail(app, ph.phaseId);
  });
  app.patch('/app/phases/:id', async (req) => {
    const id = pid(req), b = body(req);
    const patch: any = {};
    if ('name' in b) patch.phaseName = b.name;
    if ('description' in b) patch.phaseDescription = b.description;
    for (const k of ['startDate', 'dueDate', 'private']) if (k in b) patch[k] = b[k];
    if (b.statusValue != null) patch.status = { value: b.statusValue };
    await updatePhase(uiContext(app, req), id, patch);
    return phaseDetail(app, id);
  });
  app.delete('/app/phases/:id', async (req, reply) => { await deletePhase(uiContext(app, req), pid(req)); reply.code(204).send(); });
  void getPhase;
}
