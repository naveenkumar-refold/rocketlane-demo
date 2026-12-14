import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Actor } from '@rl/shared';
import { schema } from '../../db/client.js';
import { badRequest, notAuthorized } from '../../lib/errors.js';
import type { ServiceContext } from '../../domain/context.js';
import { createTask, updateTask, addTaskAssignees, removeTaskAssignees, addTaskFollowers, removeTaskFollowers, moveTaskToPhase, deleteTaskCascade } from '../../domain/tasks.js';
import { updatePhase, createPhase } from '../../domain/phases.js';

type Op = (ctx: ServiceContext, a: any) => Promise<unknown>;
const need = (a: any, k: string) => { if (a?.[k] === undefined || a[k] === null) throw badRequest(`${k} is required`, k); return a[k]; };

/** Inbound ops the external service may apply to Rocketlane. Each takes `args` as the public-API body plus an id. */
export const CALLBACK_OPS: Record<string, Op> = {
  createTask: (ctx, a) => createTask(ctx, a),
  updateTask: (ctx, a) => updateTask(ctx, Number(need(a, 'taskId')), a.patch ?? {}),
  deleteTask: (ctx, a) => deleteTaskCascade(ctx, Number(need(a, 'taskId'))),
  moveTaskToPhase: (ctx, a) => moveTaskToPhase(ctx, Number(need(a, 'taskId')), { phase: { phaseId: Number(need(a, 'phaseId')) } }),
  addTaskAssignees: (ctx, a) => addTaskAssignees(ctx, Number(need(a, 'taskId')), a.assignees ?? {}),
  removeTaskAssignees: (ctx, a) => removeTaskAssignees(ctx, Number(need(a, 'taskId')), a.assignees ?? {}),
  addTaskFollowers: (ctx, a) => addTaskFollowers(ctx, Number(need(a, 'taskId')), a.followers ?? {}),
  removeTaskFollowers: (ctx, a) => removeTaskFollowers(ctx, Number(need(a, 'taskId')), a.followers ?? {}),
  createPhase: (ctx, a) => createPhase(ctx, a),
  updatePhase: (ctx, a) => updatePhase(ctx, Number(need(a, 'phaseId')), a.patch ?? {}),
};

function bearerOk(header: string | undefined, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7)), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** POST /integrations/external/callback: { ops: [{ op, args }] } applied in order as the integration user (source 'integration'). */
export async function registerExternalCallback(app: FastifyInstance) {
  app.post<{ Body: { ops?: Array<{ op: string; args?: any }> } | null }>('/integrations/external/callback', async (req) => {
    if (!bearerOk(req.headers.authorization, app.config.externalProviderSecret)) throw notAuthorized();
    const ops = req.body?.ops;
    if (!Array.isArray(ops) || !ops.length) throw badRequest('ops must be a non-empty array', 'ops');
    for (const o of ops) if (!o || !CALLBACK_OPS[o.op]) throw badRequest(`Unknown op ${JSON.stringify(o?.op)}`, 'ops');
    const users = await app.db.select().from(schema.users).orderBy(schema.users.id);
    const u = users.find((x) => x.email.toLowerCase() === (req.headers['x-actor-email'] as string | undefined)?.toLowerCase()) ?? users[0];
    if (!u) throw badRequest('No users to act as');
    const actor: Actor = { user: { emailId: u.email, userId: u.id, firstName: u.firstName, lastName: u.lastName }, source: 'integration' };
    const ctx: ServiceContext = { db: app.db, bus: app.bus, config: app.config, actor };
    const results: unknown[] = [];
    for (const o of ops) results.push(await CALLBACK_OPS[o.op]!(ctx, o.args ?? {}));
    await app.bus.drain();
    return { results };
  });
}
