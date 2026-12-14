/**
 * Reference implementation of the ExternalProvider HTTP contract (docs/external-provider-contract.md).
 * It serves POST /rpc/:method and POST /events by delegating to an in-process FakeJiraProvider that runs on
 * its OWN database (seeded identically to the Rocketlane mock, so object ids line up). It exists to prove the
 * contract end to end and as a starting point for a real implementation.
 *
 *   EXTERNAL_PROVIDER_SECRET=s3cret PORT=4100 npx tsx scripts/external-provider-reference.ts
 *   INTEGRATION_PROVIDER=external EXTERNAL_PROVIDER_URL=http://localhost:4100 EXTERNAL_PROVIDER_SECRET=s3cret npm run dev
 *
 * Limitation: this stand-in applies inbound Jira changes to its own database, not to the Rocketlane mock.
 * A real implementation would send them back with POST /integrations/external/callback.
 */
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { PROVIDER_METHODS } from '@rl/shared';
import { loadConfig } from '../apps/server/src/config.js';
import { openDatabase } from '../apps/server/src/db/client.js';
import { seedIfEmpty } from '../apps/server/src/db/seed/index.js';
import { EventBus } from '../apps/server/src/domain/bus.js';
import { RlError } from '../apps/server/src/lib/errors.js';
import { FakeJiraProvider } from '../apps/server/src/integrations/fake-jira/provider.js';
import { startRunner } from '../apps/server/src/integrations/fake-jira/jobs.js';

export interface ReferenceOptions { port?: number; secret: string; databaseUrl?: string; runner?: boolean }
export interface ReferenceServer { url: string; provider: FakeJiraProvider; close(): Promise<void> }

const METHODS = new Set<string>(PROVIDER_METHODS.filter((m) => m !== 'onRocketlaneEvent'));

export async function startReferenceServer(o: ReferenceOptions): Promise<ReferenceServer> {
  const config = loadConfig({ databaseUrl: o.databaseUrl ?? ':memory:', integrationProvider: 'fake' });
  const { db } = await openDatabase(config.databaseUrl, config.databaseAuthToken);
  await seedIfEmpty(db);
  const bus = new EventBus(db, (m, e) => console.error(m, e));
  const provider = new FakeJiraProvider(db, { bus, config });
  const stopRunner = o.runner ? startRunner(provider.syncEnv) : () => {};

  const send = (res: http.ServerResponse, status: number, body: unknown, reqId?: string) => {
    res.writeHead(status, { 'content-type': 'application/json', ...(reqId ? { 'x-request-id': reqId } : {}) });
    res.end(JSON.stringify(body));
  };
  const fail = (res: http.ServerResponse, e: any, reqId?: string) => {
    if (e instanceof RlError) return send(res, e.statusCode, e.toBody(), reqId);
    console.error(e);
    send(res, 500, { errors: [{ errorCode: 'SERVER_ERROR', errorMessage: String(e?.message ?? e) }] }, reqId);
  };

  const server = http.createServer(async (req, res) => {
    const reqId = String(req.headers['x-request-id'] ?? '');
    try {
      const given = Buffer.from(String(req.headers.authorization ?? '')), want = Buffer.from(`Bearer ${o.secret}`);
      if (given.length !== want.length || !timingSafeEqual(given, want)) {
        return send(res, 401, { errors: [{ errorCode: 'NOT_AUTHORIZED', errorMessage: 'Not Authorized: User not authorized' }] }, reqId);
      }
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body: any = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { errors: [{ errorCode: 'BAD_REQUEST', errorMessage: 'Bad Request: invalid JSON' }] }, reqId); }

      if (req.method === 'POST' && req.url === '/events') {
        await provider.onRocketlaneEvent(body);
        return send(res, 202, { ok: true }, reqId);
      }
      const m = req.method === 'POST' ? /^\/rpc\/([A-Za-z]+)$/.exec(req.url ?? '') : null;
      if (!m || !METHODS.has(m[1]!)) return send(res, 404, { errors: [{ errorCode: 'NOT_FOUND', errorMessage: 'Not Found: Resource not found for given ID' }] }, reqId);
      if (body.args !== undefined && !Array.isArray(body.args)) return send(res, 400, { errors: [{ errorCode: 'BAD_REQUEST', errorMessage: 'Bad Request: args must be an array', field: 'args' }] }, reqId);
      const result = await (provider as any)[m[1]!](...(body.args ?? []));
      send(res, 200, { result: result === undefined ? null : result }, reqId);
    } catch (e) { fail(res, e, reqId); }
  });
  await new Promise<void>((r) => server.listen(o.port ?? 0, '127.0.0.1', r));
  const port = (server.address() as any).port as number;
  return {
    url: `http://127.0.0.1:${port}`, provider,
    close: async () => { stopRunner(); await bus.drain(); await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }); },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const secret = process.env.EXTERNAL_PROVIDER_SECRET;
  if (!secret) { console.error('Set EXTERNAL_PROVIDER_SECRET'); process.exit(1); }
  const s = await startReferenceServer({ port: Number(process.env.PORT ?? 4100), secret, databaseUrl: process.env.DATABASE_URL, runner: true });
  console.log(`External provider reference on ${s.url}`);
}
