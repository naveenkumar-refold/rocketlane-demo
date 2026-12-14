/**
 * Generic list/search engine for every list operation.
 * Decision: objects are materialised as full API-shaped objects, then filtered, sorted and paged in memory.
 * The dataset is small by design, and this keeps filter semantics identical across resources.
 */
import { randomUUID } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { badRequest } from '../lib/errors.js';
import { isDate } from '../lib/dates.js';
import type { Config } from '../config.js';
import { shape, type Shape } from '../domain/serialize.js';
import type { ParsedRequest } from './validation.js';

export const PAGE_TOKEN_TTL_MS = 15 * 60 * 1000;
export type FilterKind = 'string' | 'number' | 'date' | 'timestamp' | 'boolean';
export interface FilterDef { path: string | ((o: any) => unknown); kind: FilterKind }

export interface ListConfig {
  /** Full API-shaped objects (before filtering). */
  materialize: (db: DB, parsed: ParsedRequest) => Promise<any[]>;
  shape: Shape;
  /** Filter field name (the part before the operator) -> accessor. */
  filters: Record<string, FilterDef>;
  /** sortBy value -> accessor (default: the same property name on the object). */
  sortKeys?: Record<string, string | ((o: any) => unknown)>;
  idKey: string;
  customFieldType?: 'project' | 'task' | 'company' | 'user';
  /** Objects flagged archived are hidden unless includeArchive.eq=true. */
  archiveKey?: string;
  /** Extra always-applied predicate (e.g. restrict phases to the projectId query param). */
  scope?: (o: any, parsed: ParsedRequest) => boolean;
}

const OPS = new Set(['eq', 'gt', 'lt', 'ge', 'le', 'cn', 'nc', 'oneOf', 'noneOf']);
const CF_OPS = new Set(['value', 'contains', 'notContains', 'greaterThan', 'lessThan', 'greaterThanEqual', 'lessThanEqual', 'isEmpty', 'isNotEmpty', 'isNot', 'isTrue', 'isFalse', 'oneOf', 'noneOf']);
const NO_VALUE_CF = new Set(['isEmpty', 'isNotEmpty', 'isTrue', 'isFalse']);

const get = (o: any, path: string | ((o: any) => unknown)) =>
  typeof path === 'function' ? path(o) : path.split('.').reduce((a: any, k) => (a == null ? undefined : a[k]), o);

function coerce(kind: FilterKind, v: string, param: string): string | number | boolean {
  switch (kind) {
    case 'number': { const n = Number(v); if (v.trim() === '' || Number.isNaN(n)) throw badRequest(`'${param}' must be a number`, param); return n; }
    case 'timestamp': { const n = Number(v); if (!Number.isInteger(n)) throw badRequest(`'${param}' must be an epoch-millisecond timestamp`, param); return n; }
    case 'date': if (!isDate(v)) throw badRequest(`'${param}' must be a date in YYYY-MM-DD format`, param); return v;
    case 'boolean': if (v !== 'true' && v !== 'false') throw badRequest(`'${param}' must be true or false`, param); return v === 'true';
    default: return v;
  }
}

type Pred = (o: any) => boolean;
const cmp = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0);

function buildPredicate(def: FilterDef, op: string, raw: string, param: string): Pred {
  const many = op === 'oneOf' || op === 'noneOf';
  const vals = many ? raw.split(',').map((s) => coerce(def.kind, s.trim(), param)) : [coerce(def.kind, raw, param)];
  const v = vals[0];
  const norm = (x: any) => (def.kind === 'number' || def.kind === 'timestamp' ? Number(x) : x);
  return (o) => {
    const val = get(o, def.path);
    const list = Array.isArray(val) ? val : val === undefined || val === null ? [] : [val];
    const some = (f: (x: any) => boolean) => list.some(f);
    switch (op) {
      case 'eq': return some((x) => norm(x) === v);
      case 'gt': return some((x) => cmp(norm(x), v) > 0);
      case 'lt': return some((x) => cmp(norm(x), v) < 0);
      case 'ge': return some((x) => cmp(norm(x), v) >= 0);
      case 'le': return some((x) => cmp(norm(x), v) <= 0);
      case 'cn': return some((x) => String(x).toLowerCase().includes(String(v).toLowerCase()));
      case 'nc': return !some((x) => String(x).toLowerCase().includes(String(v).toLowerCase()));
      case 'oneOf': return some((x) => vals.includes(norm(x)));
      case 'noneOf': return !some((x) => vals.includes(norm(x)));
    }
    return false;
  };
}

