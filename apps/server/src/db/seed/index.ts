import { sql } from 'drizzle-orm';
import { truncateAll, type DB } from '../client.js';
import { seedFakeJira } from '../../integrations/fake-jira/seed.js';
import { newRefs } from './helpers.js';
import { seedReference } from './reference.js';
import { seedPeople, DEV_API_KEY } from './people.js';
import { seedFields, seedUserCompanyFieldValues } from './fields.js';
import { seedTemplates } from './templates.js';
import { seedSampleProjects } from './sample-projects.js';
import { seedJiraProjects } from './jira-projects.js';
import { seedFinancials } from './financials.js';

export { DEV_API_KEY };

/**
 * Seed entry point. Deterministic (fixed dates, fixed insertion order, so ids are stable) and silent:
 * rows are written straight to the DB, so no domain events or webhooks fire.
 */
export async function seed(db: DB): Promise<void> {
  const refs = newRefs();
  await seedReference(db, refs);
  await seedPeople(db, refs);
  await seedFields(db, refs);
  await seedUserCompanyFieldValues(db, refs);
  await seedTemplates(db, refs);
  await seedSampleProjects(db, refs);
  await seedJiraProjects(db, refs);
  await seedFinancials(db);
  await seedFakeJira(db);
}

export async function isEmpty(db: DB): Promise<boolean> {
  const r = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM users`);
  return Number(r[0]?.n ?? 0) === 0;
}

/**
 * True when the database was seeded by an older stage of the mock (users exist but reference data such as
 * statuses doesn't). Such a database can't create projects or tasks, so it is rebuilt.
 */
export async function isIncomplete(db: DB): Promise<boolean> {
  const r = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM statuses`);
  return Number(r[0]?.n ?? 0) === 0;
}

export async function seedIfEmpty(db: DB) {
  if (await isEmpty(db)) { await seed(db); return; }
  if (await isIncomplete(db)) {
    console.warn('[seed] Database has no reference data (seeded by an older version); resetting and reseeding it.');
    await resetAndSeed(db);
  }
}

export async function resetAndSeed(db: DB) {
  await truncateAll(db);
  await seed(db);
}
