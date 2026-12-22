import type { FastifyInstance } from 'fastify';
import { badRequest } from '../lib/errors.js';
import { settingsStore } from '../refold/db-env.js';
import { onJiraConnectionChanged } from '../refold/jira-connection.js';
import { MockRefold } from '../refold/mock.js';
import { dbProjectFieldStore } from '../refold/project-work-item-db.js';
import { loadSettings } from '../refold/settings.js';
import { jiraApi } from './dispatch.js';
import { PARAMS } from './env.js';
import type { RliCore, RliKv } from './types.js';

/**
 * Local harness for the Rocketlane app (never in production): `POST /app/rl-app/invoke` `{ action: 'jiraApi', payload }` runs the
 * app's jiraApi with an installation made from this server's Refold settings (Configure Refold) and a kv backed by the `settings`
 * table (keys `rl-app:<key>`). Answers 200 with jiraApi's `{ status, body }`. Mock mode uses the in-process mock Refold.
 */
export async function rlAppDevRoutes(app: FastifyInstance) {
  app.post<{ Body: { action?: unknown; payload?: unknown } | undefined }>('/app/rl-app/invoke', async (req) => {
    if (req.body?.action !== 'jiraApi') throw badRequest('action must be "jiraApi"', 'action');
    const s = await loadSettings(app);
    const store = settingsStore(app.db, 'rl-app:');
    const kv: RliKv = {
      getAppValue: async (key) => { const value = await store.get<unknown>(key); return value == null ? null : { key, value }; },
      setAppValue: async ({ key, value, setIf }) => {
        const cur = await store.get<unknown>(key);
        if (setIf === 'not_exist' && cur != null) return { success: false };
        if (setIf === 'exist' && cur == null) return { success: false };
        await store.set(key, value);
        return { success: true };
      },
      deleteAppValue: (key) => store.delete(key),
    };
    const r: RliCore = {
      installationParams: {
        [PARAMS.apiKey]: { key: PARAMS.apiKey, value: s.apiKey },
        [PARAMS.baseUrl]: s.baseUrl,
        [PARAMS.project]: s.projectId || s.projectName,
        [PARAMS.linkedAccountId]: s.linkedAccountId,
      },
      logger: { log: (...a: unknown[]) => req.log.debug({ rlApp: a.map(String).join(' ') }) },
      kv,
    };
    const args = { payload: req.body.payload, context: { installation: { productAccountId: 'local' } } };
    return jiraApi(r, args, {
      mode: s.mode,
      ...(s.mode === 'mock' ? { client: () => new MockRefold(app) } : {}),
      onJiraChanged: () => onJiraConnectionChanged(app.db),
      projectFields: dbProjectFieldStore(app.db),
    });
  });
}
