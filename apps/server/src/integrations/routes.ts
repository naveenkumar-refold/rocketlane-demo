import type { FastifyInstance } from 'fastify';
import { PROVIDER_METHODS } from '@rl/shared';
import { badRequest, notFound } from '../lib/errors.js';
import { sessionAuth } from '../app-api/session.js';

const RPC_METHODS = new Set<string>(PROVIDER_METHODS.filter((m) => m !== 'onRocketlaneEvent'));

/** Internal UI routes for the provider: POST /app/jira/rpc/:method with { args: [...] } -> { result }. */
export async function registerIntegrationRoutes(app: FastifyInstance) {
  app.post<{ Params: { method: string }; Body: { args?: unknown[] } | null }>(
    '/app/jira/rpc/:method',
    { preHandler: sessionAuth(app) },
    async (req) => {
      const { method } = req.params;
      if (!RPC_METHODS.has(method)) throw notFound();
      const args = req.body?.args ?? [];
      if (!Array.isArray(args)) throw badRequest('args must be an array', 'args');
      const result = await (app.provider as any)[method](...args);
      return { result: result === undefined ? null : result };
    },
  );
}
