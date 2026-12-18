import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { loadConfig, type Config } from './config.js';
import { openDatabase } from './db/client.js';
import { seedIfEmpty } from './db/seed/index.js';
import { EventBus } from './domain/bus.js';
import { loadSpec } from './lib/openapi.js';
import { RlError, serverError, badRequest } from './lib/errors.js';
import { publicApi } from './api/index.js';
import { appApi } from './app-api/index.js';
import { adminApi } from './admin/index.js';
import { setupWebhooks, faultHook } from './webhooks/index.js';
import { refoldPlugin } from './refold/index.js';
import { createProvider, setupIntegrations } from './integrations/index.js';
import { rlAppDevRoutes } from './rl-app/dev-route.js';

export async function buildApp(overrides: Partial<Config> = {}): Promise<FastifyInstance> {
  const config = loadConfig(overrides);
  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : { level: process.env.LOG_LEVEL ?? 'info' },
    genReqId: () => randomUUID(),
    ajv: { customOptions: { coerceTypes: 'array', removeAdditional: false, allErrors: false } },
  });

  const { db } = await openDatabase(config.databaseUrl, config.databaseAuthToken);
  if (config.seedOnEmpty) await seedIfEmpty(db);

  app.decorate('config', config);
  app.decorate('db', db);
  app.decorate('bus', new EventBus(db, (m, e) => app.log.error({ err: e }, m)));
  app.decorate('spec', loadSpec(config.openapiPath));
  app.decorate('provider', createProvider(app));

  await app.register(cookie);

  // X-Request-Id on every response (API ref Part 1).
  app.addHook('onSend', async (req, reply) => { reply.header('X-Request-Id', req.id); });

  // Every error uses the Rocketlane envelope.
  app.setErrorHandler((err: any, req, reply) => {
    let e: RlError;
    if (err instanceof RlError) e = err;
    else if (err.validation) {
      const v = err.validation[0];
      const field = (v?.instancePath || '').replace(/^\//, '').replace(/\//g, '.') || v?.params?.missingProperty;
      e = badRequest(err.message, field || undefined);
    } else if (err.statusCode === 400 || err.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' || err.code === 'FST_ERR_CTP_EMPTY_JSON_BODY') {
      e = badRequest(err.message);
    } else {
      req.log.error(err);
      e = serverError();
    }
    reply.code(e.statusCode).send(e.toBody());
  });

  app.addHook('onRequest', faultHook(app));
  await app.register(publicApi);
  await app.register(appApi);
  await app.register(adminApi);
  await app.register(refoldPlugin);
  // Local harness for the Rocketlane app's jiraApi action (rocketlane-app/): same code path as the app, never in production.
  if (process.env.NODE_ENV !== 'production') await app.register(rlAppDevRoutes);
  await setupWebhooks(app);
  await setupIntegrations(app);

  app.get('/healthz', async () => ({ ok: true }));

  // Serve the built SPA in production; Vite serves it in dev.
  if (fs.existsSync(config.webDistPath)) {
    await app.register(fastifyStatic, { root: config.webDistPath, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/app/') || req.url.startsWith('/__admin/') || req.url.startsWith('/__refold/')) {
        return reply.code(404).send({ errors: [{ errorCode: 'NOT_FOUND', errorMessage: 'Not Found: Resource not found for given ID' }] });
      }
      return reply.sendFile('index.html');
    });
  }
  return app;
}
