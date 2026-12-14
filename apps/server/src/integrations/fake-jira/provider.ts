import { and, eq } from 'drizzle-orm';
import type {
  Connection, CreateDialogPrefill, CreateWorkItemForm, DomainEvent, IntegrationProvider, JiraField, JiraSite, JiraSpace,
  JiraStatus, JiraWorkItemSummary, LinkProjectOptions, LogPage, Mapping, MappingValidation, ObjectLinkState,
  ProjectLink, ProjectLinkPreview, RlObjectType, SetupMode, SpaceHierarchy, SyncLog,
} from '@rl/shared';
import { schema, nextId, type DB } from '../../db/client.js';
import { badRequest, notFound, notImplemented } from '../../lib/errors.js';
import { buildDefaultMapping } from './defaults.js';
import { listLogs, retryLog } from './logs.js';
import * as store from './store.js';
import { JIRA_PRIORITIES } from './seed.js';
import { validateMapping } from './validation.js';

export const INTEGRATION_ACCOUNT = 'safwaan@refold.example';

type ConnRow = typeof schema.jiraConnections.$inferSelect;
type MappingRow = typeof schema.jiraMappings.$inferSelect;

const toConnection = (r: ConnRow): Connection => ({
  id: r.id, site: r.site, accountEmail: r.accountEmail, status: r.status as Connection['status'], setup: (r.setup as SetupMode | null) ?? null,
  permissionsOk: r.status === 'connected', lastSuccessAt: r.lastSuccessAt, connectedAt: r.connectedAt,
});

const toMapping = (r: MappingRow): Mapping => ({
  id: r.id, scope: r.scope as Mapping['scope'], projectId: r.projectId, spaceKey: r.spaceKey,
  structure: r.structure as Mapping['structure'], direction: r.direction as Mapping['direction'],
  fieldMaps: r.fieldMaps as Mapping['fieldMaps'], valueMaps: r.valueMaps as Mapping['valueMaps'],
  rules: r.rules as Mapping['rules'], updatedAt: r.updatedAt,
});

/** In-process fake Jira plus the integration's own state. Sync engine / linking / object controls arrive in stage 4b. */
export class FakeJiraProvider implements IntegrationProvider {
  readonly kind = 'fake' as const;
  constructor(private db: DB) {}

  // ---------------------------------------------------------------- connection
  private async connRow(): Promise<ConnRow | undefined> {
    const rows = await this.db.select().from(schema.jiraConnections);
    return rows[0];
  }
  private async requireConn(): Promise<ConnRow> {
    const r = await this.connRow();
    if (!r) throw badRequest("Jira isn't connected");
    return r;
  }

  async getConnection(): Promise<Connection | null> {
    const r = await this.connRow();
    return r ? toConnection(r) : null;
  }

  async listSites(): Promise<JiraSite[]> {
    return (await this.db.select().from(schema.fjSites)).map((s) => ({ id: s.id, url: s.url }));
  }

  /**
   * Connects (or re-points) the single connection row. Connecting a site different from the stored one throws
   * badRequest unless `opts.confirm` is true.
   */
  async completeConnect(siteId: string, opts?: { confirm?: boolean }): Promise<Connection> {
    const confirmed = !!opts?.confirm;
    const id = siteId;
    const site = await this.db.query.fjSites.findFirst({ where: eq(schema.fjSites.id, id) });
    if (!site) throw badRequest(`Unknown Jira site ${id}`, 'siteId');
    const cur = await this.connRow();
    const now = Date.now();
    if (cur) {
      if (cur.site !== site.url && !confirmed) {
        throw badRequest('Connecting a different Jira site needs confirmation: existing links will no longer resolve. Retry with confirmation.', 'siteId');
      }
      await this.db.update(schema.jiraConnections)
        .set({ site: site.url, accountEmail: INTEGRATION_ACCOUNT, status: 'connected', lastSuccessAt: now })
        .where(eq(schema.jiraConnections.id, cur.id));
    } else {
      await this.db.insert(schema.jiraConnections).values({
        id: await nextId(this.db), provider: 'fake', site: site.url, accountEmail: INTEGRATION_ACCOUNT, status: 'connected',
        setup: null, lastSuccessAt: now, connectedAt: now,
      });
    }
    return toConnection((await this.connRow())!);
  }

