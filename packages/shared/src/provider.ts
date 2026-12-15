/**
 * IntegrationProvider: the seam between Rocketlane (UI + domain) and the Advanced Jira
 * integration. FakeJiraProvider implements it in-process; ExternalProvider forwards each
 * method over HTTP (POST {baseUrl}/{methodName} with the args as JSON). Keep every
 * argument and return value JSON-serialisable.
 *
 * Behaviour source of truth: reference/Rocketlane_Advanced_Jira_integration_functional_reference.docx
 */
import type { ConditionGroup } from './conditions.js';
import type { DomainEvent } from './events.js';

// ---------- connection ----------
export type SetupMode = 'single' | 'per_project';

export interface Connection {
  id: number;
  site: string;                 // e.g. "safwaan-rl-jira.atlassian.net"
  accountEmail: string;
  status: 'connected' | 'disconnected' | 'token_error';
  setup: SetupMode | null;
  permissionsOk: boolean;
  lastSuccessAt: number | null;
  connectedAt: number;
}

// ---------- Jira metadata ----------
export interface JiraSite { id: string; url: string; }
export interface JiraSpace {
  key: string;                  // "SCRUM"
  name: string;                 // "Hello RocketLane Jira Space"
  label: string;                // "[SCRUM] Hello RocketLane Jira Space"
  kind: 'company-managed' | 'team-managed';
  tier: 'Free' | 'Standard' | 'Premium' | 'Enterprise';
}
export interface WorkType { name: string; level: number; }        // level: 2+, 1, 0, -1
export interface SpaceHierarchy { spaceKey: string; kind: string; levels: Record<string, string[]>; }

export type JiraFieldType =
  | 'string' | 'url' | 'text' | 'date' | 'datetime' | 'number' | 'option' | 'radio'
  | 'multi-option' | 'checkboxes' | 'labels' | 'user' | 'priority' | 'status' | 'readonly';

export interface JiraField {
  id: string;                   // "summary", "duedate", "customfield_10020"
  name: string;
  type: JiraFieldType;
  requiredOnCreate: boolean;
  readOnly: boolean;
  options?: string[];
}
export interface JiraStatus { name: string; category: 'To Do' | 'In Progress' | 'Done'; }
export interface JiraWorkItemSummary {
  key: string; summary: string; type: string; status: string;
  assigneeEmail: string | null; assigneeName: string | null;
  parentKey: string | null; parentSummary: string | null; spaceKey: string;
  url: string;
}

// ---------- mapping ----------
export type Direction = 'both' | 'rl2j' | 'j2rl';
export type FieldDirection = Direction | 'off';
export type Level = 'project' | 'phase' | 'task' | 'subtask';
export type WhichEpicMode = 'create' | 'link' | 'decide' | 'fixed';

export interface Structure {
  /** Work type name, 'none' (no work item; setup 1) or 'space' (fixed; setup 2). */
  project: string;
  whichEpic?: WhichEpicMode;    // setup 1, when project is a work type
  fixedEpicKey?: string | null; // whichEpic === 'fixed'
  /** Work type name or 'phase' (stays a phase). */
  phase: string;
  task: string;
  /** Work type name or 'skip' (don't sync subtasks). */
  subtask: string;
}

export interface FieldMapRow {
  rlField: string;              // "taskName", "status", "assignee", "dueDate", "field:142", ...
  rlLabel: string;
  direction: FieldDirection;
  jiraField: string;            // Jira field id
  jiraLabel: string;
  defaultValue?: string | number | null;   // for required Jira fields with no RL source
  locked?: boolean;             // read-only Jira fields are locked to j2rl
}

export interface ValueMap {
  j2r: Record<string, string>;  // Jira value -> RL value ('' = don't change)
  r2j: Record<string, string>;  // RL value -> Jira value
  miss: 'skip' | 'default';
  defaultJ2r?: string; defaultR2j?: string;
}

