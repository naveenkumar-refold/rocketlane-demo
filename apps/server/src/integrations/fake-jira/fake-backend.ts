import { eq } from 'drizzle-orm';
import type { JiraField, JiraStatus, JiraWorkItemSummary, SpaceHierarchy, WorkType } from '@rl/shared';
import { schema, type DB } from '../../db/client.js';
import { notFound } from '../../lib/errors.js';
import type { JiraBackend, JiraUser, SpaceInfo } from './backend.js';
import { JIRA_PRIORITIES } from './seed.js';
import * as store from './store.js';
import type { ChangeSource, WorkItemInput, WorkItemRow } from './store.js';
import { connectionRow } from './env.js';

/** The in-process fake Jira (fj_* tables) behind the JiraBackend interface. Behaviour is exactly the former store.ts one. */
export class FakeJiraBackend implements JiraBackend {
  readonly kind = 'fake' as const;
  constructor(private db: DB) {}

  private async toInfo(s: store.SpaceRow): Promise<SpaceInfo> {
    return { key: s.key, name: s.name, kind: s.kind as SpaceInfo['kind'], tier: s.tier, siteUrl: await store.siteUrlForSpace(this.db, s.key) };
  }

  /** Spaces of the connected site. A site that isn't one of the fake sites (connected through the Refold mock with any site_name) sees the primary fake site's spaces. */
  async listSpaces(): Promise<SpaceInfo[]> {
    const conn = await connectionRow(this.db);
    const sites = await this.db.select().from(schema.fjSites);
    const site = sites.find((s) => s.url === conn?.site) ?? sites[0];
    const rows = await this.db.select().from(schema.fjSpaces).where(eq(schema.fjSpaces.siteId, site?.id ?? ''));
    return Promise.all(rows.map((r) => this.toInfo(r)));
  }
  async getSpace(key: string) { const s = await store.getSpace(this.db, key); return s ? this.toInfo(s) : undefined; }
  async requireSpace(key: string) { const s = await this.getSpace(key); if (!s) throw notFound(); return s; }
  listWorkTypes(spaceKey: string): Promise<WorkType[]> { return store.listWorkTypes(this.db, spaceKey); }
  getHierarchy(spaceKey: string): Promise<SpaceHierarchy> { return store.getHierarchy(this.db, spaceKey); }
  listFields(spaceKey: string, workType: string): Promise<JiraField[]> { return store.listFields(this.db, spaceKey, workType); }
  listStatuses(spaceKey: string): Promise<JiraStatus[]> { return store.listStatuses(this.db, spaceKey); }
  async listPriorities(): Promise<string[]> { return [...JIRA_PRIORITIES]; }
  async listUsers(): Promise<JiraUser[]> { return this.db.select().from(schema.fjUsers); }
  getWorkItem(key: string): Promise<WorkItemRow | undefined> { return store.getWorkItem(this.db, key); }
  getCachedWorkItem(key: string): Promise<WorkItemRow | undefined> { return store.getWorkItem(this.db, key); }
  toSummary(row: WorkItemRow): Promise<JiraWorkItemSummary> { return store.toSummary(this.db, row); }
  searchWorkItems(spaceKey: string, q: string, types?: string[], limit?: number) { return store.searchWorkItems(this.db, spaceKey, q, types, limit); }
  createWorkItem(spaceKey: string, type: string, input: WorkItemInput, source: ChangeSource = 'integration') { return store.createWorkItem(this.db, spaceKey, type, input, source); }
  updateWorkItem(key: string, patch: Omit<WorkItemInput, 'status'>, source: ChangeSource = 'integration') { return store.updateWorkItem(this.db, key, patch, source); }
  transitionWorkItem(key: string, toStatus: string, source: ChangeSource = 'integration') { return store.transitionWorkItem(this.db, key, toStatus, source); }
}