const isEmptyVal = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Custom-field filter `{type}.field.{fieldId}.{op}` over an object's `fields` array. */
function buildCustomPredicate(fieldId: number, op: string, raw: string | undefined, param: string): Pred {
  if (!NO_VALUE_CF.has(op) && (raw === undefined || raw === '')) throw badRequest(`'${param}' needs a value`, param);
  const num = (s: string) => { const n = Number(s); return Number.isNaN(n) ? s : n; };
  const cv = (x: unknown) => (typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x) ? Number(x) : x);
  const list = raw ? raw.split(',').map((s) => num(s.trim())) : [];
  return (o) => {
    const entry = (o.fields as any[] | undefined)?.find((f) => f.fieldId === fieldId);
    const val = entry?.fieldValue;
    const asArr = Array.isArray(val) ? val : isEmptyVal(val) ? [] : [val];
    const target = raw === undefined ? undefined : (/^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw === 'true' ? true : raw === 'false' ? false : raw);
    switch (op) {
      case 'value': return Array.isArray(val) ? val.includes(target as any) : val === target || String(val) === raw;
      case 'contains': return typeof val === 'string' ? val.toLowerCase().includes(String(raw).toLowerCase()) : asArr.some((x) => x === target);
      case 'notContains': return !(typeof val === 'string' ? val.toLowerCase().includes(String(raw).toLowerCase()) : asArr.some((x) => x === target));
      case 'greaterThan': return !isEmptyVal(val) && cmp(cv(val), target) > 0;
      case 'lessThan': return !isEmptyVal(val) && cmp(cv(val), target) < 0;
      case 'greaterThanEqual': return !isEmptyVal(val) && cmp(cv(val), target) >= 0;
      case 'lessThanEqual': return !isEmptyVal(val) && cmp(cv(val), target) <= 0;
      case 'isEmpty': return isEmptyVal(val);
      case 'isNotEmpty': return !isEmptyVal(val);
      case 'isNot': return !(Array.isArray(val) ? val.includes(target as any) : val === target);
      case 'isTrue': return val === true;
      case 'isFalse': return val === false || isEmptyVal(val);
      case 'oneOf': return asArr.some((x) => list.includes(x as any));
      case 'noneOf': return !asArr.some((x) => list.includes(x as any));
    }
    return false;
  };
}

export interface ListArgs {
  db: DB; config: Config; operationId: string; specPath: string;
  pathParams: Record<string, number>;
  parsed: ParsedRequest;
  /** Re-validate a stored snapshot (used when following a page token). */
  revalidate: (rawQuery: Record<string, any>) => ParsedRequest;
}

