import { sql } from 'drizzle-orm';
import { schema, truncateAll, nextId, type DB } from '../client.js';
import { hashKey } from '../../api/auth.js';
import { seedFakeJira } from '../../integrations/fake-jira/seed.js';

/** Default dev API key, documented in README so testers can call the API right away. */
export const DEV_API_KEY = 'rl-mock-dev-key';

/**
 * Seed entry point. Stage 1 replaces `seedFoundation` with the full Part 5 checklist,
 * split into modules (reference data, people, fields, templates, projects, financials).
 * Seeding must be deterministic (fixed dates and ids) so tests and screenshots are stable.
 */
export async function seed(db: DB): Promise<void> {
  await seedFoundation(db);
  await seedFakeJira(db);
}

async function seedFoundation(db: DB) {
  const now = Date.UTC(2026, 11, 14, 9, 0, 0);
  const companyId = await nextId(db);
  await db.insert(schema.companies).values({
    id: companyId, name: 'refold', isAccountCompany: true, createdAt: now, updatedAt: now,
  });
  const adminId = await nextId(db);
  await db.insert(schema.users).values({
    id: adminId, email: 'shrey.jariwala@refold.example', firstName: 'Shrey', lastName: 'Jariwala',
    type: 'TEAM_MEMBER', status: 'ACTIVE', companyId, capacityMinutes: 2400, avatarColor: '#F0616D',
    createdAt: now, updatedAt: now,
  });
  await db.insert(schema.apiKeys).values({
    id: await nextId(db), name: 'Default (mock)', keyHash: hashKey(DEV_API_KEY), keyPrefix: DEV_API_KEY.slice(0, 6),
    userId: adminId, createdAt: now,
  });
}

export async function isEmpty(db: DB): Promise<boolean> {
  const r = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM users`);
  return Number(r[0]?.n ?? 0) === 0;
}

export async function seedIfEmpty(db: DB) {
  if (await isEmpty(db)) await seed(db);
}

export async function resetAndSeed(db: DB) {
  await truncateAll(db);
  await seed(db);
}
