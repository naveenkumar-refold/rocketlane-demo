import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { schema } from '../db/client.js';
import { badRequest, notAuthorized, notFound } from '../lib/errors.js';
import type { FakeJiraProvider } from './fake-jira/provider.js';
import * as store from './fake-jira/store.js';
import { NoTransitionPath, JiraRejected } from './fake-jira/store.js';
import { syncNow } from './fake-jira/jobs.js';
import { connectionRow } from './fake-jira/env.js';
import { resetAndSeed } from '../db/seed/index.js';

/** Fake Jira simulation endpoints for the dev panel and E2E tests (header x-admin-token). Writes use source 'jira' so inbound sync picks them up. */
export async function registerAdminRoutes(app: FastifyInstance) {
  await app.register(async (scope) => {
    scope.addHook('preHandler', async (req) => {
      if (req.headers['x-admin-token'] !== app.config.adminToken) throw notAuthorized();
    });
    const provider = () => app.provider as FakeJiraProvider;
    const db = app.db;

    const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
      try { return await fn(); } catch (e: any) {
        if (e instanceof NoTransitionPath) throw badRequest(e.message, 'status');
        if (e instanceof JiraRejected) throw badRequest(e.message, e.fieldName);
        throw e;
      }
    };

    scope.get<{ Querystring: { space?: string } }>('/__admin/jira/items', async (req) => {
      const space = req.query.space;
      const rows = (await db.select().from(schema.fjWorkItems)).filter((r) => !space || r.spaceKey === space)
        .sort((a, b) => a.spaceKey.localeCompare(b.spaceKey) || store.keyNumber(a.key) - store.keyNumber(b.key));
      const items = await Promise.all(rows.map(async (r) => ({
        ...(await store.toSummary(db, r)), description: r.description, priority: r.priority, labels: r.labels ?? [], dueDate: r.dueDate, startDate: r.startDate,
        fields: r.fields ?? {}, created: r.created, updated: r.updated, resolved: r.resolved,
      })));
      return { items };
    });

    scope.post<{ Params: { key: string }; Body: { status?: string; summary?: string; assigneeEmail?: string | null; dueDate?: string | null; labels?: string[]; priority?: string | null; description?: string | null } }>(
      '/__admin/jira/items/:key', async (req) => {
        const key = req.params.key;
        if (!(await store.getWorkItem(db, key))) throw notFound();
        const b = req.body ?? {};
        return wrap(async () => {
          const { status, ...rest } = b;
          const patch: Record<string, unknown> = {};
          for (const k of ['summary', 'assigneeEmail', 'dueDate', 'labels', 'priority', 'description'] as const) if (k in rest) patch[k] = (rest as any)[k];
          if (Object.keys(patch).length) await store.updateWorkItem(db, key, patch as any, 'jira');
          if (status) await store.transitionWorkItem(db, key, status, 'jira');
          return store.toSummary(db, (await store.getWorkItem(db, key))!);
        });
      });

    scope.post<{ Body: { space: string; type: string; summary: string; labels?: string[]; parentKey?: string | null; status?: string; priority?: string; assigneeEmail?: string | null; dueDate?: string | null; description?: string | null; fields?: Record<string, unknown> } }>(
      '/__admin/jira/items', async (req) => {
        const b = req.body;
        if (!b?.space || !b.type || !b.summary) throw badRequest('space, type and summary are required');
        return wrap(async () => {
          const row = await store.createWorkItem(db, b.space, b.type, {
            summary: b.summary, labels: b.labels, parentKey: b.parentKey ?? null, status: b.status, priority: b.priority ?? undefined,
            assigneeEmail: b.assigneeEmail, dueDate: b.dueDate, description: b.description, fields: b.fields,
          }, 'jira');
          return store.toSummary(db, row);
        });
      });

    scope.post<{ Params: { key: string; name: string } }>('/__admin/jira/spaces/:key/work-types/:name/remove', async (req) => setRemoved(req.params.key, req.params.name, true));
    scope.post<{ Params: { key: string; name: string } }>('/__admin/jira/spaces/:key/work-types/:name/restore', async (req) => setRemoved(req.params.key, req.params.name, false));
    async function setRemoved(space: string, name: string, removed: boolean) {
      const r = await db.update(schema.fjWorkTypes).set({ removed }).where(and(eq(schema.fjWorkTypes.spaceKey, space), eq(schema.fjWorkTypes.name, name))).returning();
      if (!r.length) throw notFound();
      return { ok: true, space, workType: name, removed };
    }

    scope.post<{ Params: { key: string }; Body: { id?: string; name: string; type?: string; requiredOnCreate?: boolean; workType?: string; options?: string[]; readOnly?: boolean } }>(
      '/__admin/jira/spaces/:key/fields', async (req) => {
        const space = await store.getSpace(db, req.params.key);
        if (!space) throw notFound();
        const b = req.body;
        if (!b?.name) throw badRequest('name is required', 'name');
        const existing = await db.select().from(schema.fjFields).where(eq(schema.fjFields.spaceKey, space.key));
        const id = b.id ?? `customfield_${10040 + new Set(existing.map((f) => f.fieldId)).size}`;
        const workType = b.workType ?? '*';
        await db.delete(schema.fjFields).where(and(eq(schema.fjFields.spaceKey, space.key), eq(schema.fjFields.workType, workType), eq(schema.fjFields.fieldId, id)));
        await db.insert(schema.fjFields).values({
          spaceKey: space.key, workType, fieldId: id, name: b.name, type: b.type ?? 'string', requiredOnCreate: !!b.requiredOnCreate, readOnly: !!b.readOnly, options: b.options ?? null,
        });
        return { ok: true, id, name: b.name, workType, requiredOnCreate: !!b.requiredOnCreate };
      });

    scope.post('/__admin/jira/sync-now', async () => {
      const r = await syncNow(provider().syncEnv);
      await app.bus.drain();
      return { ok: true, ...r };
    });

    /** Reset everything (Rocketlane data and fake Jira), connect, pick the setup, and for setup 1 save the default mapping. */
    scope.post<{ Params: { name: string } }>('/__admin/jira/preset/:name', async (req) => {
      const name = req.params.name;
      if (name !== 'setup1-mapped' && name !== 'setup2') throw notFound();
      await resetAndSeed(db);
      const p = provider();
      await p.completeConnect('safwaan-rl-jira');
      if (name === 'setup1-mapped') {
        await p.setSetup('single');
        await p.saveWorkspaceMapping(await p.defaultMapping('workspace', 'SCRUM'));
      } else await p.setSetup('per_project');
      return { ok: true, preset: name, connection: await p.getConnection() };
    });

    scope.post('/__admin/jira/token-error', async () => {
      const c = await connectionRow(db);
      if (!c) throw badRequest("Jira isn't connected");
      await db.update(schema.jiraConnections).set({ status: 'token_error' }).where(eq(schema.jiraConnections.id, c.id));
      return { ok: true, status: 'token_error' };
    });
  });
}
