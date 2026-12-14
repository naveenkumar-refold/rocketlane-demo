import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { prov } from './jira-sync-helpers.js';

let app: FastifyInstance;
beforeEach(async () => { app = await testApp(); });
afterEach(async () => { await app.close(); });
const preset = (name: string) => app.inject({ method: 'POST', url: `/__admin/jira/preset/${name}`, headers: { 'x-admin-token': app.config.adminToken } });

describe('Fake Jira presets', () => {
  it('setup1-mapped connects, picks setup 1 and saves the default mapping', async () => {
    expect((await preset('setup1-mapped')).statusCode).toBe(200);
    expect(await prov(app).getConnection()).toMatchObject({ status: 'connected', setup: 'single' });
    expect((await prov(app).getWorkspaceMapping())?.spaceKey).toBe('SCRUM');
    // Idempotent: applying it again resets first.
    expect((await preset('setup1-mapped')).statusCode).toBe(200);
  });
  it('setup2 connects with the per-project setup and no mapping', async () => {
    expect((await preset('setup2')).statusCode).toBe(200);
    expect(await prov(app).getConnection()).toMatchObject({ status: 'connected', setup: 'per_project' });
    expect(await prov(app).getWorkspaceMapping()).toBeNull();
  });
  it('rejects unknown presets', async () => { expect((await preset('nope')).statusCode).toBe(404); });
});
