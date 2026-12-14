import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { sql } from 'drizzle-orm';
import * as schema from './schema.js';
import { SERVER_ROOT } from '../config.js';

export type DB = LibSQLDatabase<typeof schema>;
export { schema };

export interface Database { db: DB; client: Client; }

export async function openDatabase(url: string, authToken?: string): Promise<Database> {
  if (url.startsWith('file:')) fs.mkdirSync(path.dirname(url.slice(5)), { recursive: true });
  const client = createClient({ url, authToken });
  if (url.startsWith('file:') || url === ':memory:') {
    await client.execute('PRAGMA foreign_keys = OFF');
    await client.execute('PRAGMA journal_mode = WAL').catch(() => undefined);
  }
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(SERVER_ROOT, 'drizzle') });
  // Global id sequence starts at 200 (ids look like the docs' examples).
  await db.run(sql`INSERT OR IGNORE INTO id_seq (id) VALUES (199)`);
  return { db, client };
}

/** Next id from the single global sequence shared by all tables. */
export async function nextId(db: DB): Promise<number> {
  const r = await db.run(sql`INSERT INTO id_seq DEFAULT VALUES`);
  return Number(r.lastInsertRowid);
}

/** Drop every row in every table (used by reset). */
export async function truncateAll(db: DB): Promise<void> {
  const rows = await db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'`,
  );
  for (const r of rows) await db.run(sql.raw(`DELETE FROM "${r.name}"`));
  await db.run(sql`DELETE FROM sqlite_sequence WHERE name = 'id_seq'`).catch(() => undefined);
  await db.run(sql`INSERT OR IGNORE INTO id_seq (id) VALUES (199)`);
}
