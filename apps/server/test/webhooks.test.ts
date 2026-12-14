import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { testApp, call } from './helpers.js';
import { schema } from '../src/db/client.js';
import { actorOf } from '../src/domain/context.js';
import * as tasks from '../src/domain/tasks.js';
import { deliveryOptions } from '../src/webhooks/index.js';

let app: FastifyInstance;
let server: http.Server;
let base: string;
let received: Array<{ headers: http.IncomingHttpHeaders; body: any }> = [];
let respond: (res: http.ServerResponse) => void = (res) => { res.statusCode = 200; res.end('ok'); };
const open: http.ServerResponse[] = [];
const ids: Record<string, number> = {};
const admin = { 'x-admin-token': 'dev-admin-token' };

async function adm(method: string, path: string, body?: unknown) {
  const r = await app.inject({ method: method as any, url: `/__admin${path}`, headers: { ...admin, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined });
  let b: any; try { b = JSON.parse(r.body); } catch { b = r.body; }
  return { status: r.statusCode, body: b, headers: r.headers };
}

/** Replace ids, timestamps and UUIDs so payloads are stable snapshots. */
function normalise(v: any, key = ''): any {
  if (Array.isArray(v)) return v.map((x) => normalise(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalise(x, k)]));
  if (typeof v === 'number' && (/At$/.test(key) || /Id$/.test(key))) return `<${key}>`;
  if (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v)) return '<uuid>';
  return v;
}

const uiCtx = async () => ({ db: app.db, bus: app.bus, config: app.config, actor: actorOf((await app.inject({ method: 'GET', url: '/app/me' }).then((r) => JSON.parse(r.body))), 'ui') });

async function mkHook(over: Record<string, unknown> = {}) {
  const r = await adm('POST', '/webhooks', { name: 'Receiver', url: `${base}/hook`, ...over });
  expect(r.status).toBe(201);
  return r.body.id as number;
}
async function mkAuto(webhookId: number, trigger: string, filter?: unknown) {
  const r = await adm('POST', '/automations', { name: `A ${trigger}`, trigger, webhookId, filter });
  expect(r.status).toBe(201);
  return r.body.id as number;
}
const settle = () => app.bus.drain();
const deliveries = async () => (await adm('GET', '/deliveries')).body.data as any[];

