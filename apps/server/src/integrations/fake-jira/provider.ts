import { and, eq } from 'drizzle-orm';
import type {
  Connection, CreateDialogPrefill, CreateWorkItemForm, DomainEvent, IntegrationProvider, JiraField, JiraSite, JiraSpace,
  JiraStatus, JiraWorkItemSummary, LinkProjectOptions, LogPage, Mapping, MappingValidation, ObjectLinkState,
  ProjectLink, ProjectLinkPreview, RlObjectType, SetupMode, SpaceHierarchy, SyncLog,
} from '@rl/shared';
import { schema, nextId, type DB } from '../../db/client.js';
import type { EventBus } from '../../domain/bus.js';
import type { Config } from '../../config.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { buildDefaultMapping } from './defaults.js';
import { listLogs, retryLog } from './logs.js';
import { jiraBackend } from './backend.js';
import { loadSettingsDb } from '../../refold/settings.js';
import { onJiraConnectionChanged, refoldClient, refoldJiraConnection, syncJiraConnectionRow } from '../../refold/jira-connection.js';
import { scheduleConfigPush } from '../../refold/jira-config.js';
import { validateMapping } from './validation.js';
import { locked, setEnv, type Env } from './env.js';
import { handleRocketlaneEvent, ensureRetryHandlers } from './sync.js';
import * as objects from './objects.js';
import * as plink from './projectlink.js';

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

/** In-process fake Jira plus the integration's own state and its sync engine. */
export class FakeJiraProvider implements IntegrationProvider {
  readonly kind = 'fake' as const;
  private env: Env;
  constructor(private db: DB, deps?: { bus: EventBus; config: Config }) {
    this.env = { db, bus: deps?.bus as EventBus, config: deps?.config as Config };
    setEnv(this.env);
    ensureRetryHandlers();
  }

  // ---------------------------------------------------------------- connection
  private async connRow(): Promise<ConnRow | undefined> {
    const rows = await this.db.select().from(schema.jiraConnections);
    return rows[0];
  }
  /** The connection row after reconciling it with the Refold Jira connection (see refold/jira-connection.ts). */
  private async freshConnRow(): Promise<ConnRow | undefined> {
    await syncJiraConnectionRow(this.db);
    return this.connRow();
  }
  private async requireConn(): Promise<ConnRow> {
    const r = await this.freshConnRow();
    if (!r || this.hidden(r, await this.live())) throw badRequest("Jira isn't connected");
    return r;
  }
  private async live(): Promise<boolean> { return (await loadSettingsDb(this.db)).mode === 'live'; }
  /** A row the Refold connection no longer backs: disconnected through Refold, or (live mode) left over from the fake's own connect flow. */
  private hidden(r: ConnRow, live: boolean): boolean {
    return (r.provider === 'refold' && r.status === 'disconnected') || (live && r.provider !== 'refold');
  }

