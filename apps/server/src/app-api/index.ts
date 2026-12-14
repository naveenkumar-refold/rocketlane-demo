import type { FastifyInstance } from 'fastify';
import { sessionAuth } from './session.js';

/**
 * Internal API for the SPA: /app/*. Stage 3 adds routes per screen (one file per area,
 * registered here). Every write must go through domain services with uiContext(app, req).
 * Jira routes live in src/integrations/routes.ts and use sessionAuth too.
 */
export async function appApi(app: FastifyInstance) {
  app.addHook('preHandler', sessionAuth(app));
  app.get('/app/me', async (req) => req.user);
}