export async function runList(cfg: ListConfig, a: ListArgs) {
  const { db } = a;
  let parsed = a.parsed;
  let offset = 0;
  const tokenParam = parsed.query.pageToken as string | undefined;
  let snapshot = parsed.rawQuery;
  if (tokenParam) {
    const row = await db.query.pageTokens.findFirst({ where: eq(schema.pageTokens.token, tokenParam) });
    if (!row || row.operationId !== a.operationId || row.expiresAt < Date.now()) throw badRequest('Invalid or expired pageToken', 'pageToken');
    snapshot = row.query as Record<string, any>;
    offset = row.offset;
    parsed = a.revalidate(snapshot);
  }

  const { query } = parsed;
  const pageSize = Math.min(Number(query.pageSize ?? 100) || 100, 100);
  if (query.pageSize !== undefined && Number(query.pageSize) < 1) throw badRequest('pageSize must be at least 1', 'pageSize');
  const sortBy = query.sortBy as string | undefined;
  const sortOrder = (query.sortOrder as string | undefined) ?? 'DESC';
  const matchAny = query.match === 'any';

  // Filters: declared `field.op` params, plus custom-field filters.
  const preds: Pred[] = [];
  const bad = (n: string) => badRequest(`Unknown filter or operator '${n}'`, n);
  for (const name of Object.keys(query)) {
    if (name === 'includeArchive.eq') continue;
    const dot = name.lastIndexOf('.');
    if (dot < 0) continue;
    const field = name.slice(0, dot), op = name.slice(dot + 1);
    const def = cfg.filters[field];
    if (!def || !OPS.has(op)) {
      // declared in the spec but not mapped by the config: ignore quietly only for pagination/shaping params
      throw bad(name);
    }
    const raw = Array.isArray(query[name]) ? (query[name] as string[]).join(',') : String(query[name]);
    preds.push(buildPredicate(def, op, raw, name));
  }
  for (const name of parsed.undeclared) {
    const m = /^([a-z]+)\.field\.(\d+)\.([A-Za-z]+)$/.exec(name);
    if (!m || !cfg.customFieldType || m[1] !== cfg.customFieldType || !CF_OPS.has(m[3])) throw bad(name);
    const raw = snapshot[name];
    preds.push(buildCustomPredicate(Number(m[2]), m[3], raw === undefined ? undefined : String(Array.isArray(raw) ? raw[0] : raw), name));
  }

  const sortAcc = sortBy ? (cfg.sortKeys?.[sortBy] ?? sortBy) : undefined;
  const includeArchive = query['includeArchive.eq'] === true;

  let items = await cfg.materialize(db, parsed);
  items = items.filter((o) => {
    if (cfg.scope && !cfg.scope(o, parsed)) return false;
    if (cfg.archiveKey && !includeArchive && o[cfg.archiveKey] === true) return false;
    if (preds.length === 0) return true;
    return matchAny ? preds.some((p) => p(o)) : preds.every((p) => p(o));
  });

  const idOf = (o: any) => Number(o[cfg.idKey]);
  if (sortAcc) {
    const dir = sortOrder === 'ASC' ? 1 : -1;
    items.sort((x, y) => {
      let vx: any = get(x, sortAcc), vy: any = get(y, sortAcc);
      const nx = vx === undefined || vx === null, ny = vy === undefined || vy === null;
      if (nx || ny) return nx && ny ? idOf(x) - idOf(y) : nx ? 1 : -1;   // missing values sort last in both directions
      if (typeof vx === 'string') { vx = vx.toLowerCase(); vy = String(vy).toLowerCase(); }
      return cmp(vx, vy) * dir || idOf(x) - idOf(y);
    });
  } else items.sort((x, y) => idOf(x) - idOf(y));

  const total = items.length;
  const page = items.slice(offset, offset + pageSize);
  const hasMore = offset + pageSize < total;
  const pagination: Record<string, unknown> = { pageSize, hasMore, totalRecordCount: total };
  if (hasMore) {
    const token = randomUUID();
    await db.delete(schema.pageTokens).where(lt(schema.pageTokens.expiresAt, Date.now()));
    const snap: Record<string, any> = { ...snapshot }; delete snap.pageToken;
    await db.insert(schema.pageTokens).values({ token, operationId: a.operationId, query: snap, offset: offset + pageSize, expiresAt: Date.now() + PAGE_TOKEN_TTL_MS });
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(snap)) for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined) qs.append(k, String(x));
    qs.set('pageToken', token);
    pagination.nextPageToken = token;
    pagination.nextPage = `${a.config.publicBaseUrl}${a.specPath.replace(/\{([^}]+)\}/g, (_, n) => String(a.pathParams[n]))}?${qs.toString()}`;
  }
  return { data: page.map((o) => shape(o, cfg.shape, parsed.includeFields, parsed.includeAll)), pagination };
}
