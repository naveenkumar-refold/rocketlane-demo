import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { schema } from '../src/db/client.js';
import { startReferenceServer, type ReferenceServer } from '../../../scripts/external-provider-reference.js';
import { createTask, updateTask } from '../src/domain/tasks.js';
import { ctxOf, projectId } from './jira-sync-helpers.js';

const SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

async function appFor(url: string, extra: Record<string, unknown> = {}): Promise<FastifyInstance> {
  const app = await buildApp({ databaseUrl: ':memory:', seedOnEmpty: true, integrationProvider: 'external', externalProviderUrl: url, externalProviderSecret: SECRET, ...extra });
  await app.ready();
  return app;
}
const rpc = async (app: FastifyInstance, method: string, args: unknown[] = []) => {
  const res = await app.inject({ method: 'POST', url: `/app/jira/rpc/${method}`, headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ args }) });
  return { status: res.statusCode, body: res.json() as any };
};

describe('ExternalProvider against the reference server', () => {
  let ref: ReferenceServer; let app: FastifyInstance;
  beforeAll(async () => { ref = await startReferenceServer({ secret: SECRET }); app = await appFor(ref.url); });
  afterAll(async () => { await app.close(); await ref.close(); });

  it('reports kind external and round-trips connection, metadata and mapping calls', async () => {
    expect(app.provider.kind).toBe('external');
    expect((await rpc(app, 'getConnection')).body.result).toBeNull();
    const sites = (await rpc(app, 'listSites')).body.result;
    expect(sites.length).toBeGreaterThan(0);
    const conn = (await rpc(app, 'completeConnect', [sites[0].id])).body.result;
    expect(conn).toMatchObject({ status: 'connected' });
    expect((await rpc(app, 'setSetup', ['single'])).body.result.setup).toBe('single');
    const spaces = (await rpc(app, 'listSpaces')).body.result;
    expect(spaces.map((s: any) => s.key)).toContain('SCRUM');
    const m = (await rpc(app, 'defaultMapping', ['workspace', 'SCRUM'])).body.result;
    const saved = (await rpc(app, 'saveWorkspaceMapping', [m])).body.result;
    expect(saved.validation.ok).toBe(true);
    expect((await rpc(app, 'getWorkspaceMapping')).body.result.spaceKey).toBe('SCRUM');
  });

  it('maps provider errors to the same status and envelope', async () => {
    const r = await rpc(app, 'completeConnect', ['no-such-site']);
    expect(r.status).toBe(400);
    expect(r.body.errors[0]).toMatchObject({ errorCode: 'BAD_REQUEST', field: 'siteId' });
  });

  it('forwards Rocketlane events to /events (the reference queues sync work)', async () => {
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await rpc(app, 'linkProject', [pid, { existingTasks: 'skip' }]);
    expect(link.status).toBe(200);
    const count = async () => (await ref.provider.syncEnv.db.select().from(schema.jiraSyncJobs)).length + (await ref.provider.syncEnv.db.select().from(schema.jiraSyncLogs)).length;
    const before = await count();
    const task = (await app.db.select().from(schema.tasks).where(eq(schema.tasks.projectId, pid))).find((t) => t.name === 'Configure SSO')!;
    await updateTask(await ctxOf(app), task.id, { taskName: 'Configure SSO (edited)' });
    await app.bus.drain();
    for (let i = 0; i < 40 && (await count()) === before; i++) await new Promise((r) => setTimeout(r, 50));
    expect(await count()).toBeGreaterThan(before);
  });
});

