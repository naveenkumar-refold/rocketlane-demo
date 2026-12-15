import { and, desc, eq, lt, or, sql } from 'drizzle-orm';
import type { LogPage, SyncLog } from '@rl/shared';
import { schema, nextId, type DB } from '../../db/client.js';
import { notFound } from '../../lib/errors.js';
import { takeRecordedActions } from '../../refold/jira-actions.js';

export const LOG_RETENTION_MS = 30 * 86_400_000;

export interface LogEventInput {
  projectId?: number | null;
  event: string;
  result: 'ok' | 'failed' | 'skipped';
  guidance?: string | null;
  /** What Retry re-runs. `payload.kind` selects the retry handler. */
  payload?: Record<string, unknown> | null;
  retryable?: boolean;
  retryOf?: number | null;
  /** Override the timestamp (tests). */
  at?: number;
}

/** Append a row to the sync log. Returns the new log id. */
export async function logEvent(db: DB, e: LogEventInput): Promise<number> {
  const id = await nextId(db);
  // Refold backend: the actions executed since the last log entry (the log detail JSON). Empty for the fake, whose payload keeps its shape.
  const acts = takeRecordedActions();
  const primary = acts.find((a) => /^(create|update|transition)_issue$/.test(a.action)) ?? acts[acts.length - 1];
  const payload = acts.length ? { ...(e.payload ?? {}), refoldAction: primary!.action, refoldStatus: primary!.status, refoldActions: acts } : (e.payload ?? null);
  await db.insert(schema.jiraSyncLogs).values({
    id, at: e.at ?? Date.now(), projectId: e.projectId ?? null, event: e.event, result: e.result,
    guidance: e.guidance ?? null, payload, retryable: e.retryable ?? false, retriedAt: null, retryOf: e.retryOf ?? null,
  });
  return id;
}

async function toLog(db: DB, r: typeof schema.jiraSyncLogs.$inferSelect): Promise<SyncLog> {
  const p = r.projectId ? await db.query.projects.findFirst({ where: eq(schema.projects.id, r.projectId) }) : undefined;
  return {
    id: r.id, at: r.at, projectId: r.projectId, projectName: p?.name ?? null, event: r.event,
    result: r.result as SyncLog['result'], guidance: r.guidance, retryable: r.retryable, retriedAt: r.retriedAt,
    ...(typeof (r.payload as any)?.refoldAction === 'string' ? { refoldAction: (r.payload as any).refoldAction as string, refoldStatus: ((r.payload as any).refoldStatus ?? 'ok') as 'ok' | 'error' } : {}),
  };
}

export async function purgeOldLogs(db: DB, now = Date.now()): Promise<void> {
  await db.delete(schema.jiraSyncLogs).where(lt(schema.jiraSyncLogs.at, now - LOG_RETENTION_MS));
}

export async function listLogs(db: DB, q: { filter: 'all' | 'errors'; cursor?: string | null; limit?: number }): Promise<LogPage> {
  await purgeOldLogs(db);
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 200);
  const conds = [];
  if (q.filter === 'errors') conds.push(eq(schema.jiraSyncLogs.result, 'failed'));
  if (q.cursor) {
    const [at, id] = q.cursor.split(':').map(Number);
    if (Number.isFinite(at) && Number.isFinite(id)) {
      conds.push(or(lt(schema.jiraSyncLogs.at, at!), and(eq(schema.jiraSyncLogs.at, at!), lt(schema.jiraSyncLogs.id, id!)))!);
    }
  }
  const rows = await db.select().from(schema.jiraSyncLogs).where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.jiraSyncLogs.at), desc(schema.jiraSyncLogs.id)).limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const err = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM jira_sync_logs WHERE result = 'failed'`);
  return {
    items: await Promise.all(page.map((r) => toLog(db, r))),
    errorCount: Number(err[0]?.n ?? 0),
    nextCursor: rows.length > limit && last ? `${last.at}:${last.id}` : null,
  };
}

// ---------- retry ----------
export interface RetryOutcome { event: string; result: 'ok' | 'failed' | 'skipped'; guidance?: string | null; payload?: Record<string, unknown> | null; retryable?: boolean }
export type RetryHandler = (ctx: { db: DB; payload: Record<string, any>; log: SyncLog }) => Promise<RetryOutcome | void>;
const handlers = new Map<string, RetryHandler>();

/** 4b registers real handlers: `payload.kind` of a log row selects one. */
export function registerRetryHandler(kind: string, fn: RetryHandler): void { handlers.set(kind, fn); }
export function clearRetryHandlers(): void { handlers.clear(); }

/**
 * Marks the row retried, runs the handler for payload.kind, and logs the outcome as a new row
 * (retryOf = original id), which is returned. No handler: a failed "Nothing to retry" row.
 */
export async function retryLog(db: DB, logId: number): Promise<SyncLog> {
  const row = await db.query.jiraSyncLogs.findFirst({ where: eq(schema.jiraSyncLogs.id, logId) });
  if (!row) throw notFound();
  await db.update(schema.jiraSyncLogs).set({ retriedAt: Date.now() }).where(eq(schema.jiraSyncLogs.id, logId));
  const payload = (row.payload ?? {}) as Record<string, any>;
  const handler = typeof payload.kind === 'string' ? handlers.get(payload.kind) : undefined;
  let outcome: RetryOutcome;
  if (!handler) {
    outcome = { event: 'Nothing to retry', result: 'failed', guidance: 'This event has no retry action.' };
  } else {
    try {
      const log = await toLog(db, { ...row, retriedAt: Date.now() });
      outcome = (await handler({ db, payload, log })) ?? { event: `Retried: ${row.event}`, result: 'ok' };
    } catch (err: any) {
      outcome = { event: `Retry failed: ${row.event}`, result: 'failed', guidance: err?.message ?? 'Retry failed', payload, retryable: true };
    }
  }
  const id = await logEvent(db, { projectId: row.projectId, retryOf: row.id, ...outcome });
  const created = await db.query.jiraSyncLogs.findFirst({ where: eq(schema.jiraSyncLogs.id, id) });
  return toLog(db, created!);
}
