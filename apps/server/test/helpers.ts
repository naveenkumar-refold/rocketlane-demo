import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { DEV_API_KEY } from '../src/db/seed/index.js';
import { buildAjv, rewriteRefs, relaxFieldValue } from '../src/api/validation.js';
import { deref } from '../src/lib/openapi.js';

export { DEV_API_KEY };

/** A fresh app on an in-memory database, seeded. */
export async function testApp(): Promise<FastifyInstance> {
  process.env.NODE_ENV = 'test';
  const app = await buildApp({ databaseUrl: ':memory:', seedOnEmpty: true });
  await app.ready();
  return app;
}

export const auth = { 'api-key': DEV_API_KEY };

export interface Res { status: number; body: any; headers: Record<string, any> }

/** Thin wrapper over inject: `call(app, 'GET', '/tasks', { query, body })` (path is relative to /api/1.0). */
export async function call(app: FastifyInstance, method: string, path: string, o: { query?: Record<string, any>; body?: unknown; headers?: Record<string, string> } = {}): Promise<Res> {
  const qs = o.query ? '?' + new URLSearchParams(Object.entries(o.query).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, String(x)]) : [[k, String(v)]]))).toString() : '';
  const r = await app.inject({
    method: method as any, url: `/api/1.0${path}${qs}`, headers: { ...auth, ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers },
    payload: o.body !== undefined ? JSON.stringify(o.body) : undefined,
  });
  let body: any = undefined;
  if (r.body) { try { body = JSON.parse(r.body); } catch { body = r.body; } }
  return { status: r.statusCode, body, headers: r.headers };
}

/**
 * Response-schema validator built from the spec. Compromises, recorded in DECISIONS:
 *  - `fieldValue` is typed `string` in some response schemas although values are numbers, booleans and arrays; any type is accepted.
 *  - OpenAPI 3.0 `nullable` is honoured by Ajv; the mock omits absent values instead of sending null.
 */
export function responseValidator(app: FastifyInstance) {
  const ajv = buildAjv(app.spec.spec);
  const cache = new Map<string, ReturnType<typeof ajv.compile>>();
  const relax = relaxFieldValue;
  return (operationId: string, status: number, body: unknown) => {
    const key = `${operationId}:${status}`;
    let v = cache.get(key);
    if (!v) {
      const op = app.spec.operations.find((o) => o.operationId === operationId)!;
      const resp = deref(app.spec.spec, op.op.responses[String(status)]);
      const schema = resp?.content?.['application/json']?.schema;
      if (!schema) throw new Error(`no response schema for ${operationId} ${status}`);
      v = ajv.compile(relax(rewriteRefs(deref(app.spec.spec, schema))));
      cache.set(key, v);
    }
    const ok = v(body);
    return { ok, errors: ok ? [] : v.errors };
  };
}