beforeAll(async () => {
  app = await testApp();
  server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => { received.push({ headers: req.headers, body: data ? JSON.parse(data) : null }); open.push(res); respond(res); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ids.acme = (await call(app, 'GET', '/projects', { query: { 'projectName.eq': 'Acme Onboarding' } })).body.data[0].projectId;
  const users = (await call(app, 'GET', '/users')).body.data;
  ids.priya = users.find((u: any) => u.firstName === 'Priya').userId;
  ids.priyaEmail = users.find((u: any) => u.firstName === 'Priya').email;
});
afterAll(async () => { for (const r of open) r.destroy(); server.closeAllConnections?.(); await new Promise((r) => server.close(r)); await app.close(); });
beforeEach(async () => {
  await settle();
  received = [];
  respond = (res) => { res.statusCode = 200; res.end('ok'); };
  deliveryOptions.timeoutMs = 10_000;
  await app.db.delete(schema.automations);
  await app.db.delete(schema.webhooks);
  await app.db.delete(schema.webhookDeliveries);
  await adm('PUT', '/faults', { latencyMs: 0, latencyJitterMs: 0, errorRate: 0, errorStatus: 500 });
  await adm('PUT', '/settings', { emitProjectPhaseEvents: false });
});

describe('payloads', () => {
  it('TASK_CREATED / UPDATED (rename) / DELETED match the Part 4 envelope', async () => {
    const hook = await mkHook();
    for (const t of ['TASK_CREATED', 'TASK_UPDATED', 'TASK_DELETED']) await mkAuto(hook, t);
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'Hook me', project: { projectId: ids.acme } } })).body;
    await settle();
    await call(app, 'PUT', `/tasks/${t.taskId}`, { body: { taskName: 'Hook me renamed' } });
    await settle();
    await call(app, 'DELETE', `/tasks/${t.taskId}`);
    await settle();
    expect(received.map((r) => r.body.eventType)).toEqual(['TASK_CREATED', 'TASK_UPDATED', 'TASK_DELETED']);
    const [c, u, d] = received.map((r) => r.body);
    expect(c.changeLog).toBeUndefined();
    expect(d.changeLog).toBeUndefined();
    expect(u.changeLog).toEqual({ changedFields: ['taskName'], from: { taskName: 'Hook me' }, to: { taskName: 'Hook me renamed' } });
    expect(c.data.task.assignees).toEqual({});
    expect(d.data.task.taskName).toBe('Hook me renamed');   // last known object
    expect(c).toMatchObject({ resourceType: 'TASK', version: '1.0' });
    expect(c.source.webhook).toMatchObject({ webhookName: 'Receiver' });
    expect(typeof c.eventOccurredAt).toBe('number');
    expect(typeof c.eventTriggeredAt).toBe('number');
    expect(normalise(c)).toMatchSnapshot('TASK_CREATED');
    expect(normalise(u)).toMatchSnapshot('TASK_UPDATED');
    expect(normalise(d)).toMatchSnapshot('TASK_DELETED');
  });

  it('assignee change gives changedFields ["assignees"]; removing the last assignee sends {}', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_UPDATED');
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'People', project: { projectId: ids.acme } } })).body;
    await call(app, 'POST', `/tasks/${t.taskId}/add-assignees`, { body: { members: [{ userId: ids.priya }] } });
    await settle();
    await call(app, 'POST', `/tasks/${t.taskId}/remove-assignees`, { body: { members: [{ userId: ids.priya }] } });
    await settle();
    expect(received).toHaveLength(2);
    const [add, rem] = received.map((r) => r.body);
    expect(add.changeLog.changedFields).toEqual(['assignees']);
    expect(add.changeLog.from).toEqual({ assignees: {} });
    expect(add.changeLog.to.assignees.members[0].userId).toBe(ids.priya);
    expect(rem.changeLog.to).toEqual({ assignees: {} });
    expect(rem.data.task.assignees).toEqual({});
  });

  it('sends standard headers and Basic auth when configured', async () => {
    const hook = await mkHook({ basicAuth: { username: 'rl', password: 's3cret' } });
    await mkAuto(hook, 'TASK_CREATED');
    await call(app, 'POST', '/tasks', { body: { taskName: 'Auth', project: { projectId: ids.acme } } });
    await settle();
    expect(received[0].headers.authorization).toBe('Basic ' + Buffer.from('rl:s3cret').toString('base64'));
    expect(received[0].headers['user-agent']).toBe('Rocketlane-Webhooks-Mock/1.0');
    expect(received[0].headers['content-type']).toBe('application/json');
    const [d] = await deliveries();
    expect(JSON.stringify(d.requestHeaders)).not.toContain('s3cret');
    // the API never returns the password
    expect(JSON.stringify((await adm('GET', '/webhooks')).body)).not.toContain('s3cret');
  });

  it('a UI-actor edit (task service) fires a webhook', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_UPDATED');
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'UI edit', project: { projectId: ids.acme } } })).body;
    await settle();
    await tasks.updateTask(await uiCtx(), t.taskId, { taskName: 'UI edited' });
    await settle();
    expect(received).toHaveLength(1);
    expect(received[0].body.changeLog.to).toEqual({ taskName: 'UI edited' });
  });
});

