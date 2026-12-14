import type { FastifyInstance } from 'fastify';
import { eq, isNull } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { schema, nextId } from '../db/client.js';
import { hashKey } from '../api/auth.js';
import { notFound } from '../lib/errors.js';
import { nonEmpty } from '../domain/common.js';
import { loadLookups } from '../domain/lookups.js';
import { body, fullName, pid } from './util.js';

export async function apiKeyRoutes(app: FastifyInstance) {
  app.get('/app/api-keys', async () => {
    const lk = await loadLookups(app.db);
    const rows = await app.db.select().from(schema.apiKeys).where(isNull(schema.apiKeys.revokedAt));
    return { data: rows.sort((a, b) => b.createdAt - a.createdAt).map((k) => ({ id: k.id, name: k.name, prefix: k.keyPrefix, createdAt: k.createdAt, createdBy: fullName(lk.users.get(k.userId)) })) };
  });
  /** The plaintext key is returned once, here; only its hash is stored. */
  app.post('/app/api-keys', async (req) => {
    const name = nonEmpty(body(req).name, 'name').trim();
    const key = `rl-${randomBytes(24).toString('hex')}`;
    const id = await nextId(app.db);
    await app.db.insert(schema.apiKeys).values({ id, name, keyHash: hashKey(key), keyPrefix: key.slice(0, 7), userId: req.user!.userId, createdAt: Date.now() });
    return { id, name, key, prefix: key.slice(0, 7) };
  });
  app.delete('/app/api-keys/:id', async (req, reply) => {
    const id = pid(req);
    const row = await app.db.query.apiKeys.findFirst({ where: eq(schema.apiKeys.id, id) });
    if (!row) throw notFound();
    await app.db.update(schema.apiKeys).set({ revokedAt: Date.now() }).where(eq(schema.apiKeys.id, id));
    reply.code(204).send();
  });
}
