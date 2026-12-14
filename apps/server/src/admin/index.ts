import type { FastifyInstance } from 'fastify';
import { notAuthorized } from '../lib/errors.js';
import { resetAndSeed } from '../db/seed/index.js';

/**
 * Private admin endpoints: /__admin/* (header x-admin-token). The public API has no
 * webhook endpoints, so integrations under test register webhooks here (API ref Part 5).
 * Stage 2 adds webhooks/automations/deliveries/events/faults; stage 4 adds Jira simulation.
 */
export async function adminApi(app: FastifyInstance) {
  app.addHook('preHandler', async (req) => {
    if (req.headers['x-admin-token'] !== app.config.adminToken) throw notAuthorized();
  });

  app.post('/__admin/reset', async () => {
    await resetAndSeed(app.db);
    return { ok: true };
  });
}
