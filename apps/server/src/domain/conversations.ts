import { eq } from 'drizzle-orm';
import { schema, nextId, type DB } from '../db/client.js';
import type { ServiceContext } from './context.js';
import { nonEmpty } from './common.js';
import { mustTask } from './refs.js';

/** Task conversation messages (UI-only; the public API has no conversation resource, so no event). */
export async function listConversation(db: DB, taskId: number) {
  const rows = await db.select().from(schema.conversations).where(eq(schema.conversations.taskId, taskId));
  const users = new Map((await db.select().from(schema.users)).map((u) => [u.id, u]));
  return rows.sort((a, b) => a.createdAt - b.createdAt || a.id - b.id).map((m) => {
    const u = users.get(m.userId);
    return { id: m.id, body: m.body, private: m.private, createdAt: m.createdAt, author: { userId: m.userId, name: u ? `${u.firstName} ${u.lastName}`.trim() : 'Unknown' } };
  });
}

export async function addConversationMessage(ctx: ServiceContext, taskId: number, input: { body: string; private?: boolean }) {
  await mustTask(ctx.db, taskId);
  const body = nonEmpty(input.body, 'body').trim();
  const id = await nextId(ctx.db);
  await ctx.db.insert(schema.conversations).values({ id, taskId, userId: ctx.actor.user.userId, body, private: input.private ?? false, createdAt: Date.now() });
  return (await listConversation(ctx.db, taskId)).find((m) => m.id === id)!;
}
