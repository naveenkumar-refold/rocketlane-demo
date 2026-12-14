import type { FastifyInstance } from 'fastify';
import type { OperationDef } from '../lib/openapi.js';
import type { ServiceContext } from '../domain/context.js';

export interface HandlerArgs {
  params: Record<string, string>;
  query: Record<string, string | string[] | undefined>;
  body: any;
  ctx: ServiceContext;
  op: OperationDef;
  app: FastifyInstance;
}
/** Return the response body; `undefined` for 204 responses. Throw RlError for errors. */
export type ApiHandler = (a: HandlerArgs) => Promise<unknown>;

/**
 * Registry of public-API handlers keyed by OpenAPI operationId.
 * Operations without a handler respond 501 NOT_IMPLEMENTED.
 * Stage 1 fills this in, one module per resource (see ./resources/).
 */
export const handlers: Record<string, ApiHandler> = {};

export function registerHandlers(map: Record<string, ApiHandler>) {
  for (const [k, v] of Object.entries(map)) handlers[k] = v;
}
