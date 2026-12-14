import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { schema } from '../db/client.js';
import { userRef } from '../lib/users.js';
import { notAuthorized } from '../lib/errors.js';
import { actorOf, type ServiceContext } from '../domain/context.js';

/**
 * Cookie-session auth for the SPA's internal routes. Mock convenience: with no valid
 * session, auto-login as the first TEAM_MEMBER (the seeded workspace admin).
 * Use as a preHandler on any /app/* route, in any plugin.
 */
export function sessionAuth(app: FastifyInstance) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    let token = req.cookies['rl_session'];
    let session = token ? await app.db.query.sessions.findFirst({ where: eq(schema.sessions.token, token) }) : undefined;
    if (!session) {
      const admin = await app.db.query.users.findFirst({ where: eq(schema.users.type, 'TEAM_MEMBER') });
      if (!admin) throw notAuthorized();
      token = randomUUID();
      session = { token, userId: admin.id, createdAt: Date.now() };
      await app.db.insert(schema.sessions).values(session);
      reply.setCookie('rl_session', token, { path: '/', httpOnly: true, sameSite: 'lax' });
    }
    const user = await userRef(app.db, session.userId);
    if (!user) throw notAuthorized();
    req.user = user;
  };
}

/** Service context for a UI request (actor source 'ui'). */
export function uiContext(app: FastifyInstance, req: FastifyRequest): ServiceContext {
  return { db: app.db, bus: app.bus, config: app.config, actor: actorOf(req.user!, 'ui') };
}