export interface SyncRules {
  out: { mode: 'all' | 'cond' | 'none'; root: ConditionGroup };
  in: { enabled: boolean; mode: 'all' | 'cond'; root: ConditionGroup; targetPhase: string | null };
}

export interface Mapping {
  id: number | null;
  scope: 'workspace' | 'project';
  projectId: number | null;
  spaceKey: string | null;
  structure: Structure;
  direction: Direction;
  fieldMaps: Partial<Record<Level, FieldMapRow[]>>;
  valueMaps: Record<string, ValueMap>;    // key = `${level}:${rlField}`
  rules: SyncRules;
  updatedAt: number | null;
}

export interface MappingValidation { ok: boolean; errors: Array<{ path: string; message: string }>; }

// ---------- project link ----------
export interface ProjectLinkPreview {
  canLink: boolean;
  reason?: string;              // e.g. "Jira isn't connected" / "Set up Jira first"
  setup: SetupMode | null;
  summaryLine: string;          // "Links to SCRUM, creates the Epic 'Acme Onboarding'. Its 24 existing tasks ..."
  existingTaskCount: number;
  epicChoice: { allowed: Array<'create' | 'link'>; default: 'create' | 'link' } | null;
}
/** The Rocketlane user acting through the UI; written into created work items as "Created from Rocketlane by <name>". */
export interface ActingUser { userId: number; email: string; name: string; }
export interface LinkProjectOptions {
  epicMode?: 'create' | 'link';
  existingEpicKey?: string;
  existingTasks: 'create' | 'skip';
  /** Filled in by the RPC route from the session. */
  actor?: ActingUser;
}
export interface ProjectLink {
  projectId: number;
  spaceKey: string;
  spaceLabel: string;
  epicKey: string | null;
  epicSummary: string | null;
  status: 'linked' | 'paused';
  linkedAt: number;
  lastSyncedAt: number | null;
  mappingId: number;
}

// ---------- object links (phase / task / subtask) ----------
export type RlObjectType = 'PROJECT' | 'PHASE' | 'TASK' | 'SUBTASK';

export interface ObjectLinkState {
  /** Whether this object's level is mapped at all (e.g. phases that "stay a phase" are not). */
  levelMapped: boolean;
  mappedType: string | null;    // e.g. "Story"
  projectLinked: boolean;
  link: (JiraWorkItemSummary & { lastSyncedAt: number | null }) | null;
}

export interface CreateDialogPrefill {
  spaceKey: string; spaceLabel: string;
  workType: string; workTypeOptions: string[];   // same hierarchy level
  parent: { key: string; summary: string; type: string } | null;
  summary: string; description: string;
  assigneeEmail: string | null; dueDate: string | null;
  extraFields: Array<{ jiraField: string; label: string; value: unknown }>;
}
export interface CreateWorkItemForm {
  workType: string; summary: string; description?: string;
  assigneeEmail?: string | null; dueDate?: string | null;
  extraFields?: Record<string, unknown>;
  /** Filled in by the RPC route from the session. */
  actor?: ActingUser;
}

// ---------- logs ----------
export interface SyncLog {
  id: number;
  at: number;
  projectId: number | null;
  projectName: string | null;
  event: string;                // human sentence, e.g. "Created Story “Kickoff call” (SCRUM-58)"
  result: 'ok' | 'failed' | 'skipped';
  guidance: string | null;      // what to do, for failures
  retryable: boolean;
  retriedAt: number | null;
  /** Refold backend: the action_id that produced this entry (e.g. "create_issue") and its outcome. Absent for the fake Jira. */
  refoldAction?: string;
  refoldStatus?: 'ok' | 'error';
}
export interface LogPage { items: SyncLog[]; errorCount: number; nextCursor: string | null; }

// ---------- the interface ----------
export interface IntegrationProvider {
  readonly kind: 'fake' | 'external';

