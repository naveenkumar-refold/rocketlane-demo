import type { FastifyInstance } from 'fastify';

/**
 * Webhook automations + dispatcher. Stage 2: subscribe to the bus, match automations
 * (trigger + filter), POST the Part 4 envelope, record webhook_deliveries.
 */
export async function setupWebhooks(_app: FastifyInstance): Promise<void> {}
