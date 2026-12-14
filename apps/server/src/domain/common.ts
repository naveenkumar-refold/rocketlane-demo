import { eq, inArray } from 'drizzle-orm';
import type { SQLiteTable, AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { EventType, ResourceType } from '@rl/shared';
import { schema, type DB } from '../db/client.js';
import type { ServiceContext } from './context.js';
import { badRequest } from '../lib/errors.js';
import { isDate } from '../lib/dates.js';

export const isNil = (v: unknown): v is null | undefined => v === null || v === undefined;

/** Fields never counted as a "change" when diffing API objects. */
const AUDIT = new Set(['updatedAt', 'updatedBy']);

/** Top-level keys whose value differs between two API-shaped objects (audit fields excluded). */
export function diffFields(before: any, after: any): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const out: string[] = [];
  for (const k of keys) {
    if (AUDIT.has(k)) continue;
    if (JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null)) out.push(k);
  }
  return out;
}

export async function emitEvent(
  ctx: ServiceContext, eventType: EventType, resourceType: ResourceType, resourceId: number,
  projectId: number | null, before: any, after: any, changedFields: string[] = [],
) {
  await ctx.bus.emit({
    eventType, resourceType, resourceId, projectId,
    before: before ?? null, after: after ?? null, changedFields, actor: ctx.actor,
  });
}

/** Optional YYYY-MM-DD: '' / null clears; anything else must be a real date. */
export function dateInput(v: unknown, field: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (!isDate(v)) throw badRequest(`${field} must be a valid date in YYYY-MM-DD format`, field);
  return v;
}

export function checkDateOrder(start: string | null | undefined, due: string | null | undefined, field = 'dueDate') {
  if (start && due && due < start) throw badRequest('dueDate must be on or after startDate', field);
}

export function nonEmpty(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.trim() === '') throw badRequest(`${field} is required`, field);
  return v;
}

/** Select rows where `col` is in ids (all rows when the list is large or empty-means-all is requested). */
export async function rowsIn<T extends SQLiteTable>(db: DB, table: T, col: AnySQLiteColumn, ids: number[]): Promise<T['$inferSelect'][]> {
  if (ids.length === 0) return [];
  if (ids.length > 400) return (await db.select().from(table as any)) as any;
  return (await db.select().from(table as any).where(inArray(col, ids))) as any;
}

export function group<T>(rows: T[], key: (r: T) => number | string): Map<any, T[]> {
  const m = new Map<any, T[]>();
  for (const r of rows) { const k = key(r); (m.get(k) ?? m.set(k, []).get(k)!).push(r); }
  return m;
}

export const eqId = <T extends AnySQLiteColumn>(col: T, id: number) => eq(col, id);
export { schema };

/**
 * Actual dates follow the status category (API reference: tasks/phases/projects):
 * entering IN_PROGRESS sets startDateActual, entering DONE sets dueDateActual (and startDateActual if unset),
 * leaving DONE clears dueDateActual.
 */
export function statusActuals(
  prevCategory: string | undefined, newCategory: string | undefined,
  cur: { startDateActual: string | null; dueDateActual: string | null }, today: string,
): { startDateActual: string | null; dueDateActual: string | null } {
  let { startDateActual, dueDateActual } = cur;
  if (newCategory === 'IN_PROGRESS' || newCategory === 'DONE') startDateActual ??= today;
  if (newCategory === 'DONE') dueDateActual = prevCategory === 'DONE' && dueDateActual ? dueDateActual : today;
  else if (prevCategory === 'DONE') dueDateActual = null;
  return { startDateActual, dueDateActual };
}
