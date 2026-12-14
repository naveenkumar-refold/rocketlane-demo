import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { JiraField, JiraStatus, JiraWorkItemSummary, SpaceHierarchy, WorkType } from '@rl/shared';
import { schema, nextId, type DB } from '../../db/client.js';
import { badRequest, notFound } from '../../lib/errors.js';

/** Fake Jira store helpers. All integration writes to fj_* go through these. */

export type ChangeSource = 'jira' | 'integration';
export type WorkItemRow = typeof schema.fjWorkItems.$inferSelect;
export type SpaceRow = typeof schema.fjSpaces.$inferSelect;

/** Thrown when the workflow has no transition from the current status to the target. */
export class NoTransitionPath extends Error {
  readonly code = 'NO_TRANSITION_PATH';
  constructor(public key: string, public from: string, public to: string) {
    super(`No workflow path from "${from}" to "${to}" for ${key}`);
  }
}
/** Thrown when Jira rejects a create/update (required field missing, work type gone ...). */
export class JiraRejected extends Error {
  readonly code: 'REQUIRED_FIELD' | 'WORK_TYPE_MISSING' | 'NOT_FOUND';
  constructor(code: JiraRejected['code'], message: string, public fieldName?: string) { super(message); this.code = code; }
}

const CORE_COLUMNS = ['summary', 'description', 'status', 'assignee', 'duedate', 'startdate', 'priority', 'labels'] as const;

export async function getSpace(db: DB, key: string): Promise<SpaceRow | undefined> {
  return db.query.fjSpaces.findFirst({ where: eq(schema.fjSpaces.key, key) });
}
export async function requireSpace(db: DB, key: string): Promise<SpaceRow> {
  const s = await getSpace(db, key);
  if (!s) throw notFound();
  return s;
}

export async function listWorkTypes(db: DB, spaceKey: string): Promise<WorkType[]> {
  const rows = await db.select().from(schema.fjWorkTypes)
    .where(and(eq(schema.fjWorkTypes.spaceKey, spaceKey), eq(schema.fjWorkTypes.removed, false)))
    .orderBy(sql`rowid`);   // insertion order, as in the space's settings
  return rows.map((r) => ({ name: r.name, level: r.level }));
}

/** Hierarchy read; types marked `removed` are skipped. */
export async function getHierarchy(db: DB, spaceKey: string): Promise<SpaceHierarchy> {
  const space = await requireSpace(db, spaceKey);
  const types = await listWorkTypes(db, spaceKey);
  const levels: Record<string, string[]> = {};
  for (const lv of [...new Set(types.map((t) => t.level))].sort((a, b) => b - a)) {
    levels[String(lv)] = types.filter((t) => t.level === lv).map((t) => t.name);
  }
  return { spaceKey, kind: space.kind, levels };
}

export async function listFields(db: DB, spaceKey: string, workType: string): Promise<JiraField[]> {
  const rows = await db.select().from(schema.fjFields)
    .where(and(eq(schema.fjFields.spaceKey, spaceKey), inArray(schema.fjFields.workType, ['*', workType])));
  const byId = new Map<string, (typeof rows)[number]>();
  for (const r of rows.filter((r) => r.workType === '*')) byId.set(r.fieldId, r);
  for (const r of rows.filter((r) => r.workType !== '*')) byId.set(r.fieldId, r);   // specific overrides '*'
  return [...byId.values()].map((r) => ({
    id: r.fieldId, name: r.name, type: r.type as JiraField['type'], requiredOnCreate: r.requiredOnCreate, readOnly: r.readOnly,
    ...(r.options ? { options: r.options as string[] } : {}),
  }));
}

export async function listStatuses(db: DB, spaceKey: string): Promise<JiraStatus[]> {
  const rows = await db.select().from(schema.fjStatuses).where(eq(schema.fjStatuses.spaceKey, spaceKey)).orderBy(asc(schema.fjStatuses.position));
  return rows.map((r) => ({ name: r.name, category: r.category as JiraStatus['category'] }));
}

export async function findUserByEmail(db: DB, email: string) {
  const all = await db.select().from(schema.fjUsers);
  return all.find((u) => u.email.toLowerCase() === email.toLowerCase());
}

export async function getWorkItem(db: DB, key: string): Promise<WorkItemRow | undefined> {
  return db.query.fjWorkItems.findFirst({ where: eq(schema.fjWorkItems.key, key) });
}

