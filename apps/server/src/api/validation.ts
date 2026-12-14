/**
 * Request validation compiled from the OpenAPI spec at boot (Ajv, strict:false, ajv-formats):
 * path params (int64 >= 1), query params (declared schemas, with `$ref`s resolved) and JSON bodies.
 * Failures are 400 BAD_REQUEST with `field` set to the offending property (dot path).
 */
import AjvModule, { type ValidateFunction } from 'ajv';
import addFormatsModule from 'ajv-formats';
import type { LoadedSpec, OperationDef } from '../lib/openapi.js';
import { deref } from '../lib/openapi.js';
import { badRequest } from '../lib/errors.js';

const Ajv: typeof AjvModule = (AjvModule as any).default ?? AjvModule;
const addFormats: typeof addFormatsModule = (addFormatsModule as any).default ?? addFormatsModule;

const SPEC_KEY = 'rlspec';

/** Rewrite local `#/components/...` refs so a schema compiled on its own can resolve them. */
export function rewriteRefs<T>(node: T): T {
  if (Array.isArray(node)) return node.map(rewriteRefs) as any;
  if (node && typeof node === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(node as any)) {
      out[k] = k === '$ref' && typeof v === 'string' && v.startsWith('#/') ? SPEC_KEY + v : rewriteRefs(v);
    }
    return out;
  }
  return node;
}

/**
 * The spec types request `fieldValue` as `object` (and some response schemas as `string`), but custom field
 * values are strings, numbers, booleans and arrays (API reference Part 1). Accept any type there.
 */
export function relaxFieldValue<T>(node: T): T {
  if (Array.isArray(node)) return node.map(relaxFieldValue) as any;
  if (node && typeof node === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(node as any)) out[k] = k === 'fieldValue' ? {} : relaxFieldValue(v);
    return out;
  }
  return node;
}

export function buildAjv(spec: any, opts: { coerce?: boolean } = {}) {
  const ajv = new Ajv({ strict: false, allErrors: false, coerceTypes: opts.coerce ? 'array' : false, validateFormats: true, validateSchema: false });
  addFormats(ajv);
  for (const f of ['int32', 'int64', 'double', 'float']) ajv.addFormat(f, () => true);
  ajv.addSchema({ components: relaxFieldValue(rewriteRefs(spec.components ?? {})) }, SPEC_KEY);
  return ajv;
}

/** Required properties the mock deliberately relaxes (documented in DECISIONS). */
const REQUIRED_RELAXED: Record<string, string[]> = {
  'create-project': ['owner'],   // owner defaults to the caller (API reference, Projects)
};

export interface ParsedRequest {
  pathParams: Record<string, number>;
  /** Declared query params, coerced to their schema types. */
  query: Record<string, any>;
  /** Raw query as received (used for pagination snapshots). */
  rawQuery: Record<string, string | string[] | undefined>;
  /** Dotted query keys the operation does not declare (candidate custom-field filters). */
  undeclared: string[];
  includeFields: string[];
  includeAll: boolean;
}

interface Compiled {
  op: OperationDef;
  pathNames: string[];
  queryValidators: Map<string, { validate: ValidateFunction; isArray: boolean }>;
  body?: ValidateFunction;
  bodyRequired: boolean;
}

const jsonPointerToPath = (p: string) => p.split('/').filter(Boolean).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~')).join('.');

export class RequestValidator {
  private compiled = new Map<string, Compiled>();
  private queryAjv: ReturnType<typeof buildAjv>;
  constructor(private spec: LoadedSpec) {
    const bodyAjv = buildAjv(spec.spec);
    this.queryAjv = buildAjv(spec.spec, { coerce: true });
    for (const op of spec.operations) this.compiled.set(op.operationId, this.compile(op, bodyAjv));
  }

