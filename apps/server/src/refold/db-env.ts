import { eq } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import type { RefoldEnv, RefoldStore } from './env.js';
import { refoldClient } from './jira-connection.js';
import { onceClient } from './request-cache.js';
import type { RefoldSettings } from './types.js';

/** A store over the `settings` table: each key is a row (`prefix` + key). */
export function settingsStore(db: DB, prefix = ''): RefoldStore & { delete(key: string): Promise<void> } {
  return {
    async get<T>(key: string) {
      const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, prefix + key) });
      return (row?.value as T | undefined) ?? null;
    },
    async set(key: string, value: unknown) {
      await db.insert(schema.settings).values({ key: prefix + key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
    },
    async delete(key: string) {
      await db.delete(schema.settings).where(eq(schema.settings.key, prefix + key));
    },
  };
}

/** The Fastify app's env: the stored Refold settings, a mock or live backend, and the `settings` table. */
export function envFromDb(db: DB, settings: RefoldSettings): RefoldEnv {
  // Reads shared within the request; this long-running server keeps its lookups in memory (lookupProject), not in the database.
  return { settings, client: onceClient(() => refoldClient(settings, db)), store: settingsStore(db) };
}