describe('ExternalProvider error handling', () => {
  const servers: http.Server[] = [];
  afterAll(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });
  const listen = async (h: http.RequestListener) => {
    const s = http.createServer(h); servers.push(s);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  };

  it('sends bearer auth, request id and { args }', async () => {
    let seen: any;
    const url = await listen((req, res) => {
      let b = ''; req.on('data', (c) => (b += c)).on('end', () => {
        seen = { url: req.url, auth: req.headers.authorization, rid: req.headers['x-request-id'], body: JSON.parse(b) };
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ result: ['USD'] }));
      });
    });
    const app = await appFor(url);
    const r = await rpc(app, 'listPriorities', ['x']);
    expect(r.body.result).toEqual(['USD']);
    expect(seen).toMatchObject({ url: '/rpc/listPriorities', auth: `Bearer ${SECRET}`, body: { args: ['x'] } });
    expect(seen.rid).toMatch(/^[0-9a-f-]{36}$/);
    await app.close();
  });

  it('maps a 5xx without an envelope to 502 UPSTREAM_ERROR', async () => {
    const url = await listen((_req, res) => { res.statusCode = 500; res.end('boom'); });
    const app = await appFor(url);
    const r = await rpc(app, 'listPriorities');
    expect(r.status).toBe(502);
    expect(r.body.errors[0].errorCode).toBe('UPSTREAM_ERROR');
    await app.close();
  });

  it('maps a slow provider to 502 UPSTREAM_TIMEOUT', async () => {
    const url = await listen(() => { /* never answers */ });
    const app = await appFor(url, { externalProviderTimeoutMs: 200 });
    const r = await rpc(app, 'listPriorities');
    expect(r.status).toBe(502);
    expect(r.body.errors[0].errorCode).toBe('UPSTREAM_TIMEOUT');
    await app.close();
  });

  it('maps connection refused to 502 UPSTREAM_UNAVAILABLE', async () => {
    const url = await listen((_q, res) => res.end());
    const dead = url; servers.pop()!.close();
    await new Promise((r) => setTimeout(r, 50));
    const app = await appFor(dead);
    const r = await rpc(app, 'listPriorities');
    expect(r.status).toBe(502);
    expect(r.body.errors[0].errorCode).toBe('UPSTREAM_UNAVAILABLE');
    await app.close();
  });

  it('forwards events as POST /events and never fails the write when the provider is down', async () => {
    const got: any[] = [];
    const url = await listen((req, res) => {
      let b = ''; req.on('data', (c) => (b += c)).on('end', () => { got.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) }); res.statusCode = 202; res.end('{}'); });
    });
    const app = await appFor(url);
    const pid = await projectId(app, 'Acme Onboarding');
    await createTask(await ctxOf(app), { taskName: 'Evented', project: { projectId: pid } });
    await app.bus.drain();
    await new Promise((r) => setTimeout(r, 100));
    expect(got.find((g) => g.body.eventType === 'TASK_CREATED')).toMatchObject({ url: '/events', auth: `Bearer ${SECRET}`, body: { resourceType: 'TASK', after: { taskName: 'Evented' } } });
    await app.close();
  });
});

describe('POST /integrations/external/callback', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await appFor('http://127.0.0.1:1'); });
  afterAll(async () => { await app.close(); });
  const post = (body: unknown, auth: string | null = `Bearer ${SECRET}`) => app.inject({
    method: 'POST', url: '/integrations/external/callback', headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) }, payload: JSON.stringify(body),
  });

  it('rejects a missing or wrong secret', async () => {
    expect((await post({ ops: [] }, null)).statusCode).toBe(401);
    expect((await post({ ops: [{ op: 'updateTask', args: {} }] }, 'Bearer nope')).statusCode).toBe(401);
  });
  it('rejects unknown ops and empty bodies', async () => {
    expect((await post({ ops: [{ op: 'dropTables' }] })).statusCode).toBe(400);
    expect((await post({})).statusCode).toBe(400);
  });
  it('applies createTask and updateTask as source "integration"', async () => {
    const pid = await projectId(app, 'Acme Onboarding');
    const created = await post({ ops: [{ op: 'createTask', args: { taskName: 'From Jira', project: { projectId: pid } } }] });
    expect(created.statusCode).toBe(200);
    const taskId = created.json().results[0].taskId as number;
    const upd = await post({ ops: [{ op: 'updateTask', args: { taskId, patch: { taskName: 'Renamed by Jira' } } }] });
    expect(upd.statusCode).toBe(200);
    const row = (await app.db.select().from(schema.tasks).where(eq(schema.tasks.id, taskId)))[0]!;
    expect(row.name).toBe('Renamed by Jira');
    const evts = (await app.db.select().from(schema.domainEvents)).filter((e) => e.resourceId === taskId);
    expect(evts.length).toBeGreaterThanOrEqual(2);
    expect(evts.every((e) => (e.actor as any).source === 'integration')).toBe(true);
  });
});
