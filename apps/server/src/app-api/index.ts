import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '../db/client.js';
import { userRef } from '../lib/users.js';
import { notAuthorized } from '../lib/errors.js';
import { randomUUID } from 'node:crypto';

/**
 * Internal API for the SPA: /app/*. Cookie session as a seeded user (auto-login as the
 * workspace admin in the mock). Stage 3 adds routes per screen; stage 4 adds /app/jira/*.
 * Every write must go through domain services (never write tables directly here).
 */
export async function appApi(app: FastifyInstance) {
  app.addHook('preHandler', async (req, reply) => {
    if (req.url.startsWith('/app/session')) return;
    let token = req.cookies['rl_session'];
    let session = token ? await app.db.query.sessions.findFirst({ where: eq(schema.sessions.token, token) }) : undefined;
    if (!session) {
      // Mock convenience: auto-login as the first team member (the seeded admin).
      const admin = await app.db.query.users.findFirst({ where: eq(schema.users.type, 'TEAM_MEMBER') });
      if (!admin) throw notAuthorized();
      token = randomUUID();
      await app.db.insert(schema.sessions).values({ token, userId: admin.id, createdAt: Date.now() });
      session = { token, userId: admin.id, createdAt: Date.now() };
      reply.setCookie('rl_session', token, { path: '/', httpOnly: true, sameSite: 'lax' });
    }
    const user = await userRef(app.db, session.userId);
    if (!user) throw notAuthorized();
    req.user = user;
  });

  app.get('/app/me', async (req) => req.user);
}
