import { eq } from 'drizzle-orm';
import type { UserRef } from '@rl/shared';
import { schema, type DB } from '../db/client.js';

export async function userRef(db: DB, userId: number): Promise<UserRef | null> {
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  return u ? { emailId: u.email, userId: u.id, firstName: u.firstName, lastName: u.lastName } : null;
}
