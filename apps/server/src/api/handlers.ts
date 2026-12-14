import type { FastifyInstance } from 'fastify';
import type { OperationDef } from '../lib/openapi.js';
import type { ServiceContext } from '../domain/context.js';
import type { ParsedRequest, RequestValidator } from './validation.js';
import { runList, type ListConfig } from './list.js';

export interface HandlerArgs {
  params: Record<string, string>;
  query: Record<string, string | string[] | undefined>;
  body: any;
  ctx: ServiceContext;
  op: OperationDef;
  app: FastifyInstance;
  /** Validated and coerced request (path ids as numbers, declared query params, includeFields). */
  parsed: ParsedRequest;
  validator: RequestValidator;
}
/** Return the response body; `undefined` for 204 responses. Throw RlError for errors. */
export type ApiHandler = (a: HandlerArgs) => Promise<unknown>;

/**
 * Registry of public-API handlers keyed by OpenAPI operationId.
 * Operations without a handler respond 501 NOT_IMPLEMENTED.
 */
export const handlers: Record<string, ApiHandler> = {};
/** List operations (filters/sort/paging are generic; see ./list.ts). Used to accept custom-field filters. */
export const listOps = new Set<string>();

export function registerHandlers(map: Record<string, ApiHandler>) {
  for (const [k, v] of Object.entries(map)) handlers[k] = v;
}

/** Register a list/search operation backed by the generic list engine. */
export function registerList(operationId: string, cfg: ListConfig) {
  listOps.add(operationId);
  handlers[operationId] = (a) => runList(cfg, {
    db: a.ctx.db, config: a.ctx.config, operationId, specPath: a.op.specPath, pathParams: a.parsed.pathParams, parsed: a.parsed,
    revalidate: (raw) => a.validator.validate(operationId, a.params, raw, undefined),
  });
}

/** Pick only the listed keys that are present on the body (null is kept: it means "clear"). */
export function pick(body: any, keys: string[]) {
  const out: Record<string, any> = {};
  for (const k of keys) if (body && body[k] !== undefined) out[k] = body[k];
  return out;
}
