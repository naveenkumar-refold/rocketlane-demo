import type { IntegrationProvider, UserRef } from '@rl/shared';
import type { DB } from './db/client.js';
import type { EventBus } from './domain/bus.js';
import type { Config } from './config.js';
import type { LoadedSpec } from './lib/openapi.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DB;
    bus: EventBus;
    config: Config;
    spec: LoadedSpec;
    provider: IntegrationProvider;
  }
  interface FastifyRequest {
    /** Set by public-API key auth or UI session auth. */
    user?: UserRef;
  }
}
