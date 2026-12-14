import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '../db/client.js';

export async function meRoutes(app: FastifyInstance) {
  app.get('/app/me', async (req) => {
    const u = await app.db.query.users.findFirst({ where: eq(schema.users.id, req.user!.userId) });
    return { ...req.user, email: req.user!.emailId, type: u?.type };
  });
}
