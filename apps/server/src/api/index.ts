import type { FastifyInstance } from 'fastify';
import { badRequest, notAuthorized, notImplemented } from '../lib/errors.js';
import { authenticateApiKey } from './auth.js';
import { handlers, listOps } from './handlers.js';
import { RequestValidator } from './validation.js';
import { actorOf } from '../domain/context.js';
import './resources/index.js';

/** Public Rocketlane API: /api/1.0/* — one route per OpenAPI operation (79). */
export async function publicApi(app: FastifyInstance) {
  const validator = new RequestValidator(app.spec);

  // Tolerate empty JSON bodies (action endpoints, DELETE); malformed JSON is a 400.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = String(body ?? '');
    if (text.trim() === '') return done(null, undefined);
    try { done(null, JSON.parse(text)); } catch { done(badRequest('Request body is not valid JSON') as any); }
  });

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
        const query = (req.query ?? {}) as Record<string, any>;
        const parsed = validator.validate(op.operationId, req.params as Record<string, string>, query, req.body, { skipFilters: !!query.pageToken });
        if (!listOps.has(op.operationId) && parsed.undeclared.length) {
          throw badRequest(`Unknown query parameter '${parsed.undeclared[0]}'`, parsed.undeclared[0]);
        }
        const ctx = { db: app.db, bus: app.bus, config: app.config, actor: actorOf(user, 'api') };
        const body = await handler({
          params: req.params as Record<string, string>, query, body: req.body, ctx, op, app, parsed, validator,
        });
        reply.code(op.successStatus);
        if (op.successStatus === 204 || body === undefined) return reply.send();
        return body;
      },
    });
  }
}
