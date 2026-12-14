import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp, auth } from './helpers.js';
import { handlers } from '../src/api/handlers.js';

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });

describe('foundation', () => {
  it('registers all 79 operations from the spec', () => {
    expect(app.spec.operations).toHaveLength(79);
  });

  it('401 NOT_AUTHORIZED without api-key, with X-Request-Id', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/1.0/tasks' });
    expect(r.statusCode).toBe(401);
    expect(r.headers['x-request-id']).toBeTruthy();
    expect(r.json()).toEqual({ errors: [{ errorCode: 'NOT_AUTHORIZED', errorMessage: 'Not Authorized: User not authorized' }] });
  });

  it('authenticated request reaches a real handler; every operation has a handler', async () => {
    const ok = await app.inject({ method: 'GET', url: '/api/1.0/tasks', headers: auth });
    expect(ok.statusCode).toBe(200);
    const inv = await app.inject({ method: 'GET', url: '/api/1.0/invoices', headers: auth });
    expect(inv.statusCode).toBe(200);
    for (const o of app.spec.operations) expect(handlers[o.operationId], o.operationId).toBeTypeOf('function');
  });

  it('ids start at 200', async () => {
    const u = await app.db.query.users.findFirst();
    expect(u!.id).toBeGreaterThanOrEqual(200);
  });
});
