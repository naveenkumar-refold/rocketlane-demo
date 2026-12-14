import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '../../..');
export const SERVER_ROOT = path.resolve(here, '..');

export interface Config {
  port: number;
  host: string;
  databaseUrl: string;              // libsql URL: file:..., :memory:, or libsql://… (Turso, for Vercel later)
  databaseAuthToken?: string;
  openapiPath: string;
  publicBaseUrl: string;            // used to build pagination.nextPage
  adminToken: string;               // /__admin header x-admin-token
  integrationProvider: 'fake' | 'external';
  externalProviderUrl?: string;
  externalProviderSecret?: string;
  externalProviderTimeoutMs: number;
  webDistPath: string;
  seedOnEmpty: boolean;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const port = Number(process.env.PORT ?? 4000);
  return {
    port,
    host: process.env.HOST ?? '0.0.0.0',
    databaseUrl: process.env.DATABASE_URL ?? `file:${path.join(SERVER_ROOT, 'data', 'rocketlane.db')}`,
    databaseAuthToken: process.env.DATABASE_AUTH_TOKEN,
    // The spec lives in the gitignored reference/ folder; see DECISIONS / README.
    openapiPath: process.env.OPENAPI_PATH ?? path.join(REPO_ROOT, 'reference', 'rocketlane-openapi.json'),
    publicBaseUrl: process.env.PUBLIC_BASE_URL ?? `http://localhost:${port}/api`,
    adminToken: process.env.ADMIN_TOKEN ?? 'dev-admin-token',
    integrationProvider: (process.env.INTEGRATION_PROVIDER as 'fake' | 'external') ?? 'fake',
    externalProviderUrl: process.env.EXTERNAL_PROVIDER_URL,
    externalProviderSecret: process.env.EXTERNAL_PROVIDER_SECRET,
    externalProviderTimeoutMs: Number(process.env.EXTERNAL_PROVIDER_TIMEOUT_MS ?? 15000),
    webDistPath: process.env.WEB_DIST_PATH ?? path.join(REPO_ROOT, 'apps', 'web', 'dist'),
    seedOnEmpty: process.env.SEED_ON_EMPTY !== 'false',
    ...overrides,
  };
}
