import { and, eq, max, sql } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import type { ServiceContext } from './context.js';
import { nonEmpty } from './common.js';
import { materializeFields } from './serialize.js';

export type FieldType = 'TEXT' | 'MULTI_LINE_TEXT' | 'YES_OR_NO' | 'DATE' | 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'SINGLE_USER' | 'MULTIPLE_USER' | 'NUMBER' | 'NOTE' | 'RATING';
export interface FieldInput {
  fieldLabel?: string; fieldDescription?: string | null; fieldType?: FieldType; objectType?: 'PROJECT' | 'TASK' | 'USER' | 'BUDGET' | 'COMPANY';
  fieldOptions?: Array<{ optionLabel: string; optionColor: string }>; ratingScale?: 'THREE' | 'FIVE' | 'SEVEN' | 'TEN';
  enabled?: boolean; private?: boolean;
  /** UI-only: the Settings > fields section the field is listed under. */
  section?: string | null;
}
const OPTION_TYPES = new Set(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'NOTE']);

async function mustField(db: DB, id: number) {
  const f = await db.query.fields.findFirst({ where: eq(schema.fields.id, id) });
  if (!f || f.native) throw notFound();
  return f;
}

export async function getField(db: DB, id: number) {
  await mustField(db, id);
  return (await materializeFields(db, [id]))[0];
}

async function labelTaken(db: DB, objectType: string, label: string, exceptId?: number) {
  const r = await db.query.fields.findFirst({ where: sql`${schema.fields.objectType} = ${objectType} and lower(${schema.fields.label}) = ${label.toLowerCase()} and ${schema.fields.native} = 0` });
  return !!r && r.id !== exceptId;
}

export async function createField(ctx: ServiceContext, input: FieldInput & { fieldLabel: string; fieldType: FieldType; objectType: NonNullable<FieldInput['objectType']> }) {
  const { db } = ctx;
  const label = nonEmpty(input.fieldLabel, 'fieldLabel');
  if (input.fieldType === 'NOTE' && !['PROJECT', 'COMPANY'].includes(input.objectType)) throw badRequest('NOTE fields are only allowed for PROJECT and COMPANY', 'fieldType');
  if (input.fieldType === 'RATING' && input.objectType !== 'PROJECT') throw badRequest('RATING fields are only allowed for PROJECT', 'fieldType');
  if (input.fieldOptions?.length && !OPTION_TYPES.has(input.fieldType)) throw badRequest(`fieldOptions are not allowed for ${input.fieldType} fields`, 'fieldOptions');
  if (input.ratingScale && input.fieldType !== 'RATING') throw badRequest('ratingScale is only allowed for RATING fields', 'ratingScale');
  if (await labelTaken(db, input.objectType, label)) throw badRequest(`A ${input.objectType} field named '${label}' already exists`, 'fieldLabel');
  const [{ m }] = await db.select({ m: max(schema.fields.position) }).from(schema.fields).where(eq(schema.fields.objectType, input.objectType));
  const id = await nextId(db), now = Date.now(), uid = ctx.actor.user.userId;
  const options = input.fieldOptions ?? [];
  await db.insert(schema.fields).values({
    id, objectType: input.objectType, type: input.fieldType, label, description: input.fieldDescription ?? null,
    enabled: input.enabled ?? true, private: input.private ?? false,
    ratingScale: input.fieldType === 'RATING' ? (input.ratingScale ?? 'FIVE') : null,
    section: input.section ?? 'Custom fields', position: (m ?? 0) + 1, nextOptionValue: options.length + 1, createdAt: now, updatedAt: now, createdBy: uid, updatedBy: uid,
  });
  for (let i = 0; i < options.length; i++) {
    await db.insert(schema.fieldOptions).values({ id: await nextId(db), fieldId: id, value: i + 1, label: options[i].optionLabel, color: options[i].optionColor, position: i + 1 });
  }
  return getField(db, id);
}