export async function siteUrlForSpace(db: DB, spaceKey: string): Promise<string> {
  const space = await getSpace(db, spaceKey);
  const site = space ? await db.query.fjSites.findFirst({ where: eq(schema.fjSites.id, space.siteId) }) : undefined;
  return site?.url ?? 'unknown.atlassian.net';
}

export async function toSummary(db: DB, row: WorkItemRow): Promise<JiraWorkItemSummary> {
  const user = row.assigneeAccountId ? await db.query.fjUsers.findFirst({ where: eq(schema.fjUsers.accountId, row.assigneeAccountId) }) : undefined;
  const parent = row.parentKey ? await getWorkItem(db, row.parentKey) : undefined;
  return {
    key: row.key, summary: row.summary, type: row.type, status: row.status,
    assigneeEmail: user?.email ?? null, assigneeName: user?.displayName ?? null,
    parentKey: row.parentKey, parentSummary: parent?.summary ?? null, spaceKey: row.spaceKey,
    url: `https://${await siteUrlForSpace(db, row.spaceKey)}/browse/${row.key}`,
  };
}

export const keyNumber = (key: string) => Number(key.slice(key.lastIndexOf('-') + 1));

/** Search by key or summary (case-insensitive substring) inside one space, optionally filtered by work types. An exact key match sorts first. */
export async function searchWorkItems(db: DB, spaceKey: string, q: string, types?: string[], limit = 50): Promise<JiraWorkItemSummary[]> {
  await requireSpace(db, spaceKey);
  const rows = await db.select().from(schema.fjWorkItems).where(eq(schema.fjWorkItems.spaceKey, spaceKey));
  const needle = q.trim().toLowerCase();
  const hits = rows
    .filter((r) => !types?.length || types.includes(r.type))
    .filter((r) => !needle || r.key.toLowerCase().includes(needle) || r.summary.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.key.toLowerCase() === needle) - Number(a.key.toLowerCase() === needle) || keyNumber(a.key) - keyNumber(b.key))
    .slice(0, limit);
  return Promise.all(hits.map((r) => toSummary(db, r)));
}

export async function appendChangelog(db: DB, key: string, changes: Record<string, { from: unknown; to: unknown }>, source: ChangeSource, at = Date.now()): Promise<void> {
  if (!Object.keys(changes).length) return;
  await db.insert(schema.fjChangelog).values({ id: await nextId(db), key, at, changes, source, processed: false });
}

export interface WorkItemInput {
  summary?: string; description?: string | null; assigneeAccountId?: string | null; assigneeEmail?: string | null;
  priority?: string | null; labels?: string[]; dueDate?: string | null; startDate?: string | null; parentKey?: string | null;
  /** Custom fields by id (team, story points ...). */
  fields?: Record<string, unknown>;
  status?: string;
}

async function resolveAssignee(db: DB, p: WorkItemInput): Promise<string | null | undefined> {
  if (p.assigneeAccountId !== undefined) return p.assigneeAccountId;
  if (p.assigneeEmail === undefined) return undefined;
  if (p.assigneeEmail === null) return null;
  const u = await findUserByEmail(db, p.assigneeEmail);
  return u ? u.accountId : null;   // unknown email: left unassigned
}

/** Create a work item. Enforces work type existence and required-on-create fields (typed JiraRejected). */
export async function createWorkItem(db: DB, spaceKey: string, type: string, input: WorkItemInput, source: ChangeSource = 'integration'): Promise<WorkItemRow> {
  const space = await requireSpace(db, spaceKey);
  const types = await listWorkTypes(db, spaceKey);
  if (!types.some((t) => t.name === type)) {
    throw new JiraRejected('WORK_TYPE_MISSING', `${type} isn't a work type in ${spaceKey} any more`, type);
  }
  const assignee = await resolveAssignee(db, input);
  const supplied: Record<string, unknown> = {
    summary: input.summary, description: input.description, status: input.status, assignee,
    duedate: input.dueDate, startdate: input.startDate, priority: input.priority, labels: input.labels,
    ...(input.fields ?? {}),
  };
  for (const f of await listFields(db, spaceKey, type)) {
    if (!f.requiredOnCreate) continue;
    const v = supplied[f.id];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) {
      throw new JiraRejected('REQUIRED_FIELD', `"${f.name}" is a required field`, f.name);
    }
  }
  const statuses = await listStatuses(db, spaceKey);
  const status = input.status ?? statuses[0]?.name ?? 'To Do';
  if (!statuses.some((s) => s.name === status)) throw badRequest(`Status "${status}" doesn't exist in ${spaceKey}`, 'status');
  const now = Date.now();
  const number = space.nextNumber;
  await db.update(schema.fjSpaces).set({ nextNumber: number + 1 }).where(eq(schema.fjSpaces.key, spaceKey));
  const key = `${spaceKey}-${number}`;
  const cat = statuses.find((s) => s.name === status)!.category;
  const row: WorkItemRow = {
    key, spaceKey, type, summary: input.summary ?? '', description: input.description ?? null, status,
    assigneeAccountId: assignee ?? null, priority: input.priority ?? 'Medium', labels: input.labels ?? [],
    dueDate: input.dueDate ?? null, startDate: input.startDate ?? null, parentKey: input.parentKey ?? null,
    fields: input.fields ?? {}, created: now, updated: now, resolved: cat === 'Done' ? now : null,
  };
  await db.insert(schema.fjWorkItems).values(row);
  await appendChangelog(db, key, { created: { from: null, to: type } }, source, now);
  return row;
}

