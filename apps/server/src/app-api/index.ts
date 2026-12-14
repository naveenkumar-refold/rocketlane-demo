import type { FastifyInstance } from 'fastify';
import { sessionAuth } from './session.js';
import { meRoutes } from './me.js';
import { lookupRoutes } from './lookups.js';
import { projectRoutes } from './projects.js';
import { phaseRoutes } from './phases.js';
import { taskRoutes } from './tasks.js';
import { templateRoutes } from './templates.js';
import { fieldRoutes } from './fields.js';
import { apiKeyRoutes } from './api-keys.js';

/**
 * Internal API for the SPA: /app/*, one file per area. Every write goes through domain services
 * with uiContext(app, req), so UI edits emit the same events as the public API.
 * Jira routes live in src/integrations/routes.ts and use sessionAuth too.
 */
export async function appApi(app: FastifyInstance) {
  app.addHook('preHandler', sessionAuth(app));
  for (const r of [meRoutes, lookupRoutes, projectRoutes, phaseRoutes, taskRoutes, templateRoutes, fieldRoutes, apiKeyRoutes]) await r(app);
}
