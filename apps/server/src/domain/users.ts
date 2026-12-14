import type { DB } from '../db/client.js';
import { notFound } from '../lib/errors.js';
import { materializeUsers } from './serialize.js';

/** Users are read-only through the API (seeded). */
export async function getUser(db: DB, id: number) {
  const u = (await materializeUsers(db, [id]))[0];
  if (!u) throw notFound();
  return u;
}
export { materializeUsers as listUsers };