describe('automation filters', () => {
  it('delivers only when the filter matches', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_CREATED', { logic: 'and', items: [{ field: 'taskName', op: 'contains', value: 'urgent' }] });
    await call(app, 'POST', '/tasks', { body: { taskName: 'Routine', project: { projectId: ids.acme } } });
    await settle();
    expect(received).toHaveLength(0);
    await call(app, 'POST', '/tasks', { body: { taskName: 'Urgent fix', project: { projectId: ids.acme } } });
    await settle();
    expect(received).toHaveLength(1);
  });

  it('supports or-groups, status, assignee and priority fields', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_UPDATED', { logic: 'or', items: [
      { field: 'assignee', op: 'is', value: ids.priyaEmail },
      { logic: 'and', items: [{ field: 'status', op: 'is', value: 'Completed' }, { field: 'priority', op: 'is not', value: 'high' }] },
    ] });
    const t = (await call(app, 'POST', '/tasks', { body: { taskName: 'F', project: { projectId: ids.acme } } })).body;
    await call(app, 'PUT', `/tasks/${t.taskId}`, { body: { taskName: 'F2' } });
    await settle();
    expect(received).toHaveLength(0);
    await call(app, 'POST', `/tasks/${t.taskId}/add-assignees`, { body: { members: [{ userId: ids.priya }] } });
    await settle();
    expect(received).toHaveLength(1);
  });

  it('disabled automations and disabled webhooks do not fire; one delivery per automation', async () => {
    const hook = await mkHook();
    const a1 = await mkAuto(hook, 'TASK_CREATED');
    await mkAuto(hook, 'TASK_CREATED');
    await adm('PUT', `/automations/${a1}`, { enabled: false });
    await call(app, 'POST', '/tasks', { body: { taskName: 'One', project: { projectId: ids.acme } } });
    await settle();
    expect(received).toHaveLength(1);
    await adm('PUT', `/webhooks/${hook}`, { enabled: false });
    await call(app, 'POST', '/tasks', { body: { taskName: 'Two', project: { projectId: ids.acme } } });
    await settle();
    expect(received).toHaveLength(1);
  });
});

describe('delivery', () => {
  it('204 is success; 500 and 400 are failures; every attempt is logged', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_CREATED');
    respond = (res) => { res.statusCode = 204; res.end(); };
    await call(app, 'POST', '/tasks', { body: { taskName: 'a', project: { projectId: ids.acme } } });
    await settle();
    respond = (res) => { res.statusCode = 500; res.end('boom'); };
    await call(app, 'POST', '/tasks', { body: { taskName: 'b', project: { projectId: ids.acme } } });
    await settle();
    respond = (res) => { res.statusCode = 201; res.end(); };
    await call(app, 'POST', '/tasks', { body: { taskName: 'c', project: { projectId: ids.acme } } });
    await settle();
    const ds = (await deliveries()).reverse();
    expect(ds.map((d) => [d.responseStatus, d.ok])).toEqual([[204, true], [500, false], [201, false]]);
    expect(ds[1].responseBody).toBe('boom');
    expect(ds[1].error).toBeTruthy();
    expect(ds[0]).toMatchObject({ attempt: 1, retryOf: null, eventType: 'TASK_CREATED', webhookName: 'Receiver' });
    expect(typeof ds[0].latencyMs).toBe('number');
  });

  it('truncates response bodies to 4 KB', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_CREATED');
    respond = (res) => { res.statusCode = 200; res.end('x'.repeat(10_000)); };
    await call(app, 'POST', '/tasks', { body: { taskName: 'big', project: { projectId: ids.acme } } });
    await settle();
    expect((await deliveries())[0].responseBody).toHaveLength(4096);
  });

  it('records an error when the receiver never answers (timeout)', async () => {
    deliveryOptions.timeoutMs = 150;
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_CREATED');
    respond = () => { /* never answer */ };
    await call(app, 'POST', '/tasks', { body: { taskName: 'slow', project: { projectId: ids.acme } } });
    await settle();
    const [d] = await deliveries();
    expect(d).toMatchObject({ ok: false, responseStatus: null });
    expect(d.error).toMatch(/Timed out/);
    expect(d.latencyMs).toBeGreaterThanOrEqual(100);
  });

  it('records an error when the receiver is unreachable', async () => {
    const hook = await mkHook({ url: 'http://127.0.0.1:1/nope' });
    await mkAuto(hook, 'TASK_CREATED');
    await call(app, 'POST', '/tasks', { body: { taskName: 'down', project: { projectId: ids.acme } } });
    await settle();
    const [d] = await deliveries();
    expect(d.ok).toBe(false);
    expect(d.error).toBeTruthy();
  });

  it('manual retry re-sends the same body with a new eventTriggeredAt and a new row', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_CREATED');
    respond = (res) => { res.statusCode = 500; res.end(); };
    await call(app, 'POST', '/tasks', { body: { taskName: 'retry me', project: { projectId: ids.acme } } });
    await settle();
    const [first] = await deliveries();
    await new Promise((r) => setTimeout(r, 5));
    respond = (res) => { res.statusCode = 200; res.end(); };
    const r = await adm('POST', `/deliveries/${first.id}/retry`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, attempt: 2, retryOf: first.id });
    expect(received).toHaveLength(2);
    const [a, b] = received.map((x) => x.body);
    expect({ ...a, eventTriggeredAt: 0 }).toEqual({ ...b, eventTriggeredAt: 0 });
    expect(b.eventTriggeredAt).toBeGreaterThan(a.eventTriggeredAt);
    expect(await deliveries()).toHaveLength(2);
    expect((await adm('POST', '/deliveries/999999/retry')).status).toBe(404);
  });
});