  /** The Refold Jira connection (mock: the Refold mock's; live: the linked account's). Null when Jira isn't connected there. */
  async getConnection(): Promise<Connection | null> {
    const r = await this.freshConnRow();
    return r && !this.hidden(r, await this.live()) ? toConnection(r) : null;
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

  /** With a Refold Jira connection the reconnect itself is the in-app connect (OAuth popup with connection_id): this only reports the state. */
  async reconnect(): Promise<Connection> {
    const rc = await refoldJiraConnection(this.db).catch(() => null);
    if (rc) {
      const row = await this.freshConnRow();
      if (row) return toConnection(row);
    } else if (await this.live()) throw badRequest('Reconnect Jira from Settings → Integrations (Refold)');
    const cur = await this.requireConn();
    await this.db.update(schema.jiraConnections).set({ status: 'connected', lastSuccessAt: Date.now() }).where(eq(schema.jiraConnections.id, cur.id));
    return toConnection((await this.connRow())!);
  }

  /** Mappings and links are kept; sync pauses (4b checks the connection status). */
  async disconnect(): Promise<void> {
    const rc = await refoldJiraConnection(this.db).catch(() => null);
    if (rc) {   // the connection lives in Refold: delete it there
      const s = await loadSettingsDb(this.db);
      await refoldClient(s, this.db)!.deleteIntegration(s.linkedAccountId, 'jira', { connectionId: rc.connectionId ?? undefined });
      await onJiraConnectionChanged(this.db);
      return;
    }
    const cur = await this.connRow();
    if (cur) await this.db.update(schema.jiraConnections).set({ status: 'disconnected' }).where(eq(schema.jiraConnections.id, cur.id));
  }

  async setSetup(mode: SetupMode): Promise<Connection> {
    if (mode !== 'single' && mode !== 'per_project') throw badRequest('setup must be single or per_project', 'mode');
    const cur = await this.requireConn();
    await this.db.update(schema.jiraConnections).set({ setup: mode }).where(eq(schema.jiraConnections.id, cur.id));
    await scheduleConfigPush(this.db);
    return toConnection((await this.connRow())!);
  }

  // ---------------------------------------------------------------- metadata
  async listSpaces(): Promise<JiraSpace[]> {
    const cur = await this.requireConn();
    if (cur.status !== 'connected') throw badRequest("Jira isn't connected");
    return (await (await jiraBackend(this.db)).listSpaces()).map((s) => ({
      key: s.key, name: s.name, label: `[${s.key}] ${s.name}`, kind: s.kind, tier: s.tier as JiraSpace['tier'],
    }));
  }

  async getHierarchy(spaceKey: string): Promise<SpaceHierarchy> { return (await jiraBackend(this.db)).getHierarchy(spaceKey); }

  async listFields(spaceKey: string, workType: string): Promise<JiraField[]> {
    const jira = await jiraBackend(this.db);
    await jira.requireSpace(spaceKey);
    if (!(await jira.listWorkTypes(spaceKey)).some((t) => t.name === workType)) throw notFound();
    return jira.listFields(spaceKey, workType);
  }

  async listStatuses(spaceKey: string): Promise<JiraStatus[]> {
    const jira = await jiraBackend(this.db);
    await jira.requireSpace(spaceKey);
    return jira.listStatuses(spaceKey);
  }

  async listPriorities(): Promise<string[]> { return (await jiraBackend(this.db)).listPriorities(); }

  async searchWorkItems(spaceKey: string, query: string, types?: string[]): Promise<JiraWorkItemSummary[]> {
    return (await jiraBackend(this.db)).searchWorkItems(spaceKey, query, types);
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
    await scheduleConfigPush(this.db);   // mirrored to Refold's config; never blocks or fails the save
    return { mapping: toMapping(saved!), validation };
  }

  // ---------------------------------------------------------------- logs
  listLogs(q: { filter: 'all' | 'errors'; cursor?: string | null; limit?: number }): Promise<LogPage> { return listLogs(this.db, q); }
  retryLog(logId: number): Promise<SyncLog> { return locked(() => retryLog(this.db, logId)); }

  // ---------------------------------------------------------------- events in
  async onRocketlaneEvent(evt: DomainEvent): Promise<void> {
    await locked(() => handleRocketlaneEvent(this.env, evt));
  }

  // ---------------------------------------------------------------- project link
  previewProjectLink(projectId: number): Promise<ProjectLinkPreview> { return plink.previewProjectLink(this.env, projectId); }
  async linkProject(projectId: number, opts: LinkProjectOptions): Promise<ProjectLink> {
    const r = await locked(() => plink.linkProject(this.env, projectId, opts));
    await scheduleConfigPush(this.db);
    return r;
  }
  async unlinkProject(projectId: number): Promise<void> {
    await locked(() => plink.unlinkProject(this.env, projectId));
    await scheduleConfigPush(this.db);
  }
  getProjectLink(projectId: number): Promise<ProjectLink | null> { return plink.toProjectLink(this.env, projectId); }

  // ---------------------------------------------------------------- manual controls
  getObjectLink(type: RlObjectType, id: number): Promise<ObjectLinkState> { return objects.getObjectLink(this.env, type, id); }
  prepareCreate(type: RlObjectType, id: number): Promise<CreateDialogPrefill> { return objects.prepareCreate(this.env, type, id); }
  createWorkItem(type: RlObjectType, id: number, form: CreateWorkItemForm): Promise<ObjectLinkState> { return locked(() => objects.createWorkItem(this.env, type, id, form)); }
  linkWorkItem(type: RlObjectType, id: number, key: string): Promise<ObjectLinkState> { return locked(() => objects.linkWorkItem(this.env, type, id, key)); }
  unlinkObject(type: RlObjectType, id: number): Promise<void> { return locked(() => objects.unlinkObject(this.env, type, id)); }
  listProjectObjectLinks(projectId: number): Promise<Record<string, string>> { return objects.listProjectObjectLinks(this.env, projectId); }

  /** For the admin routes and tests. */
  get syncEnv(): Env { return this.env; }
}
