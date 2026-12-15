import { and, asc, eq } from 'drizzle-orm';
import { schema, nextId } from '../../db/client.js';
import { connectionRow, getEnv, locked, type Env } from './env.js';
import { syncSettings } from './constants.js';
import { getItemLink, loadPCtx, log, touch } from './links.js';
import { loadObj } from './rlobj.js';
import { createTaskTree, meetsOutboundRule } from './sync.js';
import { loadLookups } from '../../domain/lookups.js';
import { processJiraChanges } from './inbound.js';
import { maybePollRefoldJira } from '../../refold/jira-poller.js';

export { processJiraChanges };

/** The sync-job queue (`jira_sync_jobs`) and the in-process runner. */

export interface BatchPayload {
  projectId: number;
  taskIds: number[];            // top-level tasks of this batch, in order
  rest: number[];               // tasks of the following batches
  total: number;                // existing tasks (incl. subtasks) when the project was linked
  createdSoFar: number;
  batchNo: number;
  batches: number;
  actorName?: string;
}

let kickHook: (() => void) | null = null;

export async function enqueueJob(env: Env, kind: string, payload: Record<string, unknown>, runAfter = Date.now()): Promise<number> {
  const id = await nextId(env.db);
  await env.db.insert(schema.jiraSyncJobs).values({ id, kind, payload, state: 'queued', attempts: 0, runAfter, createdAt: Date.now() });
  kickHook?.();
  return id;
}

/** Queue the existing top-level tasks of a project in batches (the next batch is queued when one finishes). */
export async function enqueueExistingTasks(env: Env, projectId: number, taskIds: number[], total: number, actorName?: string) {
  if (!taskIds.length) return;
  const size = Math.max(1, syncSettings.batchSize);
  const batches = Math.ceil(taskIds.length / size);
  const payload: BatchPayload = { projectId, taskIds: taskIds.slice(0, size), rest: taskIds.slice(size), total, createdSoFar: 0, batchNo: 1, batches, actorName };
  await enqueueJob(env, 'batch_create', payload as unknown as Record<string, unknown>);
}

/** Remove queued jobs of a project (on unlink). */
export async function cancelJobsOf(env: Env, projectId: number) {
  const jobs = await env.db.select().from(schema.jiraSyncJobs).where(eq(schema.jiraSyncJobs.state, 'queued'));
  for (const j of jobs) if ((j.payload as any)?.projectId === projectId) await env.db.delete(schema.jiraSyncJobs).where(eq(schema.jiraSyncJobs.id, j.id));
}

async function runBatch(env: Env, p: BatchPayload): Promise<void> {
  const pc = await loadPCtx(env, p.projectId);
  if (!pc) return;                                          // unlinked meanwhile
  const conn = await connectionRow(env.db);
  if (conn?.status !== 'connected') {
    await log(pc, { event: `Skipped batch ${p.batchNo} of ${p.batches} for ${pc.projectName}: Jira isn’t connected`, result: 'skipped', guidance: 'Reconnect Jira' });
    return;
  }
  const lk = await loadLookups(env.db);
  let created = 0;
  for (const id of p.taskIds) {
    const t = await loadObj('TASK', id);
    if (!t || t.archived || (await getItemLink(env.db, 'TASK', id))) continue;
    if (!meetsOutboundRule(pc, lk, t)) continue;
    created += await createTaskTree(pc, id, { source: 'rule', actorName: p.actorName });
  }
  const sofar = p.createdSoFar + created;
  await log(pc, { event: `Created ${sofar} of ${p.total} work items for ${pc.projectName}`, result: 'ok' });
  await touch(env, { projectId: pc.projectId });
  if (p.rest.length) {
    const size = Math.max(1, syncSettings.batchSize);
    const next: BatchPayload = { ...p, taskIds: p.rest.slice(0, size), rest: p.rest.slice(size), createdSoFar: sofar, batchNo: p.batchNo + 1 };
    await enqueueJob(env, 'batch_create', next as unknown as Record<string, unknown>);
  }
}

async function runOne(env: Env): Promise<boolean> {
  const now = Date.now();
  const [job] = (await env.db.select().from(schema.jiraSyncJobs).where(eq(schema.jiraSyncJobs.state, 'queued')).orderBy(asc(schema.jiraSyncJobs.id)))
    .filter((j) => j.runAfter <= now);
  if (!job) return false;
  await env.db.update(schema.jiraSyncJobs).set({ state: 'running', attempts: job.attempts + 1 }).where(eq(schema.jiraSyncJobs.id, job.id));
  try {
    if (job.kind === 'batch_create') await runBatch(env, job.payload as BatchPayload);
    await env.db.update(schema.jiraSyncJobs).set({ state: 'done' }).where(eq(schema.jiraSyncJobs.id, job.id));
  } catch (e: any) {
    await env.db.update(schema.jiraSyncJobs).set({ state: 'failed' }).where(and(eq(schema.jiraSyncJobs.id, job.id)));
    const pid = (job.payload as any)?.projectId ?? null;
    await log({ env, projectId: pid }, { event: `A sync job failed: ${e?.message ?? e}`, result: 'failed', guidance: 'Check the Jira connection and try linking again' });
  }
  return true;
}

/** Run every queued job (and the batches they queue) now. Returns how many jobs ran. */
export async function runPendingJobs(env: Env = getEnv()): Promise<number> {
  let n = 0;
  for (let i = 0; i < 1000; i++) {
    const ran = await locked(() => runOne(env));
    if (!ran) break;
    n++;
  }
  return n;
}

/** Jobs, then inbound changes, until nothing is left (used by the sync-now endpoint and tests). */
export async function syncNow(env: Env = getEnv()): Promise<{ jobs: number; changes: number }> {
  let jobs = 0, changes = 0;
  for (let i = 0; i < 20; i++) {
    const j = await runPendingJobs(env);
    const c = await processJiraChanges(env);
    jobs += j; changes += c;
    if (!j && !c) break;
  }
  return { jobs, changes };
}

/** Start the background runner: jobs shortly after they're queued, inbound changes every ~2 s. Returns stop(). */
export function startRunner(env: Env, intervalMs = 2000): () => void {
  let stopped = false, busy = false;
  const tick = async () => {
    if (stopped || busy) return;
    busy = true;
    try { await maybePollRefoldJira(env.db); await syncNow(env); } catch { /* logged per item */ } finally { busy = false; }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  kickHook = () => { if (!stopped) setImmediate(() => void tick()); };
  return () => { stopped = true; clearInterval(timer); kickHook = null; };
}