describe('validation', () => {
  it('requires name and an https URL (http allowed for localhost, 127.0.0.1 and the allowlist)', async () => {
    let r = await adm('POST', '/webhooks', { url: 'https://example.com/h' });
    expect(r.status).toBe(400);
    expect(r.body.errors[0].field).toBe('name');
    r = await adm('POST', '/webhooks', { name: 'x', url: 'http://example.com/h' });
    expect(r.status).toBe(400);
    expect(r.body.errors[0].field).toBe('url');
    expect((await adm('POST', '/webhooks', { name: 'x', url: 'not a url' })).body.errors[0].field).toBe('url');
    expect((await adm('POST', '/webhooks', { name: 'x', url: 'https://example.com/h' })).status).toBe(201);
    expect((await adm('POST', '/webhooks', { name: 'x', url: 'http://localhost:9/h' })).status).toBe(201);
    expect((await adm('POST', '/webhooks', { name: 'x', url: 'http://127.0.0.1:9/h' })).status).toBe(201);
    await adm('PUT', '/settings', { webhookHttpAllowlist: ['hooks.internal'] });
    expect((await adm('POST', '/webhooks', { name: 'x', url: 'http://hooks.internal/h' })).status).toBe(201);
    await adm('PUT', '/settings', { webhookHttpAllowlist: [] });
    const id = (await adm('POST', '/webhooks', { name: 'y', url: 'https://example.com' })).body.id;
    expect((await adm('PUT', `/webhooks/${id}`, { url: 'http://nope.example.com' })).status).toBe(400);
  });

  it('admin endpoints require the token; UI routes work with a session', async () => {
    expect((await app.inject({ method: 'GET', url: '/__admin/webhooks' })).statusCode).toBe(401);
    const r = await app.inject({ method: 'POST', url: '/app/webhooks', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ name: 'UI', url: 'https://example.com' }) });
    expect(r.statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/app/webhooks' })).statusCode).toBe(200);
  });

  it('keys list never exposes the secret', async () => {
    const r = await adm('GET', '/api-keys');
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(Object.keys(r.body.data[0]).sort()).toEqual(['createdAt', 'id', 'name', 'prefix', 'revoked', 'user']);
  });
});