  async reconnect(): Promise<Connection> {
    const cur = await this.requireConn();
    await this.db.update(schema.jiraConnections).set({ status: 'connected', lastSuccessAt: Date.now() }).where(eq(schema.jiraConnections.id, cur.id));
    return toConnection((await this.connRow())!);
  }

  /** Mappings and links are kept; sync pauses (4b checks the connection status). */
  async disconnect(): Promise<void> {
    const cur = await this.connRow();
    if (cur) await this.db.update(schema.jiraConnections).set({ status: 'disconnected' }).where(eq(schema.jiraConnections.id, cur.id));
  }

  async setSetup(mode: SetupMode): Promise<Connection> {
    if (mode !== 'single' && mode !== 'per_project') throw badRequest('setup must be single or per_project', 'mode');
    const cur = await this.requireConn();
    await this.db.update(schema.jiraConnections).set({ setup: mode }).where(eq(schema.jiraConnections.id, cur.id));
    return toConnection((await this.connRow())!);
  }

  // ---------------------------------------------------------------- metadata
  async listSpaces(): Promise<JiraSpace[]> {
    const cur = await this.requireConn();
    if (cur.status !== 'connected') throw badRequest("Jira isn't connected");
    const site = await this.db.query.fjSites.findFirst({ where: eq(schema.fjSites.url, cur.site) });
    const rows = await this.db.select().from(schema.fjSpaces).where(eq(schema.fjSpaces.siteId, site?.id ?? ''));
    return rows.map((s) => ({
      key: s.key, name: s.name, label: `[${s.key}] ${s.name}`, kind: s.kind as JiraSpace['kind'], tier: s.tier as JiraSpace['tier'],
    }));
  }

  getHierarchy(spaceKey: string): Promise<SpaceHierarchy> { return store.getHierarchy(this.db, spaceKey); }

  async listFields(spaceKey: string, workType: string): Promise<JiraField[]> {
    await store.requireSpace(this.db, spaceKey);
    if (!(await store.listWorkTypes(this.db, spaceKey)).some((t) => t.name === workType)) throw notFound();
    return store.listFields(this.db, spaceKey, workType);
  }

  async listStatuses(spaceKey: string): Promise<JiraStatus[]> {
    await store.requireSpace(this.db, spaceKey);
    return store.listStatuses(this.db, spaceKey);
  }

  async listPriorities(): Promise<string[]> { return [...JIRA_PRIORITIES]; }

  searchWorkItems(spaceKey: string, query: string, types?: string[]): Promise<JiraWorkItemSummary[]> {
    return store.searchWorkItems(this.db, spaceKey, query, types);
  }

  // ---------------------------------------------------------------- mappings
  /** Setup 2 defaults when scope is 'project' or the connection's setup is per_project; otherwise setup 1. */
  async validateMapping(m: Mapping): Promise<MappingValidation> {
    return validateMapping(this.db, m);
  }

  async defaultMapping(scope: 'workspace' | 'project', spaceKey: string | null): Promise<Mapping> {
    const conn = await this.connRow();
    const setup: SetupMode = scope === 'project' || conn?.setup === 'per_project' ? 'per_project' : 'single';
    return buildDefaultMapping(this.db, setup, scope, spaceKey);
  }

  async getWorkspaceMapping(): Promise<Mapping | null> {
    const conn = await this.connRow();
    if (!conn) return null;
    const r = await this.db.query.jiraMappings.findFirst({
      where: and(eq(schema.jiraMappings.connectionId, conn.id), eq(schema.jiraMappings.scope, 'workspace')),
    });
    return r ? toMapping(r) : null;
  }

  /** The project's own mapping (setup 2); in setup 1 falls back to the shared workspace mapping. */
  async getProjectMapping(projectId: number): Promise<Mapping | null> {
    const r = await this.db.query.jiraMappings.findFirst({
      where: and(eq(schema.jiraMappings.scope, 'project'), eq(schema.jiraMappings.projectId, projectId)),
    });
    if (r) return toMapping(r);
    const conn = await this.connRow();
    return conn?.setup === 'single' ? this.getWorkspaceMapping() : null;
  }

  async saveWorkspaceMapping(m: Mapping) {
    const conn = await this.requireConn();
    const existing = await this.getWorkspaceMapping();
    if (existing) await this.assertNotLocked(existing, m, { mappingId: existing.id! });
    return this.persist(conn, m, 'workspace', null, existing?.id ?? null);
  }

