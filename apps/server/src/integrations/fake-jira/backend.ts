import type { JiraField, JiraStatus, JiraWorkItemSummary, SpaceHierarchy, WorkType } from '@rl/shared';
import type { DB } from '../../db/client.js';
import { loadSettingsDb } from '../../refold/settings.js';
import { FakeJiraBackend } from './fake-backend.js';
import type { ChangeSource, WorkItemInput, WorkItemRow } from './store.js';

/** A Jira space (project) as the engine needs it. */
export interface SpaceInfo { key: string; name: string; kind: 'company-managed' | 'team-managed'; tier: string; siteUrl: string }
export interface JiraUser { accountId: string; email: string; displayName: string }

/**
 * Where the Advanced Jira engine reads and writes Jira. FakeJiraBackend serves the in-process fake (Refold mock mode);
 * RefoldJiraBackend (refold/jira-backend.ts) executes Refold Jira actions (Refold live mode). The engine
 * (sync / inbound / fieldsync / objects / projectlink / provider) only talks to this interface.
 *
 * Inbound changes: both backends leave Jira-side changes as rows in `fj_changelog` (source 'jira', processed = false);
 * the fake gets them from its dev panel, the Refold backend from its poller (refold/jira-poller.ts).
 */
export interface JiraBackend {
  readonly kind: 'fake' | 'refold';
  listSpaces(): Promise<SpaceInfo[]>;
  getSpace(key: string): Promise<SpaceInfo | undefined>;
  requireSpace(key: string): Promise<SpaceInfo>;
  listWorkTypes(spaceKey: string): Promise<WorkType[]>;
  getHierarchy(spaceKey: string): Promise<SpaceHierarchy>;
  listFields(spaceKey: string, workType: string): Promise<JiraField[]>;
  listStatuses(spaceKey: string): Promise<JiraStatus[]>;
  listPriorities(): Promise<string[]>;
  /** Users known to the integration (all fake users; for Refold the ones seen on work items or looked up). */
  listUsers(): Promise<JiraUser[]>;
  /** The authoritative work item (Refold: get_issue, then the local mirror is refreshed). */
  getWorkItem(key: string): Promise<WorkItemRow | undefined>;
  /** The local copy only (no network). Equal to getWorkItem for the fake. */
  getCachedWorkItem(key: string): Promise<WorkItemRow | undefined>;
  toSummary(row: WorkItemRow): Promise<JiraWorkItemSummary>;
  searchWorkItems(spaceKey: string, q: string, types?: string[], limit?: number): Promise<JiraWorkItemSummary[]>;
  createWorkItem(spaceKey: string, type: string, input: WorkItemInput, source?: ChangeSource): Promise<WorkItemRow>;
  updateWorkItem(key: string, patch: Omit<WorkItemInput, 'status'>, source?: ChangeSource): Promise<WorkItemRow>;
  transitionWorkItem(key: string, toStatus: string, source?: ChangeSource): Promise<WorkItemRow>;
}

/**
 * The backend for the current Refold mode, resolved per call (settings can change at runtime):
 * mock -> FakeJiraBackend, live -> RefoldJiraBackend.
 */
export async function jiraBackend(db: DB): Promise<JiraBackend> {
  const s = await loadSettingsDb(db);
  if (s.mode === 'live') {
    const { RefoldJiraBackend } = await import('../../refold/jira-backend.js');
    return RefoldJiraBackend.create(db, s);
  }
  return new FakeJiraBackend(db);
}
export { FakeJiraBackend };