describe('project and phase events', () => {
  it('are gated by the emitProjectPhaseEvents setting', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'PHASE_CREATED');
    const mk = () => call(app, 'POST', '/phases', { body: { phaseName: 'P', project: { projectId: ids.acme }, startDate: '2027-02-01', dueDate: '2027-02-05' } });
    await mk(); await settle();
    expect(received).toHaveLength(0);
    await adm('PUT', '/settings', { emitProjectPhaseEvents: true });
    await mk(); await settle();
    expect(received).toHaveLength(1);
    expect(received[0].body).toMatchObject({ resourceType: 'PHASE', eventType: 'PHASE_CREATED' });
    expect(received[0].body.data.phase.phaseName).toBe('P');
  });

  it('fire endpoint builds an event from the current object, with changeLog for UPDATED', async () => {
    await adm('PUT', '/settings', { emitProjectPhaseEvents: true });
    const hook = await mkHook();
    await mkAuto(hook, 'PROJECT_UPDATED');
    await mkAuto(hook, 'TASK_UPDATED');
    const r = await adm('POST', '/events/fire', { eventType: 'PROJECT_UPDATED', projectId: ids.acme, changedFields: ['projectName'], from: { projectName: 'Old name' } });
    expect(r.status).toBe(201);
    await settle();
    expect(received).toHaveLength(1);
    expect(received[0].body.data.project.projectId).toBe(ids.acme);
    expect(received[0].body.changeLog).toEqual({ changedFields: ['projectName'], from: { projectName: 'Old name' }, to: { projectName: 'Acme Onboarding' } });
    const taskId = (await call(app, 'GET', '/tasks', { query: { 'projectId.eq': ids.acme } })).body.data[0].taskId;
    await adm('POST', '/events/fire', { eventType: 'TASK_UPDATED', taskId });
    await settle();
    expect(received).toHaveLength(2);
    expect((await adm('POST', '/events/fire', { eventType: 'NOPE' })).status).toBe(400);
  });

  it('events list is newest first and replay re-delivers', async () => {
    const hook = await mkHook();
    await mkAuto(hook, 'TASK_CREATED');
    await call(app, 'POST', '/tasks', { body: { taskName: 'replay', project: { projectId: ids.acme } } });
    await settle();
    const ev = (await adm('GET', '/events?limit=5')).body.data;
    expect(ev[0].eventType).toBe('TASK_CREATED');
    expect((await adm('POST', `/events/${ev[0].eventId}/replay`)).status).toBe(200);
    expect(received).toHaveLength(2);
    expect(received[1].body.eventId).toBe(received[0].body.eventId);
    expect((await deliveries()).filter((d) => d.eventId === ev[0].eventId)).toHaveLength(2);
    expect((await adm('GET', `/deliveries?eventId=${ev[0].eventId}`)).body.data).toHaveLength(2);
  });
});

describe('fault injection', () => {
  it('429 returns the TOO_MANY_REQUESTS envelope with Retry-After', async () => {
    await adm('PUT', '/faults', { errorRate: 1, errorStatus: 429 });
    const r = await call(app, 'GET', '/users');
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBe('1');
    expect(r.body).toEqual({ errors: [{ errorCode: 'TOO_MANY_REQUESTS', errorMessage: 'Too Many Requests: Rate limit exceeded' }] });
    expect(r.headers['x-request-id']).toBeTruthy();
    // admin and healthz are untouched
    expect((await adm('GET', '/faults')).status).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });

  it('500 uses the SERVER_ERROR envelope; pathPattern limits the blast radius', async () => {
    await adm('PUT', '/faults', { errorRate: 1, errorStatus: 500, pathPattern: '/tasks' });
    const r = await call(app, 'GET', '/tasks');
    expect(r.status).toBe(500);
    expect(r.body.errors[0].errorCode).toBe('SERVER_ERROR');
    expect((await call(app, 'GET', '/users')).status).toBe(200);
  });

  it('adds latency', async () => {
    await adm('PUT', '/faults', { latencyMs: 200 });
    const t = Date.now();
    expect((await call(app, 'GET', '/users')).status).toBe(200);
    expect(Date.now() - t).toBeGreaterThanOrEqual(190);
  });

  it('validates the config', async () => {
    expect((await adm('PUT', '/faults', { errorStatus: 418 })).status).toBe(400);
    expect((await adm('PUT', '/faults', { errorRate: 2 })).status).toBe(400);
    expect((await adm('GET', '/faults')).body).toMatchObject({ errorRate: 0, errorStatus: 500 });
  });
});
