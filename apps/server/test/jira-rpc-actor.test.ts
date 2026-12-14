import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { testApp } from './helpers.js';
import { connectSetup1, projectId, settle, taskByName } from './jira-sync-helpers.js';
import * as store from '../src/integrations/fake-jira/store.js';

let app: FastifyInstance;
beforeEach(async () => { app = await testApp(); });
afterEach(async () => { await app.close(); });

const rpc = async (method: string, args: unknown[], cookie?: string) => {
  const res = await app.inject({ method: 'POST', url: `/app/jira/rpc/${method}`, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, payload: JSON.stringify({ args }) });
  return { res, body: res.json() as any };
};

describe('RPC attributes manual creates to the acting user', () => {
  it('writes "Created from Rocketlane by <name>" into the work item', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    const first = await rpc('linkProject', [pid, { existingTasks: 'skip' }]);
    expect(first.res.statusCode).toBe(200);
    const cookie = String(first.res.headers['set-cookie']).split(';')[0]!;
    await settle(app);
    const epic = first.body.result.epicKey as string;
    expect((await store.getWorkItem(app.db, epic))!.description).toMatch(/^Created from Rocketlane by \w+ \w\.$/m);

    const task = await taskByName(app, pid, 'Configure SSO');
    const prefill = (await rpc('prepareCreate', ['TASK', task.id], cookie)).body.result;
    const created = await rpc('createWorkItem', ['TASK', task.id, { workType: prefill.workType, summary: 'From the dialog', description: 'Body' }], cookie);
    expect(created.res.statusCode).toBe(200);
    const key = created.body.result.link.key as string;
    expect((await store.getWorkItem(app.db, key))!.description).toMatch(/^Body\n\nCreated from Rocketlane by \w+ \w\.$/);
  });
});