  // connection
  getConnection(): Promise<Connection | null>;
  listSites(): Promise<JiraSite[]>;                         // shown on the consent screen
  /** `confirm` is required to switch to a different site than the stored one (existing links stop resolving). */
  completeConnect(siteId: string, opts?: { confirm?: boolean }): Promise<Connection>;
  reconnect(): Promise<Connection>;
  disconnect(): Promise<void>;
  setSetup(mode: SetupMode): Promise<Connection>;

  // Jira metadata, read live
  listSpaces(): Promise<JiraSpace[]>;
  getHierarchy(spaceKey: string): Promise<SpaceHierarchy>;
  listFields(spaceKey: string, workType: string): Promise<JiraField[]>;
  listStatuses(spaceKey: string): Promise<JiraStatus[]>;
  listPriorities(): Promise<string[]>;
  searchWorkItems(spaceKey: string, query: string, types?: string[]): Promise<JiraWorkItemSummary[]>;

  // mappings
  getWorkspaceMapping(): Promise<Mapping | null>;
  saveWorkspaceMapping(m: Mapping): Promise<{ mapping: Mapping; validation: MappingValidation }>;
  getProjectMapping(projectId: number): Promise<Mapping | null>;
  saveProjectMapping(projectId: number, m: Mapping): Promise<{ mapping: Mapping; validation: MappingValidation }>;
  defaultMapping(scope: 'workspace' | 'project', spaceKey: string | null): Promise<Mapping>;
  /** Validate without saving (live errors in the mapping UI). */
  validateMapping(m: Mapping): Promise<MappingValidation>;

  // project link
  previewProjectLink(projectId: number): Promise<ProjectLinkPreview>;
  linkProject(projectId: number, opts: LinkProjectOptions): Promise<ProjectLink>;
  unlinkProject(projectId: number): Promise<void>;
  getProjectLink(projectId: number): Promise<ProjectLink | null>;

  // manual controls on phase / task / subtask
  getObjectLink(type: RlObjectType, id: number): Promise<ObjectLinkState>;
  prepareCreate(type: RlObjectType, id: number): Promise<CreateDialogPrefill>;
  createWorkItem(type: RlObjectType, id: number, form: CreateWorkItemForm): Promise<ObjectLinkState>;
  linkWorkItem(type: RlObjectType, id: number, key: string): Promise<ObjectLinkState>;
  unlinkObject(type: RlObjectType, id: number): Promise<void>;
  /** Jira keys linked to objects of a project, for chips in lists: { "TASK:318": "SCRUM-58" } */
  listProjectObjectLinks(projectId: number): Promise<Record<string, string>>;

  // logs
  listLogs(q: { filter: 'all' | 'errors'; cursor?: string | null; limit?: number }): Promise<LogPage>;
  retryLog(logId: number): Promise<SyncLog>;

  // Rocketlane events in (the outbound sync trigger)
  onRocketlaneEvent(evt: DomainEvent): Promise<void>;
}

/** Method names, used by ExternalProvider and its HTTP contract. */
export const PROVIDER_METHODS = [
  'getConnection', 'listSites', 'completeConnect', 'reconnect', 'disconnect', 'setSetup',
  'listSpaces', 'getHierarchy', 'listFields', 'listStatuses', 'listPriorities', 'searchWorkItems',
  'getWorkspaceMapping', 'saveWorkspaceMapping', 'getProjectMapping', 'saveProjectMapping', 'defaultMapping', 'validateMapping',
  'previewProjectLink', 'linkProject', 'unlinkProject', 'getProjectLink',
  'getObjectLink', 'prepareCreate', 'createWorkItem', 'linkWorkItem', 'unlinkObject', 'listProjectObjectLinks',
  'listLogs', 'retryLog', 'onRocketlaneEvent',
] as const satisfies ReadonlyArray<Exclude<keyof IntegrationProvider, 'kind'>>;
