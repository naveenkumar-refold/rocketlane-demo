import { and, eq, sql } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import type { ServiceContext } from './context.js';
import { nonEmpty } from './common.js';
import { loadLookups, type Lookups } from './lookups.js';
import { materializeCompanies, noteApi } from './serialize.js';
import { mustCompany, resolveUser, type UserInput } from './refs.js';
import { resolveFieldInputs, writeFieldValues, deleteFieldValuesOf, type FieldValueInput } from './fieldvalues.js';

export interface NoteInput { fieldId: number; noteTitle?: string; noteText: string; tagIds?: number[] }
export interface CompanyInput {
  companyName?: string; companyUrl?: string | null; visibility?: 'EVERYONE' | 'MEMBERS'; description?: string | null;
  accountOwner?: UserInput; fields?: FieldValueInput[];
  notes?: Array<NoteInput | { noteId: number; noteTitle?: string; noteText?: string; tagIds?: number[] }>;
}

export async function getCompany(db: DB, id: number) {
  await mustCompany(db, id);
  return (await materializeCompanies(db, [id]))[0];
}

export async function findCompanyByName(db: DB, name: string) {
  return db.query.companies.findFirst({ where: sql`lower(${schema.companies.name}) = ${name.toLowerCase()}` });
}

function checkNote(lk: Lookups, n: { fieldId: number; tagIds?: number[] }, path: string) {
  const p = (k: string) => (path ? `${path}.${k}` : k);
  const f = lk.fields.get(n.fieldId);
  if (!f) throw notFound();
  if (f.type !== 'NOTE' || f.objectType !== 'COMPANY') throw badRequest('fieldId must reference a COMPANY NOTE field', p('fieldId'));
  const opts = lk.options.get(f.id) ?? [];
  for (const t of n.tagIds ?? []) if (!opts.some((o) => o.value === t)) throw badRequest(`Unknown tag ${t}`, p('tagIds'));
}

async function insertNote(ctx: ServiceContext, companyId: number, n: NoteInput) {
  const now = Date.now(), uid = ctx.actor.user.userId, id = await nextId(ctx.db);
  await ctx.db.insert(schema.companyNotes).values({
    id, companyId, fieldId: n.fieldId, title: n.noteTitle ?? '', text: n.noteText, tagIds: [...new Set(n.tagIds ?? [])],
    createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  return id;
}

/** Company names are unique (case-insensitive): project create looks a customer up by name. */
export async function createCompany(ctx: ServiceContext, input: CompanyInput & { companyName: string; accountOwner?: UserInput }) {
  const { db } = ctx;
  const name = nonEmpty(input.companyName, 'companyName');
  if (await findCompanyByName(db, name)) throw badRequest(`A company named '${name}' already exists`, 'companyName');
  const owner = input.accountOwner ? await resolveUser(db, input.accountOwner, 'accountOwner') : await resolveUser(db, { userId: ctx.actor.user.userId }, 'accountOwner');
  const lk = await loadLookups(db);
  const fieldRows = resolveFieldInputs(lk, 'COMPANY', input.fields);
  (input.notes ?? []).forEach((n, i) => checkNote(lk, n as NoteInput, `notes.${i}`));
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  await db.insert(schema.companies).values({
    id, name, url: input.companyUrl ?? null, description: input.description ?? null, visibility: input.visibility ?? 'EVERYONE',
    accountOwnerId: owner.id, createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  await writeFieldValues(db, 'COMPANY', id, fieldRows);
  for (const n of input.notes ?? []) await insertNote(ctx, id, n as NoteInput);
  return getCompany(db, id);
}

export async function updateCompany(ctx: ServiceContext, id: number, patch: CompanyInput) {
  const { db } = ctx;
  await mustCompany(db, id);
  const set: Partial<typeof schema.companies.$inferInsert> = {};
  if (patch.companyName !== undefined) {
    const name = nonEmpty(patch.companyName, 'companyName');
    const dup = await findCompanyByName(db, name);
    if (dup && dup.id !== id) throw badRequest(`A company named '${name}' already exists`, 'companyName');
    set.name = name;
  }
  if (patch.companyUrl !== undefined) set.url = patch.companyUrl;
  if (patch.visibility !== undefined) set.visibility = patch.visibility;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.accountOwner) set.accountOwnerId = (await resolveUser(db, patch.accountOwner, 'accountOwner')).id;
  const lk = await loadLookups(db);
  const fieldRows = resolveFieldInputs(lk, 'COMPANY', patch.fields);
  const noteUpdates = (patch.notes ?? []) as Array<{ noteId: number; noteTitle?: string; noteText?: string; tagIds?: number[] }>;
  for (let i = 0; i < noteUpdates.length; i++) {
    const n = noteUpdates[i];
    const row = await db.query.companyNotes.findFirst({ where: and(eq(schema.companyNotes.id, n.noteId), eq(schema.companyNotes.companyId, id)) });
    if (!row) throw notFound();
    checkNote(lk, { fieldId: row.fieldId, tagIds: n.tagIds }, `notes.${i}`);
  }
  for (const n of noteUpdates) {
    const s: Partial<typeof schema.companyNotes.$inferInsert> = { updatedAt: Date.now(), updatedBy: ctx.actor.user.userId };
    if (n.noteTitle !== undefined) s.title = n.noteTitle;
    if (n.noteText !== undefined) s.text = n.noteText;
    if (n.tagIds !== undefined) s.tagIds = [...new Set(n.tagIds)];
    await db.update(schema.companyNotes).set(s).where(eq(schema.companyNotes.id, n.noteId));
  }
  await writeFieldValues(db, 'COMPANY', id, fieldRows);
  await db.update(schema.companies).set({ ...set, updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.companies.id, id));
  return getCompany(db, id);
}

export async function deleteCompany(ctx: ServiceContext, id: number) {
  const { db } = ctx;
  const c = await mustCompany(db, id);
  const used = await db.query.projects.findFirst({ where: eq(schema.projects.customerCompanyId, id) });
  if (used) throw badRequest('Company is the customer of existing projects and cannot be deleted', 'companyId');
  if (c.isAccountCompany) throw badRequest('The account company cannot be deleted', 'companyId');
  await db.delete(schema.companyNotes).where(eq(schema.companyNotes.companyId, id));
  await deleteFieldValuesOf(db, 'COMPANY', id);
  await db.delete(schema.companies).where(eq(schema.companies.id, id));
}

export async function addCompanyNote(ctx: ServiceContext, companyId: number, input: NoteInput) {
  const { db } = ctx;
  await mustCompany(db, companyId);
  const lk = await loadLookups(db);
  checkNote(lk, input, '');
  const noteId = await insertNote(ctx, companyId, input);
  await db.update(schema.companies).set({ updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.companies.id, companyId));
  const row = (await db.query.companyNotes.findFirst({ where: eq(schema.companyNotes.id, noteId) }))!;
  return noteApi(await loadLookups(db), row);
}