  async saveProjectMapping(projectId: number, m: Mapping) {
    const conn = await this.requireConn();
    if (conn.setup === 'single') throw badRequest("In this setup projects can't change the mapping", 'projectId');
    const existing = await this.db.query.jiraMappings.findFirst({
      where: and(eq(schema.jiraMappings.scope, 'project'), eq(schema.jiraMappings.projectId, projectId)),
    });
    if (existing) await this.assertNotLocked(toMapping(existing), m, { projectId });
    return this.persist(conn, m, 'project', projectId, existing?.id ?? null);
  }

  /** Space and structure are locked while a project is linked. */
  private async assertNotLocked(old: Mapping, next: Mapping, who: { mappingId?: number; projectId?: number }) {
    const links = await this.db.select().from(schema.jiraProjectLinks);
    const linked = links.some((l) => (who.projectId !== undefined ? l.projectId === who.projectId : l.mappingId === who.mappingId));
    if (!linked) return;
    if (old.spaceKey !== next.spaceKey) throw badRequest('The Jira space is locked while a project is linked. Unlink first.', 'spaceKey');
    if (JSON.stringify(old.structure) !== JSON.stringify(next.structure)) {
      throw badRequest('The structure is locked while a project is linked. Unlink first.', 'structure');
    }
  }

  private async persist(conn: ConnRow, m: Mapping, scope: 'workspace' | 'project', projectId: number | null, existingId: number | null) {
    const validation: MappingValidation = await validateMapping(this.db, { ...m, scope, projectId });
    if (!validation.ok) {
      const first = validation.errors[0]!;
      throw badRequest(first.message + (validation.errors.length > 1 ? ` (and ${validation.errors.length - 1} more)` : ''), first.path);
    }
    const now = Date.now();
    const values = {
      connectionId: conn.id, scope, projectId, spaceKey: m.spaceKey, structure: m.structure, direction: m.direction,
      fieldMaps: m.fieldMaps, valueMaps: m.valueMaps, rules: m.rules, updatedAt: now,
    };
    let id = existingId;
    if (id) await this.db.update(schema.jiraMappings).set(values).where(eq(schema.jiraMappings.id, id));
    else { id = await nextId(this.db); await this.db.insert(schema.jiraMappings).values({ id, ...values }); }
    const saved = await this.db.query.jiraMappings.findFirst({ where: eq(schema.jiraMappings.id, id) });
    return { mapping: toMapping(saved!), validation };
  }

  // ---------------------------------------------------------------- logs
  listLogs(q: { filter: 'all' | 'errors'; cursor?: string | null; limit?: number }): Promise<LogPage> { return listLogs(this.db, q); }
  retryLog(logId: number): Promise<SyncLog> { return retryLog(this.db, logId); }

  // ---------------------------------------------------------------- events in (4b)
  async onRocketlaneEvent(_evt: DomainEvent): Promise<void> {}

  // ---------------------------------------------------------------- stage 4b
  previewProjectLink(_projectId: number): Promise<ProjectLinkPreview> { throw notImplemented('provider.previewProjectLink'); }
  linkProject(_projectId: number, _opts: LinkProjectOptions): Promise<ProjectLink> { throw notImplemented('provider.linkProject'); }
  unlinkProject(_projectId: number): Promise<void> { throw notImplemented('provider.unlinkProject'); }
  getProjectLink(_projectId: number): Promise<ProjectLink | null> { throw notImplemented('provider.getProjectLink'); }
  getObjectLink(_type: RlObjectType, _id: number): Promise<ObjectLinkState> { throw notImplemented('provider.getObjectLink'); }
  prepareCreate(_type: RlObjectType, _id: number): Promise<CreateDialogPrefill> { throw notImplemented('provider.prepareCreate'); }
  createWorkItem(_type: RlObjectType, _id: number, _form: CreateWorkItemForm): Promise<ObjectLinkState> { throw notImplemented('provider.createWorkItem'); }
  linkWorkItem(_type: RlObjectType, _id: number, _key: string): Promise<ObjectLinkState> { throw notImplemented('provider.linkWorkItem'); }
  unlinkObject(_type: RlObjectType, _id: number): Promise<void> { throw notImplemented('provider.unlinkObject'); }
  listProjectObjectLinks(_projectId: number): Promise<Record<string, string>> { throw notImplemented('provider.listProjectObjectLinks'); }
}