export async function updateField(ctx: ServiceContext, id: number, patch: FieldInput) {
  const { db } = ctx;
  const f = await mustField(db, id);
  if (patch.fieldType !== undefined && patch.fieldType !== f.type) throw badRequest('fieldType cannot be changed after creation', 'fieldType');
  if (patch.objectType !== undefined && patch.objectType !== f.objectType) throw badRequest('objectType cannot be changed after creation', 'objectType');
  const set: Partial<typeof schema.fields.$inferInsert> = {};
  if (patch.fieldLabel !== undefined) {
    const label = nonEmpty(patch.fieldLabel, 'fieldLabel');
    if (await labelTaken(db, f.objectType, label, id)) throw badRequest(`A ${f.objectType} field named '${label}' already exists`, 'fieldLabel');
    set.label = label;
  }
  if (patch.fieldDescription !== undefined) set.description = patch.fieldDescription;
  if (patch.enabled !== undefined) set.enabled = patch.enabled;
  if (patch.private !== undefined) set.private = patch.private;
  if (patch.section !== undefined) set.section = patch.section;
  await db.update(schema.fields).set({ ...set, updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.fields.id, id));
  return getField(db, id);
}

export async function deleteField(ctx: ServiceContext, id: number) {
  const { db } = ctx;
  await mustField(db, id);
  await db.delete(schema.fieldValues).where(eq(schema.fieldValues.fieldId, id));
  await db.delete(schema.companyNotes).where(eq(schema.companyNotes.fieldId, id));
  await db.delete(schema.fieldOptions).where(eq(schema.fieldOptions.fieldId, id));
  await db.delete(schema.fields).where(eq(schema.fields.id, id));
}

/** optionValue auto-increments per field (fields.next_option_value) and is never reused. */
export async function addFieldOption(ctx: ServiceContext, id: number, input: { optionLabel: string; optionColor: string }) {
  const { db } = ctx;
  const f = await mustField(db, id);
  if (!OPTION_TYPES.has(f.type)) throw badRequest(`Options are not supported for ${f.type} fields`, 'fieldId');
  const label = nonEmpty(input.optionLabel, 'optionLabel');
  const opts = await db.select().from(schema.fieldOptions).where(eq(schema.fieldOptions.fieldId, id));
  if (opts.some((o) => o.label.toLowerCase() === label.toLowerCase())) throw badRequest(`Option '${label}' already exists`, 'optionLabel');
  const value = f.nextOptionValue;
  await db.insert(schema.fieldOptions).values({ id: await nextId(db), fieldId: id, value, label, color: input.optionColor, position: opts.length + 1 });
  await db.update(schema.fields).set({ nextOptionValue: value + 1, updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.fields.id, id));
  return { optionValue: value, optionLabel: label, optionColor: input.optionColor };
}

export async function updateFieldOption(ctx: ServiceContext, id: number, input: { optionValue: number; optionLabel?: string; optionColor?: string }) {
  const { db } = ctx;
  await mustField(db, id);
  const opt = await db.query.fieldOptions.findFirst({ where: and(eq(schema.fieldOptions.fieldId, id), eq(schema.fieldOptions.value, input.optionValue)) });
  if (!opt) throw notFound();
  const set: Partial<typeof schema.fieldOptions.$inferInsert> = {};
  if (input.optionLabel !== undefined) set.label = nonEmpty(input.optionLabel, 'optionLabel');
  if (input.optionColor !== undefined) set.color = input.optionColor;
  if (Object.keys(set).length) await db.update(schema.fieldOptions).set(set).where(eq(schema.fieldOptions.id, opt.id));
  await db.update(schema.fields).set({ updatedAt: Date.now(), updatedBy: ctx.actor.user.userId }).where(eq(schema.fields.id, id));
  const o = (await db.query.fieldOptions.findFirst({ where: eq(schema.fieldOptions.id, opt.id) }))!;
  return { optionValue: o.value, optionLabel: o.label, optionColor: o.color ?? 'GRAY' };
}
