import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Mapping } from '@rl/shared';
import { schema } from '../src/db/client.js';
import { actorOf, type ServiceContext } from '../src/domain/context.js';
import type { FakeJiraProvider } from '../src/integrations/fake-jira/provider.js';
import { runPendingJobs } from '../src/integrations/fake-jira/jobs.js';
import { processJiraChanges } from '../src/integrations/fake-jira/inbound.js';
import * as store from '../src/integrations/fake-jira/store.js';

export const prov = (app: FastifyInstance) => app.provider as FakeJiraProvider;

export async function ctxOf(app: FastifyInstance, source: 'ui' | 'api' = 'ui', email = 'shrey.jariwala@refold.example'): Promise<ServiceContext> {
  const u = (await app.db.select().from(schema.users)).find((x) => x.email === email)!;
  return { db: app.db, bus: app.bus, config: app.config, actor: actorOf({ emailId: u.email, userId: u.id, firstName: u.firstName, lastName: u.lastName }, source) };
}

export async function projectId(app: FastifyInstance, name: string): Promise<number> {
  return (await app.db.select().from(schema.projects).where(eq(schema.projects.name, name)))[0]!.id;
}
export async function taskByName(app: FastifyInstance, pid: number, name: string) {
  return (await app.db.select().from(schema.tasks).where(eq(schema.tasks.projectId, pid))).find((t) => t.name === name)!;
}
export async function phaseByName(app: FastifyInstance, pid: number, name: string) {
  return (await app.db.select().from(schema.phases).where(eq(schema.phases.projectId, pid))).find((t) => t.name === name)!;
}
export async function statusValue(app: FastifyInstance, label: string, type = 'TASK') {
  return (await app.db.select().from(schema.statuses)).find((s) => s.objectType === type && s.label === label)!.value;
}

/** Settle: bus handlers, jobs and inbound changes. */
export async function settle(app: FastifyInstance) {
  for (let i = 0; i < 4; i++) {
    await app.bus.drain();
    await runPendingJobs();
    await processJiraChanges();
    await app.bus.drain();
  }
}

export async function connectSetup1(app: FastifyInstance, tweak?: (m: Mapping) => void, space = 'SCRUM') {
  const p = prov(app);
  await p.completeConnect('safwaan-rl-jira');
  await p.setSetup('single');
  const m = await p.defaultMapping('workspace', space);
  m.fieldMaps.task!.push({ rlField: 'field:0', rlLabel: 'x', direction: 'off', jiraField: 'x' } as any);
  m.fieldMaps.task!.pop();
  // Map "Ready for engineering" so the status of those tasks syncs too.
  m.valueMaps['task:status']!.r2j['Ready for engineering'] = 'In Progress';
  tweak?.(m);
  return (await p.saveWorkspaceMapping(m)).mapping;
}

export async function connectSetup2(app: FastifyInstance, projectId: number, tweak?: (m: Mapping) => void, space = 'GLX') {
  const p = prov(app);
  await p.completeConnect('safwaan-rl-jira');
  await p.setSetup('per_project');
  const m = await p.defaultMapping('project', space);
  m.valueMaps['task:status']!.r2j['Ready for engineering'] = 'In Progress';
  tweak?.(m);
  return (await p.saveProjectMapping(projectId, m)).mapping;
}

export const items = (app: FastifyInstance) => app.db.select().from(schema.fjWorkItems);
export const itemsIn = async (app: FastifyInstance, space: string, type?: string) =>
  (await items(app)).filter((i) => i.spaceKey === space && (!type || i.type === type));
export const logs = async (app: FastifyInstance, filter: 'all' | 'errors' = 'all') => (await prov(app).listLogs({ filter, limit: 200 })).items;
export { store };
