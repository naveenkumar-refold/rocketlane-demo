import { and, eq, sql } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import type { UserRow } from './lookups.js';

export interface UserInput { userId?: number; emailId?: string }

/** Resolve a user reference by userId or emailId. Unknown user -> 404; neither given -> 400. */
export async function resolveUser(db: DB, input: UserInput | undefined | null, path: string): Promise<UserRow> {
  if (!input || (input.userId == null && !input.emailId)) throw badRequest('userId or emailId is required', path);
  const row = input.userId != null
    ? await db.query.users.findFirst({ where: eq(schema.users.id, input.userId) })
    : await db.query.users.findFirst({ where: sql`lower(${schema.users.email}) = ${String(input.emailId).toLowerCase()}` });
  if (!row) throw notFound();
  return row;
}

export async function resolveUsers(db: DB, inputs: UserInput[] | undefined, path: string): Promise<UserRow[]> {
  const out: UserRow[] = [];
  for (let i = 0; i < (inputs ?? []).length; i++) out.push(await resolveUser(db, inputs![i], `${path}.${i}`));
  return out;
}

export async function mustProject(db: DB, id: number) {
  const r = await db.query.projects.findFirst({ where: eq(schema.projects.id, id) });
  if (!r) throw notFound();
  return r;
}
export async function mustPhase(db: DB, id: number) {
  const r = await db.query.phases.findFirst({ where: eq(schema.phases.id, id) });
  if (!r) throw notFound();
  return r;
}
export async function mustTask(db: DB, id: number) {
  const r = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, id) });
  if (!r) throw notFound();
  return r;
}
export async function mustCompany(db: DB, id: number) {
  const r = await db.query.companies.findFirst({ where: eq(schema.companies.id, id) });
  if (!r) throw notFound();
  return r;
}

/** Status lookup used by write paths: unknown value -> 400 on `status.value`. */
export async function mustStatus(db: DB, objectType: 'PROJECT' | 'PHASE' | 'TASK', value: number) {
  const r = await db.query.statuses.findFirst({ where: and(eq(schema.statuses.objectType, objectType), eq(schema.statuses.value, value)) });
  if (!r) throw badRequest(`Unknown ${objectType.toLowerCase()} status value ${value}`, 'status.value');
  return r;
}
