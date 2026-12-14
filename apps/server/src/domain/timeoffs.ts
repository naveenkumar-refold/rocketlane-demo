import { eq } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import type { ServiceContext } from './context.js';
import { dateInput, isNil } from './common.js';
import { compact, loadLookups, userRef } from './lookups.js';
import { resolveUser, resolveUsers, type UserInput } from './refs.js';
import type { Shape } from './serialize.js';

export const WORKING_DAYS_PER_WEEK = 5;
const DEFAULT_CAPACITY = 2400;

export const TIME_OFF_SHAPE: Shape = {
  defaults: ['timeOffId', 'user', 'startDate', 'endDate', 'durationInMinutes', 'type', 'createdAt', 'createdBy'],
  include: { note: ['note'], notifyUsers: ['notifyUsers'] },
};

export async function materializeTimeOffs(db: DB, ids?: number[]): Promise<any[]> {
  const lk = await loadLookups(db);
  const all = await db.select().from(schema.timeOffs);
  const rows = (ids ? all.filter((r) => ids.includes(r.id)) : all).sort((a, b) => a.id - b.id);
  return rows.map((t) => {
    const n: any = t.notifyUserIds ?? {};
    return compact({
      timeOffId: t.id, user: userRef(lk, t.userId), note: t.note, startDate: t.startDate, endDate: t.endDate,
      durationInMinutes: t.durationMinutes, type: t.type,
      notifyUsers: { projectOwners: !!n.projectOwners, others: ((n.others as number[]) ?? []).map((u) => userRef(lk, u)).filter(Boolean) },
      createdAt: t.createdAt, createdBy: userRef(lk, t.createdBy),
    });
  });
}

export async function getTimeOff(db: DB, id: number) {
  const r = (await materializeTimeOffs(db, [id]))[0];
  if (!r) throw notFound();
  return r;
}

export interface TimeOffInput {
  user?: UserInput; note?: string | null; startDate?: string; endDate?: string; type?: 'FULL_DAY' | 'HALF_DAY' | 'CUSTOM';
  notifyUsers?: { projectOwners?: boolean; others?: UserInput[] }; durationInMinutes?: number;
}

/** Per-day duration: FULL_DAY = capacity / working days, HALF_DAY = half of it, CUSTOM = the given value capped at one working day (D49). */
export function timeOffDuration(capacity: number | null | undefined, type: string, custom?: number): number {
  const cap = capacity ?? DEFAULT_CAPACITY;
  const day = Math.round(cap / WORKING_DAYS_PER_WEEK);
  if (type === 'FULL_DAY') return day;
  if (type === 'HALF_DAY') return Math.round(day / 2);
  if (isNil(custom)) throw badRequest('durationInMinutes is required for CUSTOM time-offs', 'durationInMinutes');
  return Math.min(custom, day);
}

export async function createTimeOff(ctx: ServiceContext, input: TimeOffInput) {
  const { db } = ctx;
  const user = await resolveUser(db, input.user, 'user');
  const startDate = dateInput(input.startDate, 'startDate'), endDate = dateInput(input.endDate, 'endDate');
  if (!startDate) throw badRequest('startDate is required', 'startDate');
  if (!endDate) throw badRequest('endDate is required', 'endDate');
  if (endDate < startDate) throw badRequest('endDate must be on or after startDate', 'endDate');
  if (!input.type) throw badRequest('type is required', 'type');
  const durationMinutes = timeOffDuration(user.capacityMinutes, input.type, input.durationInMinutes);
  const others = await resolveUsers(db, input.notifyUsers?.others, 'notifyUsers.others');
  const id = await nextId(db);
  await db.insert(schema.timeOffs).values({
    id, userId: user.id, startDate, endDate, type: input.type, durationMinutes, note: input.note ?? null,
    notifyUserIds: input.notifyUsers ? { projectOwners: !!input.notifyUsers.projectOwners, others: others.map((u) => u.id) } : null,
    createdAt: Date.now(), createdBy: ctx.actor.user.userId,
  });
  return getTimeOff(db, id);
}

export async function deleteTimeOff(ctx: ServiceContext, id: number) {
  await getTimeOff(ctx.db, id);
  await ctx.db.delete(schema.timeOffs).where(eq(schema.timeOffs.id, id));
}
