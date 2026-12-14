import { eq } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import type { ServiceContext } from './context.js';
import { nonEmpty } from './common.js';
import { compact, loadLookups, userRef } from './lookups.js';
import { mustProject } from './refs.js';
import type { Shape } from './serialize.js';

export const SPACE_SHAPE: Shape = { defaults: ['spaceId', 'spaceName', 'project', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'private'] };
export const SPACE_DOC_SHAPE: Shape = {
  defaults: ['spaceDocumentId', 'spaceDocumentName', 'space', 'spaceDocumentType', 'url', 'source', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'private'],
};

export async function materializeSpaces(db: DB, ids?: number[]): Promise<any[]> {
  const lk = await loadLookups(db);
  const [all, projects] = await Promise.all([db.select().from(schema.spaces), db.select().from(schema.projects)]);
  const P = new Map(projects.map((p) => [p.id, p]));
  return all.filter((s) => !ids || ids.includes(s.id)).sort((a, b) => a.id - b.id).map((s) => {
    const o: any = compact({
      spaceId: s.id, spaceName: s.name, project: { projectId: s.projectId, projectName: P.get(s.projectId)?.name },
      createdAt: s.createdAt, createdBy: userRef(lk, s.createdBy), updatedAt: s.updatedAt, updatedBy: userRef(lk, s.updatedBy), private: s.private,
    });
    return o;
  });
}

export async function getSpace(db: DB, id: number) {
  const r = (await materializeSpaces(db, [id]))[0];
  if (!r) throw notFound();
  return r;
}
export async function mustSpace(db: DB, id: number) {
  const r = await db.query.spaces.findFirst({ where: eq(schema.spaces.id, id) });
  if (!r) throw notFound();
  return r;
}

export async function createSpace(ctx: ServiceContext, input: { spaceName: string; project: { projectId: number }; private?: boolean }) {
  const { db } = ctx;
  const name = nonEmpty(input.spaceName, 'spaceName');
  const p = await mustProject(db, input.project.projectId);
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  await db.insert(schema.spaces).values({ id, projectId: p.id, name, private: input.private ?? false, createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid });
  return getSpace(db, id);
}

export async function updateSpace(ctx: ServiceContext, id: number, input: { spaceName?: string; private?: boolean }) {
  await mustSpace(ctx.db, id);
  const set: Partial<typeof schema.spaces.$inferInsert> = { updatedAt: Date.now(), updatedBy: ctx.actor.user.userId };
  if (input.spaceName !== undefined) set.name = nonEmpty(input.spaceName, 'spaceName');
  if (input.private !== undefined) set.private = input.private;
  await ctx.db.update(schema.spaces).set(set).where(eq(schema.spaces.id, id));
  return getSpace(ctx.db, id);
}

/** Deleting a space deletes its documents. */
export async function deleteSpace(ctx: ServiceContext, id: number) {
  await mustSpace(ctx.db, id);
  await ctx.db.delete(schema.spaceDocuments).where(eq(schema.spaceDocuments.spaceId, id));
  await ctx.db.delete(schema.spaces).where(eq(schema.spaces.id, id));
}

// ---------------------------------------------------------------- documents
export async function materializeSpaceDocuments(db: DB, ids?: number[]): Promise<any[]> {
  const lk = await loadLookups(db);
  const [docs, spaces, templates] = await Promise.all([db.select().from(schema.spaceDocuments), db.select().from(schema.spaces), db.select().from(schema.templates)]);
  const S = new Map(spaces.map((s) => [s.id, s])), T = new Map(templates.map((t) => [t.id, t]));
  return docs.filter((d) => !ids || ids.includes(d.id)).sort((a, b) => a.id - b.id).map((d) => {
    const x: any = d.extra ?? {};
    const space = S.get(d.spaceId);
    const o: any = compact({
      spaceDocumentId: d.id, spaceDocumentName: d.name, space: { spaceId: d.spaceId, spaceName: space?.name },
      spaceDocumentType: d.type, url: d.url,
      source: x.templateId != null ? { templateId: x.templateId, templateName: T.get(x.templateId)?.name } : undefined,
      createdAt: d.createdAt, createdBy: userRef(lk, d.createdBy), updatedAt: d.updatedAt, updatedBy: userRef(lk, d.updatedBy), private: d.private,
    });
    // used by the `projectId` list scope; not an API field
    Object.defineProperty(o, '__projectId', { value: space?.projectId, enumerable: false });
    return o;
  });
}

export async function getSpaceDocument(db: DB, id: number) {
  const r = (await materializeSpaceDocuments(db, [id]))[0];
  if (!r) throw notFound();
  return r;
}

export async function createSpaceDocument(ctx: ServiceContext, input: {
  spaceDocumentName?: string; space: { spaceId: number }; spaceDocumentType: 'ROCKETLANE_DOCUMENT' | 'EMBEDDED_DOCUMENT'; url?: string; source?: { templateId?: number };
}) {
  const { db } = ctx;
  const space = await mustSpace(db, input.space.spaceId);
  if (input.spaceDocumentType === 'EMBEDDED_DOCUMENT' && (typeof input.url !== 'string' || input.url.trim() === '')) throw badRequest('url is required for an embedded document', 'url');
  if (input.spaceDocumentType === 'ROCKETLANE_DOCUMENT' && input.url) throw badRequest('url is only allowed for an embedded document', 'url');
  let templateId: number | undefined, name = input.spaceDocumentName;
  if (input.source?.templateId != null) {
    const t = await db.query.templates.findFirst({ where: eq(schema.templates.id, input.source.templateId) });
    if (!t) throw notFound();
    templateId = t.id; name ??= t.name;
  }
  name = nonEmpty(name ?? 'Untitled', 'spaceDocumentName');
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  await db.insert(schema.spaceDocuments).values({
    id, spaceId: space.id, name, type: input.spaceDocumentType, url: input.url ?? null, extra: templateId != null ? { templateId } : null,
    private: space.private, createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  return getSpaceDocument(db, id);
}

export async function updateSpaceDocument(ctx: ServiceContext, id: number, input: { spaceDocumentName?: string; url?: string; private?: boolean }) {
  const cur = await ctx.db.query.spaceDocuments.findFirst({ where: eq(schema.spaceDocuments.id, id) });
  if (!cur) throw notFound();
  const set: Partial<typeof schema.spaceDocuments.$inferInsert> = { updatedAt: Date.now(), updatedBy: ctx.actor.user.userId };
  if (input.spaceDocumentName !== undefined) set.name = nonEmpty(input.spaceDocumentName, 'spaceDocumentName');
  if (input.url !== undefined) {
    if (cur.type !== 'EMBEDDED_DOCUMENT') throw badRequest('url can only be set on an embedded document', 'url');
    set.url = nonEmpty(input.url, 'url');
  }
  if (input.private !== undefined) set.private = input.private;
  await ctx.db.update(schema.spaceDocuments).set(set).where(eq(schema.spaceDocuments.id, id));
  return getSpaceDocument(ctx.db, id);
}

export async function deleteSpaceDocument(ctx: ServiceContext, id: number) {
  await getSpaceDocument(ctx.db, id);
  await ctx.db.delete(schema.spaceDocuments).where(eq(schema.spaceDocuments.id, id));
}
