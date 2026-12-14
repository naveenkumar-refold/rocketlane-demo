import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { DEV_API_KEY } from '../src/db/seed/index.js';

export { DEV_API_KEY };

/** A fresh app on an in-memory database, seeded. */
export async function testApp(): Promise<FastifyInstance> {
  process.env.NODE_ENV = 'test';
  const app = await buildApp({ databaseUrl: ':memory:', seedOnEmpty: true });
  await app.ready();
  return app;
}

export const auth = { 'api-key': DEV_API_KEY };
