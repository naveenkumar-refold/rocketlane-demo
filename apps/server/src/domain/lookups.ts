import { schema, type DB } from '../db/client.js';
import type { UserRef } from '@rl/shared';
import { isNil } from './common.js';

type Row<T extends { $inferSelect: any }> = T['$inferSelect'];
export type UserRow = Row<typeof schema.users>;
export type FieldRow = Row<typeof schema.fields>;
export type OptionRow = Row<typeof schema.fieldOptions>;
export type StatusRow = Row<typeof schema.statuses>;

/** Small reference tables loaded once per request/serialisation (the dataset is small by design). */
export interface Lookups {
  users: Map<number, UserRow>;
  companies: Map<number, Row<typeof schema.companies>>;
  statuses: Map<string, StatusRow>;
  priorities: Map<number, Row<typeof schema.priorities>>;
  fields: Map<number, FieldRow>;
  options: Map<number, OptionRow[]>;
  roles: Map<number, { id: number; name: string }>;
  permissions: Map<number, { id: number; name: string }>;
  calendars: Map<number, { id: number; name: string }>;
  categories: Map<number, Row<typeof schema.timeEntryCategories>>;
  placeholders: Map<number, Row<typeof schema.templatePlaceholders>>;
}

const byId = <T extends { id: number }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));

export async function loadLookups(db: DB): Promise<Lookups> {
  const [users, companies, statuses, priorities, fields, options, roles, permissions, calendars, categories, placeholders] = await Promise.all([
    db.select().from(schema.users), db.select().from(schema.companies), db.select().from(schema.statuses),
    db.select().from(schema.priorities), db.select().from(schema.fields), db.select().from(schema.fieldOptions),
    db.select().from(schema.roles), db.select().from(schema.permissions), db.select().from(schema.holidayCalendars),
    db.select().from(schema.timeEntryCategories), db.select().from(schema.templatePlaceholders),
  ]);
  const opts = new Map<number, OptionRow[]>();
  for (const o of options.sort((a, b) => a.position - b.position || a.value - b.value)) {
    (opts.get(o.fieldId) ?? opts.set(o.fieldId, []).get(o.fieldId)!).push(o);
  }
  return {
    users: byId(users), companies: byId(companies),
    statuses: new Map(statuses.map((s) => [`${s.objectType}:${s.value}`, s])),
    priorities: new Map(priorities.map((p) => [p.value, p])),
    fields: byId(fields), options: opts, roles: byId(roles), permissions: byId(permissions), calendars: byId(calendars),
    categories: byId(categories), placeholders: byId(placeholders),
  };
}

export function userRef(lk: Lookups, id: number | null | undefined): UserRef | undefined {
  if (isNil(id)) return undefined;
  const u = lk.users.get(id);
  return u ? { emailId: u.email, userId: u.id, firstName: u.firstName, lastName: u.lastName } : undefined;
}

export function statusObj(lk: Lookups, type: 'PROJECT' | 'PHASE' | 'TASK', value: number) {
  const s = lk.statuses.get(`${type}:${value}`);
  return { value, label: s?.label ?? String(value) };
}
export const statusCategory = (lk: Lookups, type: 'PROJECT' | 'PHASE' | 'TASK', value: number | null | undefined) =>
  isNil(value) ? undefined : lk.statuses.get(`${type}:${value}`)?.category;

/** Drop undefined / null keys so API objects only carry values that exist. */
export function compact<T extends Record<string, any>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null) delete o[k];
  return o;
}