  private compile(op: OperationDef, bodyAjv: ReturnType<typeof buildAjv>): Compiled {
    const params = ((op.op.parameters ?? []) as any[]).map((p) => deref(this.spec.spec, p));
    const pathNames = params.filter((p) => p.in === 'path').map((p) => p.name as string);
    const queryValidators = new Map<string, { validate: ValidateFunction; isArray: boolean }>();
    for (const p of params.filter((x) => x.in === 'query')) {
      const schema = rewriteRefs(deref(this.spec.spec, p.schema) ?? {});
      const wrapper = { type: 'object', properties: { v: schema }, required: p.required ? ['v'] : [] };
      queryValidators.set(p.name, { validate: this.queryAjv.compile(wrapper), isArray: schema.type === 'array' });
    }
    let body: ValidateFunction | undefined;
    const rb = deref(this.spec.spec, op.op.requestBody);
    const bodySchema = rb?.content?.['application/json']?.schema;
    if (bodySchema) {
      let s = deref(this.spec.spec, bodySchema);
      const relaxed = REQUIRED_RELAXED[op.operationId];
      if (relaxed && Array.isArray(s.required)) s = { ...s, required: s.required.filter((r: string) => !relaxed.includes(r)) };
      body = bodyAjv.compile(relaxFieldValue(rewriteRefs(s)));
    }
    return { op, pathNames, queryValidators, body, bodyRequired: !!rb?.required };
  }

  /** Validate (and coerce) path, query and body. `skipQuery` is used when following a page token. */
  validate(operationId: string, params: Record<string, string>, query: Record<string, any>, body: unknown, opts: { skipFilters?: boolean } = {}): ParsedRequest {
    const c = this.compiled.get(operationId)!;
    const pathParams: Record<string, number> = {};
    for (const name of c.pathNames) {
      const raw = params[name];
      if (!/^\d+$/.test(String(raw)) || Number(raw) < 1 || !Number.isSafeInteger(Number(raw))) throw badRequest(`${name} must be an integer greater than or equal to 1`, name);
      pathParams[name] = Number(raw);
    }

    const out: Record<string, any> = {};
    const undeclared: string[] = [];
    for (const [name, v] of Object.entries(query ?? {})) {
      const decl = c.queryValidators.get(name);
      if (!decl) { if (name.includes('.')) undeclared.push(name); continue; }
      if (opts.skipFilters && name !== 'pageSize' && name !== 'pageToken') continue;
      let val: any = v;
      if (decl.isArray) val = (Array.isArray(v) ? v : [v]).flatMap((x) => String(x).split(',')).map((x) => x.trim()).filter((x) => x !== '');
      else if (Array.isArray(v)) val = v[v.length - 1];
      const wrap = { v: val };
      if (!decl.validate(wrap)) throw badRequest(`Invalid value for query parameter '${name}'`, name);
      out[name] = wrap.v;
    }
    if (!opts.skipFilters) {
      for (const [name, d] of c.queryValidators) {
        if (!(name in out) && !(name in (query ?? {})) && (d.validate as any).schema?.required?.length) {
          throw badRequest(`Query parameter '${name}' is required`, name);
        }
      }
    }

    if (c.body && !opts.skipFilters) {
      if (body === undefined || body === null) {
        if (c.bodyRequired) throw badRequest('Request body is required');
      } else {
        const probe = stripNulls(body);
        if (!c.body(probe)) {
          const e = c.body.errors![0];
          let path = jsonPointerToPath(e.instancePath);
          if (e.keyword === 'required') path = [path, (e.params as any).missingProperty].filter(Boolean).join('.');
          if (e.keyword === 'additionalProperties') path = [path, (e.params as any).additionalProperty].filter(Boolean).join('.');
          if (e.keyword === 'minimum' && path === 'minutes' && typeof (probe as any)?.minutes === 'number' && (probe as any).minutes < 0) throw badRequest('Minutes is negative', 'minutes');
          throw badRequest(`${path || 'body'} ${e.message ?? 'is invalid'}`, path || undefined);
        }
      }
    }
    return {
      pathParams, query: out, rawQuery: query ?? {}, undeclared,
      includeFields: (out.includeFields as string[]) ?? [], includeAll: out.includeAllFields === true,
    };
  }
}

/** Nulls mean "clear" in PUT bodies; validate as if the property were absent. */
function stripNulls(v: any): any {
  if (Array.isArray(v)) return v.map(stripNulls);
  if (v && typeof v === 'object') {
    const o: any = {};
    for (const [k, x] of Object.entries(v)) if (x !== null) o[k] = stripNulls(x);
    return o;
  }
  return v;
}