/** Update fields of a work item (not status: use transitionWorkItem). Writes a changelog row with the diff. */
export async function updateWorkItem(db: DB, key: string, patch: Omit<WorkItemInput, 'status'>, source: ChangeSource = 'integration'): Promise<WorkItemRow> {
  const cur = await getWorkItem(db, key);
  if (!cur) throw new JiraRejected('NOT_FOUND', `${key} doesn't exist`);
  const next: Partial<WorkItemRow> = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const set = <K extends keyof WorkItemRow>(col: K, label: string, value: WorkItemRow[K]) => {
    if (JSON.stringify(cur[col]) === JSON.stringify(value)) return;
    next[col] = value; changes[label] = { from: cur[col], to: value };
  };
  if (patch.summary !== undefined) set('summary', 'summary', patch.summary);
  if (patch.description !== undefined) set('description', 'description', patch.description);
  const assignee = await resolveAssignee(db, patch);
  if (assignee !== undefined) set('assigneeAccountId', 'assignee', assignee);
  if (patch.priority !== undefined) set('priority', 'priority', patch.priority);
  if (patch.labels !== undefined) set('labels', 'labels', patch.labels);
  if (patch.dueDate !== undefined) set('dueDate', 'duedate', patch.dueDate);
  if (patch.startDate !== undefined) set('startDate', 'startdate', patch.startDate);
  if (patch.parentKey !== undefined) set('parentKey', 'parent', patch.parentKey);
  if (patch.fields) {
    const merged = { ...((cur.fields as Record<string, unknown>) ?? {}), ...patch.fields };
    for (const [k, v] of Object.entries(patch.fields)) {
      if (JSON.stringify((cur.fields as any)?.[k]) !== JSON.stringify(v)) changes[k] = { from: (cur.fields as any)?.[k], to: v };
    }
    next.fields = merged;
  }
  if (!Object.keys(changes).length) return cur;
  next.updated = Date.now();
  await db.update(schema.fjWorkItems).set(next).where(eq(schema.fjWorkItems.key, key));
  await appendChangelog(db, key, changes, source, next.updated);
  return (await getWorkItem(db, key))!;
}

/** Move a work item to another status via the workflow. Throws NoTransitionPath when there's no transition. */
export async function transitionWorkItem(db: DB, key: string, toStatus: string, source: ChangeSource = 'integration'): Promise<WorkItemRow> {
  const cur = await getWorkItem(db, key);
  if (!cur) throw new JiraRejected('NOT_FOUND', `${key} doesn't exist`);
  if (cur.status === toStatus) return cur;
  const statuses = await listStatuses(db, cur.spaceKey);
  const target = statuses.find((s) => s.name === toStatus);
  if (!target) throw new NoTransitionPath(key, cur.status, toStatus);
  const t = await db.query.fjTransitions.findFirst({
    where: and(eq(schema.fjTransitions.spaceKey, cur.spaceKey), eq(schema.fjTransitions.fromStatus, cur.status), eq(schema.fjTransitions.toStatus, toStatus)),
  });
  if (!t) throw new NoTransitionPath(key, cur.status, toStatus);
  const now = Date.now();
  await db.update(schema.fjWorkItems).set({ status: toStatus, updated: now, resolved: target.category === 'Done' ? now : null })
    .where(eq(schema.fjWorkItems.key, key));
  await appendChangelog(db, key, { status: { from: cur.status, to: toStatus } }, source, now);
  return (await getWorkItem(db, key))!;
}

export { CORE_COLUMNS };
