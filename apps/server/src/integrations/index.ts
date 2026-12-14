import type { FastifyInstance } from 'fastify';
import type { IntegrationProvider } from '@rl/shared';
import { ExternalProvider } from './external/provider.js';
import { registerExternalCallback } from './external/callback.js';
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
  const { externalProviderUrl: baseUrl, externalProviderSecret: secret } = app.config;
  if (!baseUrl || !secret) throw new Error('INTEGRATION_PROVIDER=external needs EXTERNAL_PROVIDER_URL and EXTERNAL_PROVIDER_SECRET');
  return new ExternalProvider({ baseUrl, secret, timeoutMs: app.config.externalProviderTimeoutMs, onError: (m, e) => app.log.error({ err: e }, m) });
}

export async function setupIntegrations(app: FastifyInstance) {
  await registerIntegrationRoutes(app);
  app.bus.subscribe('integration', (evt) => app.provider.onRocketlaneEvent(evt));
  if (app.provider.kind === 'external') await registerExternalCallback(app);
  if (app.provider.kind === 'fake') {
    await registerAdminRoutes(app);
    // The background runner (jobs + inbound changes) stays off in tests, which call runPendingJobs() / processJiraChanges() themselves.
    if (process.env.NODE_ENV !== 'test' || process.env.JIRA_SYNC_AUTORUN === 'true') {
      const stop = startRunner((app.provider as FakeJiraProvider).syncEnv);
      app.addHook('onClose', async () => stop());
    }
  }
}
