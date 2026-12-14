import type { FastifyInstance } from 'fastify';
import type { IntegrationProvider } from '@rl/shared';
import { PROVIDER_METHODS } from '@rl/shared';
import { notImplemented } from '../lib/errors.js';
import { FakeJiraProvider } from './fake-jira/provider.js';
import { registerIntegrationRoutes } from './routes.js';
import { registerAdminRoutes } from './admin-routes.js';
import { startRunner } from './fake-jira/jobs.js';

/**
 * Picks the IntegrationProvider (config.integrationProvider) and subscribes it to the bus.
 * Stage 4 adds FakeJiraProvider; stage 5 adds ExternalProvider.
 */
export function createProvider(app: FastifyInstance): IntegrationProvider {
  if (app.config.integrationProvider === 'fake') return new FakeJiraProvider(app.db, { bus: app.bus, config: app.config });
  const stub: any = { kind: app.config.integrationProvider };
  for (const m of PROVIDER_METHODS) stub[m] = async () => { throw notImplemented(`provider.${m}`); };
  stub.onRocketlaneEvent = async () => {};
  return stub as IntegrationProvider;
}

export async function setupIntegrations(app: FastifyInstance) {
  await registerIntegrationRoutes(app);
  app.bus.subscribe('integration', (evt) => app.provider.onRocketlaneEvent(evt));
  if (app.provider.kind === 'fake') {
    await registerAdminRoutes(app);
    // The background runner (jobs + inbound changes) stays off in tests, which call runPendingJobs() / processJiraChanges() themselves.
    if (process.env.NODE_ENV !== 'test' || process.env.JIRA_SYNC_AUTORUN === 'true') {
      const stop = startRunner((app.provider as FakeJiraProvider).syncEnv);
      app.addHook('onClose', async () => stop());
    }
  }
}
