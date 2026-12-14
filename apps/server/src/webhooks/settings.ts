import { eq } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { schema } from '../db/client.js';

export interface FaultConfig { latencyMs: number; latencyJitterMs: number; errorRate: number; errorStatus: 429 | 500 | 503; pathPattern?: string }
export const DEFAULT_FAULTS: FaultConfig = { latencyMs: 0, latencyJitterMs: 0, errorRate: 0, errorStatus: 500 };

export async function getSetting<T>(db: DB, key: string, fallback: T): Promise<T> {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, key) });
  return row ? (row.value as T) : fallback;
}

export async function putSetting(db: DB, key: string, value: unknown) {
  await db.insert(schema.settings).values({ key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

export const getFaults = async (db: DB): Promise<FaultConfig> => ({ ...DEFAULT_FAULTS, ...(await getSetting<Partial<FaultConfig>>(db, 'faults', {})) });
export const emitProjectPhaseEvents = (db: DB) => getSetting<boolean>(db, 'emitProjectPhaseEvents', false);
export const httpAllowlist = (db: DB) => getSetting<string[]>(db, 'webhookHttpAllowlist', []);
