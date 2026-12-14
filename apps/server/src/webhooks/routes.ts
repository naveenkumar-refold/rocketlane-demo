import { desc, eq, and, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { TASK_EVENTS, PROJECT_EVENTS, PHASE_EVENTS, isGroup, type ConditionGroup, type DomainEvent, type EventType } from '@rl/shared';
import { nextId, schema } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import { userRef } from '../lib/users.js';
import { materializePhases, materializeProjects, materializeTasks } from '../domain/serialize.js';
import { resetAndSeed } from '../db/seed/index.js';
import { dispatch, retryDelivery } from './deliver.js';
import { DEFAULT_FAULTS, getFaults, getSetting, httpAllowlist, putSetting, emitProjectPhaseEvents, type FaultConfig } from './settings.js';

const ALL_EVENTS: string[] = [...TASK_EVENTS, ...PROJECT_EVENTS, ...PHASE_EVENTS];
type WebhookRow = typeof schema.webhooks.$inferSelect;

export const webhookView = (w: WebhookRow) => ({
  id: w.id, name: w.name, url: w.url, description: w.description ?? null, enabled: w.enabled,
  basicAuth: w.basicAuthUser ? { username: w.basicAuthUser, hasPassword: !!w.basicAuthPass } : null,
  createdAt: w.createdAt, updatedAt: w.updatedAt,
});

/** https only, except localhost / 127.0.0.1 and hosts in the webhookHttpAllowlist setting. */
export async function validateUrl(app: FastifyInstance, url: unknown) {
  if (typeof url !== 'string' || !url.trim()) throw badRequest('url is required', 'url');
  let u: URL;
  try { u = new URL(url); } catch { throw badRequest('url must be a valid URL', 'url'); }
  if (u.protocol === 'https:') return;
  if (u.protocol === 'http:') {
    const host = u.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return;
    if ((await httpAllowlist(app.db)).includes(host)) return;
  }
  throw badRequest('url must start with https:// (plain http is only allowed for localhost, 127.0.0.1 and hosts in the HTTP allowlist)', 'url');
}

function checkFilter(f: unknown, path = 'filter'): ConditionGroup | null {
  if (f === undefined || f === null) return null;
  const g = f as any;
  if (!g || (g.logic !== 'and' && g.logic !== 'or') || !Array.isArray(g.items)) throw badRequest('filter must be { logic: "and"|"or", items: [...] }', path);
  for (const i of g.items) {
    if (isGroup(i)) checkFilter(i, path);
    else if (typeof i?.field !== 'string' || typeof i?.op !== 'string') throw badRequest('each filter condition needs field and op', path);
  }
  return g;
}

async function fireEvent(app: FastifyInstance, body: any, actorUserId: number | null) {
  const eventType = body?.eventType as EventType;
  if (!ALL_EVENTS.includes(eventType)) throw badRequest('eventType is not a known event type', 'eventType');
  const resourceType = eventType.split('_')[0] as 'TASK' | 'PROJECT' | 'PHASE';
  const idKey = { TASK: 'taskId', PROJECT: 'projectId', PHASE: 'phaseId' }[resourceType];
  const rid = Number(body[idKey]);
  if (!Number.isInteger(rid)) throw badRequest(`${idKey} is required`, idKey);
  const obj: any = resourceType === 'TASK' ? (await materializeTasks(app.db, [rid]))[0]
    : resourceType === 'PROJECT' ? (await materializeProjects(app.db, [rid]))[0] : (await materializePhases(app.db, [rid]))[0];
  if (!obj) throw notFound();
  const user = (actorUserId != null ? await userRef(app.db, actorUserId) : null)
    ?? (await app.db.query.users.findFirst({ where: eq(schema.users.type, 'TEAM_MEMBER') })
      .then((u) => (u ? { emailId: u.email, userId: u.id, firstName: u.firstName, lastName: u.lastName } : null)));
  if (!user) throw notFound();
  const updated = eventType.endsWith('_UPDATED');
  const changed: string[] = updated ? (Array.isArray(body.changedFields) ? body.changedFields : Object.keys(body.from ?? {})) : [];
  const before = eventType.endsWith('_CREATED') ? null : updated ? { ...obj, ...(body.from ?? {}) } : obj;
  const after = eventType.endsWith('_DELETED') ? null : obj;
  return app.bus.emit({
    eventType, resourceType, resourceId: rid, projectId: resourceType === 'PROJECT' ? rid : (obj.project?.projectId ?? null),
    before, after, changedFields: changed, actor: { user, source: 'admin' },
  });
}

export interface PathMap { webhooks: string; automations: string; deliveries: string; events: string; settings: string; faults: string; apiKeys: string }

/** The same handlers are mounted under /__admin (token) and /app (session). */
export function mountRoutes(r: FastifyInstance, app: FastifyInstance, p: PathMap) {
  const actorId = (req: any): number | null => req.user?.userId ?? null;

  // ---- webhooks
  r.get(p.webhooks, async () => ({ data: (await app.db.select().from(schema.webhooks).orderBy(schema.webhooks.id)).map(webhookView) }));
  r.get(`${p.webhooks}/:id`, async (req) => {
    const w = await app.db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, Number((req.params as any).id)) });
    if (!w) throw notFound();
    return webhookView(w);
  });
  r.post(p.webhooks, async (req, reply) => {
    const b: any = req.body ?? {};
    if (typeof b.name !== 'string' || !b.name.trim()) throw badRequest('name is required', 'name');
    await validateUrl(app, b.url);
    const now = Date.now(), id = await nextId(app.db);
    const row = {
      id, name: b.name.trim(), url: b.url.trim(), description: b.description ?? null, enabled: b.enabled ?? true,
      basicAuthUser: b.basicAuth?.username || null, basicAuthPass: b.basicAuth?.username ? (b.basicAuth.password ?? '') : null,
      createdAt: now, updatedAt: now, createdBy: actorId(req), updatedBy: actorId(req),
    };
    await app.db.insert(schema.webhooks).values(row);
    reply.code(201);
    return webhookView(row);
  });
  r.put(`${p.webhooks}/:id`, async (req) => {
    const id = Number((req.params as any).id), b: any = req.body ?? {};
    const w = await app.db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, id) });
    if (!w) throw notFound();
    const set: Partial<WebhookRow> = { updatedAt: Date.now(), updatedBy: actorId(req) };
    if (b.name !== undefined) { if (typeof b.name !== 'string' || !b.name.trim()) throw badRequest('name is required', 'name'); set.name = b.name.trim(); }
    if (b.url !== undefined) { await validateUrl(app, b.url); set.url = b.url.trim(); }
    if (b.description !== undefined) set.description = b.description;
    if (b.enabled !== undefined) set.enabled = !!b.enabled;
    if (b.basicAuth === null) { set.basicAuthUser = null; set.basicAuthPass = null; }
    else if (b.basicAuth) {
      set.basicAuthUser = b.basicAuth.username || null;
      if (b.basicAuth.password !== undefined && b.basicAuth.password !== '') set.basicAuthPass = b.basicAuth.password;
      else if (!set.basicAuthUser) set.basicAuthPass = null;
    }
    await app.db.update(schema.webhooks).set(set).where(eq(schema.webhooks.id, id));
    return webhookView((await app.db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, id) }))!);
  });
  r.delete(`${p.webhooks}/:id`, async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!(await app.db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, id) }))) throw notFound();
    await app.db.delete(schema.automations).where(eq(schema.automations.webhookId, id));
    await app.db.delete(schema.webhooks).where(eq(schema.webhooks.id, id));
    reply.code(204);
  });

  // ---- automations
  const autoView = (a: typeof schema.automations.$inferSelect) => ({ id: a.id, name: a.name, trigger: a.trigger, filter: a.filter ?? null, webhookId: a.webhookId, enabled: a.enabled, createdAt: a.createdAt, updatedAt: a.updatedAt });
  const checkAuto = async (b: any, partial: boolean) => {
    if (!partial || b.name !== undefined) if (typeof b.name !== 'string' || !b.name.trim()) throw badRequest('name is required', 'name');
    if (!partial || b.trigger !== undefined) if (!ALL_EVENTS.includes(b.trigger)) throw badRequest('trigger must be a known event type', 'trigger');
    if (!partial || b.webhookId !== undefined) if (!(await app.db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, Number(b.webhookId)) }))) throw badRequest('webhookId does not match a webhook', 'webhookId');
    if (b.filter !== undefined) checkFilter(b.filter);
  };
  r.get(p.automations, async () => ({ data: (await app.db.select().from(schema.automations).orderBy(schema.automations.id)).map(autoView) }));
  r.get(`${p.automations}/:id`, async (req) => {
    const a = await app.db.query.automations.findFirst({ where: eq(schema.automations.id, Number((req.params as any).id)) });
    if (!a) throw notFound();
    return autoView(a);
  });
  r.post(p.automations, async (req, reply) => {
    const b: any = req.body ?? {};
    await checkAuto(b, false);
    const now = Date.now(), id = await nextId(app.db);
    const row = { id, name: b.name.trim(), trigger: b.trigger, filter: b.filter ?? null, webhookId: Number(b.webhookId), enabled: b.enabled ?? true, createdAt: now, updatedAt: now, createdBy: actorId(req), updatedBy: actorId(req) };
    await app.db.insert(schema.automations).values(row);
    reply.code(201);
    return autoView(row);
  });
  r.put(`${p.automations}/:id`, async (req) => {
    const id = Number((req.params as any).id), b: any = req.body ?? {};
    if (!(await app.db.query.automations.findFirst({ where: eq(schema.automations.id, id) }))) throw notFound();
    await checkAuto(b, true);
    const set: any = { updatedAt: Date.now(), updatedBy: actorId(req) };
    if (b.name !== undefined) set.name = b.name.trim();
    if (b.trigger !== undefined) set.trigger = b.trigger;
    if (b.filter !== undefined) set.filter = b.filter;
    if (b.webhookId !== undefined) set.webhookId = Number(b.webhookId);
    if (b.enabled !== undefined) set.enabled = !!b.enabled;
    await app.db.update(schema.automations).set(set).where(eq(schema.automations.id, id));
    return autoView((await app.db.query.automations.findFirst({ where: eq(schema.automations.id, id) }))!);
  });
  r.delete(`${p.automations}/:id`, async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!(await app.db.query.automations.findFirst({ where: eq(schema.automations.id, id) }))) throw notFound();
    await app.db.delete(schema.automations).where(eq(schema.automations.id, id));
    reply.code(204);
  });

  // ---- deliveries
  r.get(p.deliveries, async (req) => {
    const q = req.query as any;
    const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
    const conds = [];
    if (q.webhookId) conds.push(eq(schema.webhookDeliveries.webhookId, Number(q.webhookId)));
    if (q.eventId) conds.push(eq(schema.webhookDeliveries.eventId, String(q.eventId)));
    const rows = await app.db.select().from(schema.webhookDeliveries).where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(schema.webhookDeliveries.sentAt), desc(schema.webhookDeliveries.id)).limit(limit);
    const names = new Map((await app.db.select({ id: schema.webhooks.id, name: schema.webhooks.name }).from(schema.webhooks)).map((w) => [w.id, w.name]));
    return {
      data: rows.map((d) => ({
        ...d, webhookName: names.get(d.webhookId) ?? null,
        eventType: (d.requestBody as any)?.eventType ?? null, resourceType: (d.requestBody as any)?.resourceType ?? null,
      })),
    };
  });
  r.post(`${p.deliveries}/:id/retry`, async (req) => {
    const res = await retryDelivery(app, Number((req.params as any).id));
    if (!res) throw notFound();
    if ('error' in res && typeof res.error === 'string' && !('id' in res)) throw badRequest(res.error);
    return res;
  });

  // ---- events
  r.get(p.events, async (req) => {
    const limit = Math.min(Math.max(Number((req.query as any).limit) || 50, 1), 500);
    const rows = await app.db.select().from(schema.domainEvents).orderBy(desc(schema.domainEvents.occurredAt), sql`rowid DESC`).limit(limit);
    return { data: rows };
  });
  r.post(`${p.events}/fire`, async (req, reply) => {
    const evt = await fireEvent(app, req.body, actorId(req));
    await app.bus.drain();
    reply.code(201);
    return evt;
  });
  r.post(`${p.events}/:eventId/replay`, async (req) => {
    const row = await app.db.query.domainEvents.findFirst({ where: eq(schema.domainEvents.eventId, (req.params as any).eventId) });
    if (!row) throw notFound();
    const evt: DomainEvent = { ...row, changedFields: (row.changedFields as string[]) ?? [], before: row.before as any, after: row.after as any, actor: row.actor as any, occurredAt: row.occurredAt ?? Date.now() } as DomainEvent;
    await dispatch(app, evt);
    return { ok: true, eventId: evt.eventId };
  });

  // ---- settings, faults, api keys
  r.get(p.settings, async () => ({ emitProjectPhaseEvents: await emitProjectPhaseEvents(app.db), webhookHttpAllowlist: await httpAllowlist(app.db) }));
  r.put(p.settings, async (req) => {
    const b: any = req.body ?? {};
    if (b.emitProjectPhaseEvents !== undefined) {
      if (typeof b.emitProjectPhaseEvents !== 'boolean') throw badRequest('emitProjectPhaseEvents must be a boolean', 'emitProjectPhaseEvents');
      await putSetting(app.db, 'emitProjectPhaseEvents', b.emitProjectPhaseEvents);
    }
    if (b.webhookHttpAllowlist !== undefined) {
      if (!Array.isArray(b.webhookHttpAllowlist) || b.webhookHttpAllowlist.some((h: unknown) => typeof h !== 'string')) throw badRequest('webhookHttpAllowlist must be an array of hostnames', 'webhookHttpAllowlist');
      await putSetting(app.db, 'webhookHttpAllowlist', b.webhookHttpAllowlist.map((h: string) => h.trim()).filter(Boolean));
    }
    return { emitProjectPhaseEvents: await emitProjectPhaseEvents(app.db), webhookHttpAllowlist: await httpAllowlist(app.db) };
  });
  r.get(p.faults, async () => getFaults(app.db));
  r.put(p.faults, async (req) => {
    const b: any = { ...DEFAULT_FAULTS, ...((req.body as any) ?? {}) };   // PUT replaces the whole config
    const num = (v: unknown, f: string, min: number, max: number) => {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw badRequest(`${f} must be a number between ${min} and ${max}`, f);
      return v;
    };
    if (![429, 500, 503].includes(b.errorStatus)) throw badRequest('errorStatus must be 429, 500 or 503', 'errorStatus');
    if (b.pathPattern) { try { new RegExp(b.pathPattern); } catch { throw badRequest('pathPattern must be a valid regular expression', 'pathPattern'); } }
    const cfg: FaultConfig = {
      latencyMs: num(b.latencyMs, 'latencyMs', 0, 60000), latencyJitterMs: num(b.latencyJitterMs, 'latencyJitterMs', 0, 60000),
      errorRate: num(b.errorRate, 'errorRate', 0, 1), errorStatus: b.errorStatus, ...(b.pathPattern ? { pathPattern: String(b.pathPattern) } : {}),
    };
    await putSetting(app.db, 'faults', cfg);
    return cfg;
  });
  r.get(p.apiKeys, async () => {
    const rows = await app.db.select().from(schema.apiKeys).orderBy(schema.apiKeys.id);
    const data = [];
    for (const k of rows) data.push({ id: k.id, name: k.name, prefix: k.keyPrefix, user: await userRef(app.db, k.userId), createdAt: k.createdAt, revoked: k.revokedAt != null });
    return { data };
  });
}

export function mountDevRoutes(r: FastifyInstance, app: FastifyInstance) {
  r.post('/app/dev/reset', async () => { await resetAndSeed(app.db); return { ok: true }; });
  /** Simple pickers for the Fire event form. */
  r.get('/app/dev/objects', async () => ({
    tasks: await app.db.select({ id: schema.tasks.id, name: schema.tasks.name }).from(schema.tasks).orderBy(schema.tasks.id),
    projects: await app.db.select({ id: schema.projects.id, name: schema.projects.name }).from(schema.projects).orderBy(schema.projects.id),
    phases: await app.db.select({ id: schema.phases.id, name: schema.phases.name }).from(schema.phases).orderBy(schema.phases.id),
  }));
}

export { DEFAULT_FAULTS, getSetting };
