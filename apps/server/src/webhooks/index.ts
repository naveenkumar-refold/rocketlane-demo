import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { notAuthorized } from '../lib/errors.js';
import { sessionAuth } from '../app-api/session.js';
import { dispatch } from './deliver.js';
import { mountDevRoutes, mountRoutes } from './routes.js';
import { getFaults } from './settings.js';

export { deliveryOptions } from './deliver.js';

/**
 * Fault injection for /api/1.0/* only (latency, error rate, 429/500/503). Register on the
 * root instance before the public API: `app.addHook('onRequest', faultHook(app))`.
 */
export function faultHook(app: FastifyInstance) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/1.0/')) return;
    const f = await getFaults(app.db);
    if (f.pathPattern && !new RegExp(f.pathPattern).test(path)) return;
    const delay = f.latencyMs + (f.latencyJitterMs ? Math.random() * f.latencyJitterMs : 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    if (f.errorRate > 0 && Math.random() < f.errorRate) {
      if (f.errorStatus === 429) {
        reply.header('Retry-After', '1').code(429).send({ errors: [{ errorCode: 'TOO_MANY_REQUESTS', errorMessage: 'Too Many Requests: Rate limit exceeded' }] });
      } else if (f.errorStatus === 503) {
        reply.code(503).send({ errors: [{ errorCode: 'SERVER_ERROR', errorMessage: 'Service Unavailable: The service is temporarily unavailable.' }] });
      } else {
        reply.code(500).send({ errors: [{ errorCode: 'SERVER_ERROR', errorMessage: 'Server Error: Something went wrong on our end. Could not perform the requested action.' }] });
      }
      return reply;
    }
  };
}

/**
 * Webhook automations + dispatcher: subscribes to the bus, matches automations
 * (trigger + filter), POSTs the Part 4 envelope, records webhook_deliveries.
 * Also mounts /__admin/* (x-admin-token) and /app/{webhooks,automations,deliveries,dev}/* (session).
 */
export async function setupWebhooks(app: FastifyInstance): Promise<void> {
  app.bus.subscribe('webhooks', (evt) => dispatch(app, evt));

  await app.register(async (admin) => {
    admin.addHook('preHandler', async (req) => {
      if (req.headers['x-admin-token'] !== app.config.adminToken) throw notAuthorized();
    });
    mountRoutes(admin, app, {
      webhooks: '/__admin/webhooks', automations: '/__admin/automations', deliveries: '/__admin/deliveries',
      events: '/__admin/events', settings: '/__admin/settings', faults: '/__admin/faults', apiKeys: '/__admin/api-keys',
    });
  });

  await app.register(async (ui) => {
    ui.addHook('preHandler', sessionAuth(app));
    mountRoutes(ui, app, {
      webhooks: '/app/webhooks', automations: '/app/automations', deliveries: '/app/deliveries',
      events: '/app/dev/events', settings: '/app/dev/settings', faults: '/app/dev/faults', apiKeys: '/app/dev/api-keys',
    });
    mountDevRoutes(ui, app);
  });
}
