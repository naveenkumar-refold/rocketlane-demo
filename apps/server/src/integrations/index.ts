import type { FastifyInstance } from 'fastify';
import type { IntegrationProvider } from '@rl/shared';
import { PROVIDER_METHODS } from '@rl/shared';
import { notImplemented } from '../lib/errors.js';
import { FakeJiraProvider } from './fake-jira/provider.js';
import { registerIntegrationRoutes } from './routes.js';

/**
 * Picks the IntegrationProvider (config.integrationProvider) and subscribes it to the bus.
 * Stage 4 adds FakeJiraProvider; stage 5 adds ExternalProvider.
 */
export function createProvider(app: FastifyInstance): IntegrationProvider {
  if (app.config.integrationProvider === 'fake') return new FakeJiraProvider(app.db);
  const stub: any = { kind: app.config.integrationProvider };
  for (const m of PROVIDER_METHODS) stub[m] = async () => { throw notImplemented(`provider.${m}`); };
  stub.onRocketlaneEvent = async () => {};
  return stub as IntegrationProvider;
}

export async function setupIntegrations(app: FastifyInstance) {
  await registerIntegrationRoutes(app);
  app.bus.subscribe('integration', (evt) => app.provider.onRocketlaneEvent(evt));
}
