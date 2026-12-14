import { and, eq, inArray } from 'drizzle-orm';
import type { FieldMapRow, Level, Mapping, RlObjectType } from '@rl/shared';
import { schema, nextId, type DB } from '../../db/client.js';
import { logEvent, type LogEventInput } from './logs.js';
import { touchSuccess, type Env } from './env.js';

export type ItemLinkRow = typeof schema.jiraItemLinks.$inferSelect;
export type ProjectLinkRow = typeof schema.jiraProjectLinks.$inferSelect;
export type LinkSource = 'rule' | 'manual' | 'inbound' | 'project_link';

export const levelOf = (t: RlObjectType): Level => (t === 'PROJECT' ? 'project' : t === 'PHASE' ? 'phase' : t === 'TASK' ? 'task' : 'subtask');

// ---------------------------------------------------------------- item links
export async function getItemLink(db: DB, rlType: RlObjectType, rlId: number): Promise<ItemLinkRow | undefined> {
  return db.query.jiraItemLinks.findFirst({ where: and(eq(schema.jiraItemLinks.rlType, rlType), eq(schema.jiraItemLinks.rlId, rlId)) });
}
export async function getItemLinksByKey(db: DB, key: string, types?: RlObjectType[]): Promise<ItemLinkRow[]> {
  const rows = await db.select().from(schema.jiraItemLinks).where(eq(schema.jiraItemLinks.jiraKey, key));
  return types ? rows.filter((r) => types.includes(r.rlType as RlObjectType)) : rows;
}
export async function insertItemLink(db: DB, l: { rlType: RlObjectType; rlId: number; projectId: number; jiraKey: string; jiraType: string; spaceKey: string; source: LinkSource }) {
  const now = Date.now();
  await db.delete(schema.jiraItemLinks).where(and(eq(schema.jiraItemLinks.rlType, l.rlType), eq(schema.jiraItemLinks.rlId, l.rlId)));
  const id = await nextId(db);
  await db.insert(schema.jiraItemLinks).values({ id, ...l, linkedAt: now, lastSyncedAt: now });
  return (await getItemLink(db, l.rlType, l.rlId))!;
}
export async function deleteItemLink(db: DB, rlType: RlObjectType, rlId: number) {
  await db.delete(schema.jiraItemLinks).where(and(eq(schema.jiraItemLinks.rlType, rlType), eq(schema.jiraItemLinks.rlId, rlId)));
}
export async function projectItemLinks(db: DB, projectId: number): Promise<ItemLinkRow[]> {
  return db.select().from(schema.jiraItemLinks).where(eq(schema.jiraItemLinks.projectId, projectId));
}

// ---------------------------------------------------------------- project links
export async function getProjectLinkRow(db: DB, projectId: number): Promise<ProjectLinkRow | undefined> {
  return db.query.jiraProjectLinks.findFirst({ where: eq(schema.jiraProjectLinks.projectId, projectId) });
}
export async function allProjectLinks(db: DB): Promise<ProjectLinkRow[]> {
  return db.select().from(schema.jiraProjectLinks);
}

/** Mark a link (and its project link) as just synced, and the connection's last success. */
export async function touch(env: Env, o: { link?: ItemLinkRow | null; projectId?: number | null }) {
  const now = Date.now();
  if (o.link) await env.db.update(schema.jiraItemLinks).set({ lastSyncedAt: now }).where(eq(schema.jiraItemLinks.id, o.link.id));
  const pid = o.projectId ?? o.link?.projectId;
  if (pid) await env.db.update(schema.jiraProjectLinks).set({ lastSyncedAt: now }).where(eq(schema.jiraProjectLinks.projectId, pid));
  await touchSuccess(env.db, now);
}

// ---------------------------------------------------------------- mapping access
export const rowToMapping = (r: typeof schema.jiraMappings.$inferSelect): Mapping => ({
  id: r.id, scope: r.scope as Mapping['scope'], projectId: r.projectId, spaceKey: r.spaceKey,
  structure: r.structure as Mapping['structure'], direction: r.direction as Mapping['direction'],
  fieldMaps: r.fieldMaps as Mapping['fieldMaps'], valueMaps: r.valueMaps as Mapping['valueMaps'],
  rules: r.rules as Mapping['rules'], updatedAt: r.updatedAt,
});
export async function getMappingById(db: DB, id: number): Promise<Mapping | null> {
  const r = await db.query.jiraMappings.findFirst({ where: eq(schema.jiraMappings.id, id) });
  return r ? rowToMapping(r) : null;
}

// ---------------------------------------------------------------- structure helpers
export const projectMapped = (m: Mapping) => !['none', 'space', ''].includes(m.structure.project);
export const phaseMapped = (m: Mapping) => !['phase', 'none', ''].includes(m.structure.phase);
export const subtaskMapped = (m: Mapping) => !['skip', 'none', ''].includes(m.structure.subtask);
export function typeForLevel(m: Mapping, level: Level): string | null {
  switch (level) {
    case 'project': return projectMapped(m) ? m.structure.project : null;
    case 'phase': return phaseMapped(m) ? m.structure.phase : null;
    case 'task': return m.structure.task || null;
    case 'subtask': return subtaskMapped(m) ? m.structure.subtask : null;
  }
}
/** Rocketlane -> Jira writes allowed at all (mapping direction). */
export const canWriteJira = (m: Mapping) => m.direction !== 'j2rl';
/** Jira -> Rocketlane writes allowed at all. */
export const canWriteRl = (m: Mapping) => m.direction !== 'rl2j';
export const rowToJira = (m: Mapping, r: FieldMapRow) => canWriteJira(m) && (r.direction === 'both' || r.direction === 'rl2j');
export const rowToRl = (m: Mapping, r: FieldMapRow) => canWriteRl(m) && (r.direction === 'both' || r.direction === 'j2rl');

/** Everything the sync engine needs about a linked project. */
export interface PCtx {
  env: Env;
  projectId: number;
  projectName: string;
  link: ProjectLinkRow;
  mapping: Mapping;
  spaceKey: string;
}
export async function loadPCtx(env: Env, projectId: number): Promise<PCtx | null> {
  const link = await getProjectLinkRow(env.db, projectId);
  if (!link) return null;
  const mapping = await getMappingById(env.db, link.mappingId);
  if (!mapping) return null;
  const p = await env.db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  return { env, projectId, projectName: p?.name ?? `Project ${projectId}`, link, mapping, spaceKey: link.spaceKey };
}

export const log = (pc: { env: Env; projectId: number | null }, e: Omit<LogEventInput, 'projectId'>) =>
  logEvent(pc.env.db, { ...e, projectId: pc.projectId });

export async function deleteLinksOfProject(db: DB, projectId: number) {
  await db.delete(schema.jiraItemLinks).where(eq(schema.jiraItemLinks.projectId, projectId));
  await db.delete(schema.jiraProjectLinks).where(eq(schema.jiraProjectLinks.projectId, projectId));
}
export { inArray };
