import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { userRef } from '../lib/users.js';
import type { UserRef } from '@rl/shared';

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** Resolve the `api-key` header to the key's user, or null. */
export async function authenticateApiKey(db: DB, key: string | undefined): Promise<UserRef | null> {
  if (!key) return null;
  const row = await db.query.apiKeys.findFirst({
    where: and(eq(schema.apiKeys.keyHash, hashKey(key)), isNull(schema.apiKeys.revokedAt)),
  });
  return row ? userRef(db, row.userId) : null;
}
