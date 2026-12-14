import type { FastifyInstance } from 'fastify';
import { notAuthorized, notImplemented } from '../lib/errors.js';
import { authenticateApiKey } from './auth.js';
import { handlers } from './handlers.js';
import { actorOf } from '../domain/context.js';
import './resources/index.js';

/** Public Rocketlane API: /api/1.0/* — one route per OpenAPI operation (79). */
export async function publicApi(app: FastifyInstance) {
  for (const op of app.spec.operations) {
    app.route({
      method: op.method,
      url: op.routePath,
      handler: async (req, reply) => {
        const user = await authenticateApiKey(app.db, req.headers['api-key'] as string | undefined);
        if (!user) throw notAuthorized();
        req.user = user;
        const handler = handlers[op.operationId];
        if (!handler) throw notImplemented(op.operationId);
        const ctx = { db: app.db, bus: app.bus, config: app.config, actor: actorOf(user, 'api') };
        const body = await handler({
          params: req.params as Record<string, string>,
          query: req.query as Record<string, string>,
          body: req.body,
          ctx, op, app,
        });
        reply.code(op.successStatus);
        if (op.successStatus === 204 || body === undefined) return reply.send();
        return body;
      },
    });
  }
}
