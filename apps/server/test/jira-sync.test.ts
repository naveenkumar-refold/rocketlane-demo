import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '../src/db/client.js';
import { testApp } from './helpers.js';
import { updateTask, createTask } from '../src/domain/tasks.js';
import { updateProject } from '../src/domain/projects.js';
import { getTask } from '../src/domain/tasks.js';
import { connectSetup1, ctxOf, itemsIn, logs, projectId, prov, settle, statusValue, taskByName, store } from './jira-sync-helpers.js';

let app: FastifyInstance;
beforeEach(async () => { app = await testApp(); });
afterEach(async () => { await app.close(); });

describe('UC2: shared space, Epic per project', () => {
  it('previews the summary line from the doc', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    const pre = await prov(app).previewProjectLink(pid);
    expect(pre.canLink).toBe(true);
    expect(pre.summaryLine).toBe("Links to SCRUM, creates the Epic 'Acme Onboarding'. Its 24 existing tasks will be created as work items if they meet sync rules.");
    expect(pre.epicChoice).toEqual({ allowed: ['create'], default: 'create' });
  });

  it('links, creates the Epic and the matching tasks as Stories under it, with a batch log row', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    expect(link.epicKey).toMatch(/^SCRUM-/);
    const epic = (await store.getWorkItem(app.db, link.epicKey!))!;
    expect(epic).toMatchObject({ type: 'Epic', summary: 'Acme Onboarding' });
    const stories = (await itemsIn(app, 'SCRUM', 'Story')).filter((s) => s.parentKey === epic.key);
    // Engineering setup (7 tasks) + "Ready for engineering" are all in that phase.
    expect(stories.map((s) => s.summary).sort()).toEqual([
      'Build webhook receiver', 'Configure SSO', 'Configure data pipeline', 'Environment sign-off', 'Provision sandbox environment', 'Security review', 'Set up API access and keys',
    ]);
    const subs = (await itemsIn(app, 'SCRUM', 'Sub-task')).filter((s) => s.summary === 'Collect IdP metadata');
    expect(subs).toHaveLength(1);
    expect(subs[0]!.parentKey).toBe(stories.find((s) => s.summary === 'Configure SSO')!.key);
    const l = await logs(app);
    expect(l.some((x) => x.event === 'Created 8 of 24 work items for Acme Onboarding' && x.result === 'ok')).toBe(true);
    const got = await prov(app).getProjectLink(pid);
    expect(got).toMatchObject({ spaceKey: 'SCRUM', epicKey: epic.key, epicSummary: 'Acme Onboarding', status: 'linked' });
    expect(got!.lastSyncedAt).not.toBeNull();
    expect((await prov(app).getConnection())!.lastSuccessAt).not.toBeNull();
    const map = await prov(app).listProjectObjectLinks(pid);
    const sso = await taskByName(app, pid, 'Configure SSO');
    expect(map[`TASK:${sso.id}`]).toBe(stories.find((s) => s.summary === 'Configure SSO')!.key);
    expect(map[`PROJECT:${pid}`]).toBe(epic.key);
  });

  it('batches existing tasks (batch size) with a log row per batch', async () => {
    const { syncSettings } = await import('../src/integrations/fake-jira/constants.js');
    syncSettings.batchSize = 2;
    try {
      await connectSetup1(app);
      const pid = await projectId(app, 'Acme Onboarding');
      await prov(app).linkProject(pid, { existingTasks: 'create' });
      await settle(app);
      const batchRows = (await logs(app)).filter((x) => /^Created \d+ of 24 work items/.test(x.event));
      expect(batchRows.length).toBe(Math.ceil(23 / 2));   // 23 top-level tasks
      expect(batchRows.map((x) => x.event)).toContain('Created 8 of 24 work items for Acme Onboarding');
    } finally { syncSettings.batchSize = 50; }
  });

  it('creates a Story for a new task that meets the rules, and keeps fields in sync', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await prov(app).linkProject(pid, { existingTasks: 'skip' });
    await settle(app);
    expect(await itemsIn(app, 'SCRUM', 'Story').then((r) => r.filter((x) => x.parentKey === link.epicKey))).toHaveLength(0);
    const ctx = await ctxOf(app);
    const t = await taskByName(app, pid, 'Security review');
    await updateTask(ctx, t.id, { status: { value: await statusValue(app, 'Ready for engineering') } });
    await settle(app);
    const story = (await itemsIn(app, 'SCRUM', 'Story')).find((s) => s.summary === 'Security review')!;
    expect(story.parentKey).toBe(link.epicKey);
    expect(story.status).toBe('In Progress');               // mapped via the value map
    expect(story.description).toMatch(/Created from Rocketlane by Shrey J\./);
    // due date RL -> Jira
    await updateTask(ctx, t.id, { dueDate: '2026-12-30' });
    await settle(app);
    expect((await store.getWorkItem(app.db, story.key))!.dueDate).toBe('2026-12-30');
    // brand new task in the phase
    const phase = (await app.db.select().from(schema.phases)).find((p) => p.projectId === pid && p.name === 'Engineering setup')!;
    const nt = await createTask(ctx, { taskName: 'Brand new thing', project: { projectId: pid }, phase: { phaseId: phase.id } });
    await settle(app);
    expect((await itemsIn(app, 'SCRUM', 'Story')).find((s) => s.summary === 'Brand new thing')?.parentKey).toBe(link.epicKey);
    expect(nt.taskId).toBeGreaterThan(0);
  });

  it('Jira Done moves the Rocketlane task to Completed, without echoing back', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    await prov(app).linkProject(pid, { existingTasks: 'create' });
    await settle(app);
    const t = await taskByName(app, pid, 'Provision sandbox environment');
    const key = (await prov(app).getObjectLink('TASK', t.id)).link!.key;
    const before = (await app.db.select().from(schema.fjChangelog)).length;
    const events0 = (await app.db.select().from(schema.domainEvents)).length;
    const r = await app.inject({ method: 'POST', url: `/__admin/jira/items/${key}`, headers: { 'x-admin-token': app.config.adminToken, 'content-type': 'application/json' }, payload: { status: 'Done' } });
    expect(r.statusCode).toBe(200);
    await settle(app);
    expect((await getTask(app.db, t.id)).status.label).toBe('Completed');
    // the inbound write produced an integration-sourced RL event, which did not go back out: no new Jira changelog rows except the admin's own
    const cl = (await app.db.select().from(schema.fjChangelog)).slice(before);
    expect(cl.map((c) => c.source)).toEqual(['jira']);
    expect((await store.getWorkItem(app.db, key))!.status).toBe('Done');
    const evs = (await app.db.select().from(schema.domainEvents)).slice(events0);
    expect(evs.every((e) => (e.actor as any).source === 'integration')).toBe(true);
    expect(evs.length).toBeGreaterThan(0);
    expect((await logs(app)).some((x) => x.event.startsWith('Updated task “Provision sandbox environment” from'))).toBe(true);
  });

  it('renaming the project renames the Epic', async () => {
    await connectSetup1(app);
    const pid = await projectId(app, 'Acme Onboarding');
    const link = await prov(app).linkProject(pid, { existingTasks: 'skip' });
    await updateProject(await ctxOf(app), pid, { projectName: 'Acme Onboarding 2027' });
    await settle(app);
    expect((await store.getWorkItem(app.db, link.epicKey!))!.summary).toBe('Acme Onboarding 2027');
    expect((await logs(app)).some((x) => x.event.startsWith('Renamed Epic'))).toBe(true);
    // and the Rocketlane name changes when the Epic is renamed in Jira (both ways)
    await app.inject({ method: 'POST', url: `/__admin/jira/items/${link.epicKey}`, headers: { 'x-admin-token': app.config.adminToken, 'content-type': 'application/json' }, payload: { summary: 'Acme go-live' } });
    await settle(app);
    expect((await app.db.query.projects.findFirst({ where: eq(schema.projects.id, pid) }))!.name).toBe('Acme go-live');
  });
});
