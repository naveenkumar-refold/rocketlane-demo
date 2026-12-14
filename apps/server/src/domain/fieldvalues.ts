import { and, eq, inArray } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import { isDate } from '../lib/dates.js';
import { isNil } from './common.js';
import type { Lookups, FieldRow } from './lookups.js';

export type FieldObjectType = 'PROJECT' | 'TASK' | 'USER' | 'COMPANY' | 'BUDGET';
export interface FieldValueApi { fieldId: number; fieldLabel: string; fieldValue: unknown; fieldValueLabel?: string }
export interface FieldValueInput { fieldId: number; fieldValue?: unknown }

const RATING_MAX: Record<string, number> = { THREE: 3, FIVE: 5, SEVEN: 7, TEN: 10 };

function valueLabel(lk: Lookups, f: FieldRow, v: unknown): string {
  switch (f.type) {
    case 'SINGLE_CHOICE': return lk.options.get(f.id)?.find((o) => o.value === v)?.label ?? String(v);
    case 'MULTIPLE_CHOICE': return (v as number[]).map((x) => lk.options.get(f.id)?.find((o) => o.value === x)?.label ?? String(x)).join(', ');
    case 'SINGLE_USER': { const u = lk.users.get(v as number); return u ? `${u.firstName} ${u.lastName}`.trim() : String(v); }
    case 'MULTIPLE_USER': return (v as number[]).map((x) => { const u = lk.users.get(x); return u ? `${u.firstName} ${u.lastName}`.trim() : String(x); }).join(', ');
    case 'YES_OR_NO': return v ? 'Yes' : 'No';
    default: return String(v);
  }
}

/** Custom field values of many objects of one type, in API shape, keyed by object id. */
export async function loadFieldValues(db: DB, lk: Lookups, objectType: FieldObjectType, ids: number[]): Promise<Map<number, FieldValueApi[]>> {
  const rows = ids.length === 0 ? [] : ids.length > 400
    ? await db.select().from(schema.fieldValues).where(eq(schema.fieldValues.objectType, objectType))
    : await db.select().from(schema.fieldValues).where(and(eq(schema.fieldValues.objectType, objectType), inArray(schema.fieldValues.objectId, ids)));
  const out = new Map<number, FieldValueApi[]>();
  rows.sort((a, b) => (lk.fields.get(a.fieldId)?.position ?? 0) - (lk.fields.get(b.fieldId)?.position ?? 0) || a.fieldId - b.fieldId);
  for (const r of rows) {
    const f = lk.fields.get(r.fieldId);
    if (!f || isNil(r.value)) continue;
    (out.get(r.objectId) ?? out.set(r.objectId, []).get(r.objectId)!).push({
      fieldId: f.id, fieldLabel: f.label, fieldValue: r.value, fieldValueLabel: valueLabel(lk, f, r.value),
    });
  }
  return out;
}

/** Validate one value against its field's type. Returns the normalised value to store. */
export function validateFieldValue(lk: Lookups, f: FieldRow, v: unknown, path: string): unknown {
  const bad = (m: string) => badRequest(`${m} for field '${f.label}' (${f.type})`, path);
  const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);
  switch (f.type) {
    case 'TEXT': case 'MULTI_LINE_TEXT':
      if (typeof v !== 'string') throw bad('fieldValue must be a string'); return v;
    case 'NUMBER':
      if (typeof v !== 'number' || !Number.isFinite(v)) throw bad('fieldValue must be a number'); return v;
    case 'YES_OR_NO':
      if (typeof v !== 'boolean') throw bad('fieldValue must be a boolean'); return v;
    case 'DATE':
      if (!isDate(v)) throw bad('fieldValue must be a date in YYYY-MM-DD format'); return v;
    case 'SINGLE_CHOICE':
      if (!isInt(v) || !lk.options.get(f.id)?.some((o) => o.value === v)) throw bad('fieldValue must be an existing optionValue'); return v;
    case 'MULTIPLE_CHOICE': {
      const opts = lk.options.get(f.id) ?? [];
      if (!Array.isArray(v) || !v.every((x) => isInt(x) && opts.some((o) => o.value === x))) throw bad('fieldValue must be an array of existing optionValues');
      return [...new Set(v as number[])];
    }
    case 'SINGLE_USER':
      if (!isInt(v) || !lk.users.has(v)) throw bad('fieldValue must be an existing userId'); return v;
    case 'MULTIPLE_USER':
      if (!Array.isArray(v) || !v.every((x) => isInt(x) && lk.users.has(x))) throw bad('fieldValue must be an array of existing userIds');
      return [...new Set(v as number[])];
    case 'RATING': {
      const max = RATING_MAX[f.ratingScale ?? 'FIVE'] ?? 5;
      if (!isInt(v) || v < 1 || v > max) throw bad(`fieldValue must be an integer between 1 and ${max}`); return v;
    }
    default:
      throw badRequest(`Fields of type ${f.type} cannot be set through fields`, path);
  }
}

/**
 * Resolve request `fields` entries to validated rows. Unknown fieldId -> 404; a field of another
 * object type -> 400. A null/absent fieldValue clears the value.
 */
export function resolveFieldInputs(lk: Lookups, objectType: FieldObjectType, input: FieldValueInput[] | undefined, pathPrefix = 'fields') {
  const out: Array<{ fieldId: number; value: unknown | null }> = [];
  (input ?? []).forEach((e, i) => {
    const f = lk.fields.get(e.fieldId);
    if (!f || f.native) throw notFound();
    if (f.objectType !== objectType) throw badRequest(`Field ${f.id} is not a ${objectType.toLowerCase()} field`, `${pathPrefix}.${i}.fieldId`);
    if (isNil(e.fieldValue)) { out.push({ fieldId: f.id, value: null }); return; }
    out.push({ fieldId: f.id, value: validateFieldValue(lk, f, e.fieldValue, `${pathPrefix}.${i}.fieldValue`) });
  });
  return out;
}

export async function writeFieldValues(db: DB, objectType: FieldObjectType, objectId: number, rows: Array<{ fieldId: number; value: unknown | null }>) {
  for (const r of rows) {
    await db.delete(schema.fieldValues).where(and(eq(schema.fieldValues.objectType, objectType), eq(schema.fieldValues.objectId, objectId), eq(schema.fieldValues.fieldId, r.fieldId)));
    if (r.value !== null) await db.insert(schema.fieldValues).values({ objectType, objectId, fieldId: r.fieldId, value: r.value as any });
  }
}

export async function deleteFieldValuesOf(db: DB, objectType: FieldObjectType, objectId: number) {
  await db.delete(schema.fieldValues).where(and(eq(schema.fieldValues.objectType, objectType), eq(schema.fieldValues.objectId, objectId)));
}
