import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../db/client.js';
import type { HasDb } from './settings.js';
import { RefoldError } from './errors.js';
import { normaliseField, normaliseProjectConfig, normaliseWorkflowDef } from './project-model.js';
import type { ActionDef, ActionParamDef, ActionResult, ConfigOpts, ExecuteOptions, ExecutionDoc, ExecutionItem, ProjectConfig, ProjectWorkflowDef, PutProjectConfigRequest, RefoldProject, ApplicationItem, ConnectField, ConnectForm, ConnectInput, ConnectProfile, ConnectResult, ConnectedAccount, DeleteOptions, LinkedAccount, RefoldBackend, WorkflowRun } from './types.js';
import { validateStructure, type JiraWorkType, type StructureSelection } from '@rl/shared';
import { mockFieldMappingOptions, mockValidateFieldMapping } from './mock-field-mapping.js';

const MOCK_KEY = 'refold-mock';
const CODE_TTL_MS = 5 * 60_000;

interface CatalogApp {
  slug: string; name: string; auth_type: string; multi?: boolean; color: string; initial?: boolean;
  fields?: ConnectField[]; profiles?: ConnectProfile[];
}
const SITE: ConnectField = { name: 'site_name', label: 'Site Name', type: 'text', required: true, placeholder: 'Please enter the site name' };
/** Deterministic catalog. `initial` apps start out connected (HubSpot's second connection starts out expired). */
export const MOCK_CATALOG: CatalogApp[] = [
  { slug: 'jira', name: 'Jira', auth_type: 'oauth2', multi: true, color: '#2684ff', fields: [SITE], profiles: [{ id: 'prof_jira_shared', name: 'Jira shared profile', isDefault: true }] },
  { slug: 'salesforce', name: 'Salesforce', auth_type: 'oauth2', color: '#00a1e0',
    profiles: [{ id: 'prof_sf_prod', name: 'Salesforce production', isDefault: true }, { id: 'prof_sf_sandbox', name: 'Salesforce sandbox', isDefault: false }] },
  { slug: 'hubspot', name: 'HubSpot', auth_type: 'oauth2', multi: true, color: '#ff7a59', initial: true },
  { slug: 'slack', name: 'Slack', auth_type: 'oauth2', color: '#611f69', initial: true },
  { slug: 'netsuite', name: 'NetSuite', auth_type: 'oauth2', color: '#1a4a8a' },
  { slug: 'hibob', name: 'HiBob', auth_type: 'keybased', color: '#e8344e',
    fields: [{ name: 'service_user_id', label: 'Service User ID', type: 'text', required: true }, { name: 'token', label: 'Token', type: 'password', required: true }] },
  { slug: 'google-drive', name: 'Google Drive', auth_type: 'oauth2', color: '#188038' },
  { slug: 'microsoft-teams', name: 'Microsoft Teams', auth_type: 'oauth2', color: '#5059c9' },
  { slug: 'rocketlane', name: 'Rocketlane', auth_type: 'keybased', color: '#3b5bdb', fields: [{ name: 'api_key', label: 'API key', type: 'password', required: true }] },
];
const bySlug = (slug: string) => MOCK_CATALOG.find((a) => a.slug === slug);
const notFoundApp = (slug: string) => new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the application "${slug}"`);

/** Config documents of the mock, keyed `account|projectId|configId`; values by field id. */
interface MockConfigDoc { project_id: string; config_id: string; connections: Record<string, string | null>; fields: Record<string, unknown>; workflows: Record<string, { enabled: boolean; fields: Record<string, unknown> }> }

/**
 * The mock's one Refold project (fake ids). Its config fields and workflows carry the names refold/project.ts binds the prototype's
 * concepts to (docs/refold-jira-mapping.md), so every concept is bound and pushes show "synced".
 */
export const MOCK_PROJECT_ID = '64aaaaaaaaaaaaaaaaaaaaa1';
export const MOCK_PROJECT_NAME = 'Rocketlane - Jira Integration';
const fdef = (n: number, name: string, type = 'text', extra: Record<string, unknown> = {}) => ({
  _id: `64cccccccccccccccccccc${String(n).padStart(2, '0')}`, name, type, labels: [], possible_options: [], data_source: '', allow_multiple_select: false, help_text: '', parent: '', hidden: false, associated_page: '', required: false, ...extra,
});
export const MOCK_PROJECT_FIELDS = [
  fdef(1, 'Setup Mode', 'select', { possible_options: [{ value: 'one_space', label: 'One space' }, { value: 'space_per_project', label: 'Space per project' }] }),
  fdef(2, 'Jira Space'), fdef(3, 'Structure Mapping'), fdef(4, 'Field Mappings'), fdef(5, 'Value Mappings'), fdef(6, 'Rocketlane Project ID'),
  fdef(7, 'Sync comments', 'boolean'),
  fdef(8, 'Project Work Type'), fdef(9, 'Phase Work Type'), fdef(10, 'Task Work Type'), fdef(11, 'Subtask Work Type'),
  fdef(12, 'Project Field Mapping', 'json'), fdef(13, 'Phase Field Mapping', 'json'), fdef(14, 'Task Field Mapping', 'json'), fdef(15, 'Subtask Field Mapping', 'json'),
  fdef(16, 'Jira Setup', 'select', { possible_options: [{ value: 'one_space', label: 'One space for all projects' }, { value: 'per_project', label: 'Each project has its own space' }] }),
  fdef(17, 'Project Work Item Mode', 'select', { possible_options: ['create_per_project', 'link_existing', 'owner_decides', 'one_for_all'].map((v) => ({ value: v, label: v })) }),
  fdef(18, 'Shared Project Work Item'),
  fdef(19, 'Jira Sync Rules', 'json'), fdef(20, 'Jira to Rocketlane Sync Rules', 'json'),
];
export const MOCK_PROJECT_WORKFLOWS = [
  { id: '64dddddddddddddddddddd01', name: 'Rocketlane to Jira', description: 'Create and update Jira work items from Rocketlane', associated_app_slugs: ['rocketlane', 'jira'], fields: [fdef(21, 'Rules')] },
  { id: '64dddddddddddddddddddd02', name: 'Jira to Rocketlane', description: 'Create and update Rocketlane tasks from Jira', associated_app_slugs: ['jira', 'rocketlane'], fields: [fdef(22, 'Rules')] },
  { id: '64dddddddddddddddddddd03', name: 'Jira Spaces Data Source', description: 'Lists the Jira spaces', associated_app_slugs: ['jira'], fields: [] },
  { id: '64dddddddddddddddddddd04', name: 'Jira Work Types API', description: 'Lists a space’s work types with their hierarchy level', associated_app_slugs: ['jira'], fields: [] },
  { id: '64dddddddddddddddddddd05', name: 'Jira Structure Validate API', description: 'Checks a Rocketlane level to Jira work type structure', associated_app_slugs: ['jira'], fields: [] },
  { id: '64dddddddddddddddddddd06', name: 'Jira Field Mapping Options API', description: 'Rocketlane and Jira fields of a level and work type, with defaults', associated_app_slugs: ['jira'], fields: [] },
  { id: '64dddddddddddddddddddd07', name: 'Jira Field Mapping Validate API', description: 'Checks a level’s field mapping', associated_app_slugs: ['jira'], fields: [] },
  { id: '64dddddddddddddddddddd08', name: 'Search Jira Work Items', description: 'Searches the saved space’s work items', associated_app_slugs: ['jira'], fields: [] },
  { id: '64dddddddddddddddddddd10', name: 'Jira Sync Rules Options API', description: 'Values for the sync rules’ field picker, and a project’s tasks for Preview', associated_app_slugs: ['rocketlane', 'jira'], fields: [] },
  { id: '64dddddddddddddddddddd09', name: 'Rocketlane Jira Work Item ID API', description: 'Reads and writes a Rocketlane project’s field Jira Work Item ID', associated_app_slugs: ['rocketlane'], fields: [] },
  { id: '64dddddddddddddddddddd11', name: 'Jira Status Values API', description: 'Rocketlane and Jira statuses of a level and work type, with their categories', associated_app_slugs: ['rocketlane', 'jira'], fields: [] },
];

/** "Jira Status Values API" of the mock: Rocketlane's statuses (two custom ones) and a Jira workflow with a review step. */
export const MOCK_STATUS_VALUES = {
  rocketlane_statuses: [
    { value: 1, label: 'To do' }, { value: 2, label: 'In progress' }, { value: 3, label: 'Completed' },
    { value: 4, label: 'Blocked', category: 'in_progress' }, { value: 5, label: 'Waiting on customer' },
  ],
  jira_statuses: [
    { id: '10000', name: 'To Do', statusCategory: { key: 'new' } }, { id: '10001', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
    { id: '10002', name: 'In Review', statusCategory: { key: 'indeterminate' } }, { id: '10003', name: 'Done', statusCategory: { key: 'done' } },
    { id: '10004', name: 'Won’t Do', statusCategory: { key: 'done' } },
  ],
};

const MOCK_PROJECT_ITEMS = new Map<string, string>();

/** "Jira Sync Rules Options API" of the mock: the picker's values and, with include_tasks, a project's tasks (Rocketlane API shape). */
export const MOCK_RULE_PROJECTS = [{ id: '5000000001', name: 'Acme onboarding' }, { id: '5000000002', name: 'Globex rollout' }];
const MOCK_PHASES = [
  { phaseId: 801, phaseName: 'Kickoff', status: { label: 'Completed' }, startDate: '2026-11-30', dueDate: '2026-12-04' },
  { phaseId: 802, phaseName: 'Engineering setup', status: { label: 'In progress' }, startDate: '2026-12-07', dueDate: '2027-01-09' },
  { phaseId: 803, phaseName: 'Data migration', status: { label: 'Not started' }, startDate: '2027-01-11', dueDate: '2027-01-22' },
  { phaseId: 804, phaseName: 'Go-live', status: { label: 'Not started' }, startDate: '2027-01-25', dueDate: '2027-01-29' },
];
const mockTask = (taskId: number, taskName: string, status: string, phase: string, emails: string[], dueDate: string | null, team?: string, parent?: { taskId: number; taskName: string }) => ({
  taskId, taskName, status: { label: status }, phase: { phaseId: MOCK_PHASES.find((p) => p.phaseName === phase)?.phaseId, phaseName: phase },
  assignees: { members: emails.map((emailId) => ({ emailId })) }, dueDate, startDate: null,
  fields: team ? [{ fieldId: 'cf_team', fieldLabel: 'Team', fieldValue: team, fieldValueLabel: team }] : [], ...(parent ? { parent } : {}),
});
const opts = (...v: string[]) => v.map((x) => ({ value: x, label: x }));
const MOCK_TASK_SCHEMA = [
  { key: 'taskName', label: 'Name', type: 'text' },
  { key: 'status.label', label: 'Status', type: 'single_choice', options: opts('To do', 'In progress', 'Blocked', 'Completed') },
  { key: 'assignees.members.emailId', label: 'Assignee', type: 'user' },
  { key: 'phase.phaseName', label: 'Phase', type: 'single_choice' },
  { key: 'startDate', label: 'Start date', type: 'date' },
  { key: 'dueDate', label: 'Due date', type: 'date' },
  { key: 'atRisk', label: 'At risk', type: 'yes_no', options: [{ value: true, label: 'Yes' }, { value: false, label: 'No' }] },
  { key: 'fields.cf_team', label: 'Team', type: 'single_choice', custom: true, options: opts('Backend', 'Integrations', 'Data') },
];
/** Like the live workflow: each work item's fields (some values come from the flat lists instead) and each type's operators. */
const MOCK_RULE_SCHEMA = {
  project: { label: 'Project', fields: [
    { key: 'projectName', label: 'Name', type: 'text' },
    { key: 'status.label', label: 'Status', type: 'single_choice', options: opts('Not started', 'In progress', 'Completed') },
    { key: 'owner.emailId', label: 'Owner', type: 'user' },
    { key: 'fields.cf_tier', label: 'Customer Tier', type: 'single_choice', custom: true, options: opts('Platinum', 'Gold', 'Silver') },
  ] },
  phase: { label: 'Phase', fields: [
    { key: 'phaseName', label: 'Name', type: 'single_choice' },
    { key: 'status.label', label: 'Status', type: 'single_choice', options: opts('Not started', 'In progress', 'Completed') },
    { key: 'startDate', label: 'Start date', type: 'date' }, { key: 'dueDate', label: 'Due date', type: 'date' },
  ] },
  task: { label: 'Task', fields: MOCK_TASK_SCHEMA },
  subtask: { label: 'Sub-task', fields: [...MOCK_TASK_SCHEMA, { key: 'parent.taskName', label: 'Parent task', type: 'text' }] },
};
const MOCK_RULE_OPERATORS = {
  text: ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'is_empty', 'is_not_empty'],
  single_choice: ['eq', 'neq', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  multi_choice: ['contains', 'not_contains', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  user: ['eq', 'neq', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  date: ['eq', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'],
  yes_no: ['eq'],
};
function mockSyncRuleOptions(payload: Record<string, unknown>) {
  const out: Record<string, unknown> = {
    task_statuses: ['To do', 'In progress', 'Blocked', 'Completed'],
    phases: MOCK_PHASES.map((p) => p.phaseName),
    users: [{ email: 'priya@acme.example', name: 'Priya S.' }, { email: 'rachel@acme.example', name: 'Rachel K.' }, { email: 'sam@acme.example', name: 'Sam K.' }],
    custom_field_options: {}, jira_statuses: ['To Do', 'In Progress', 'In Review', 'Done'], jira_labels: ['customer-facing', 'rocketlane', 'tech-debt'],
    projects: MOCK_RULE_PROJECTS, schema: MOCK_RULE_SCHEMA, operators: MOCK_RULE_OPERATORS,
  };
  if (payload.include_tasks) {
    const p = MOCK_RULE_PROJECTS.find((x) => x.id === String(payload.rl_project_id)) ?? MOCK_RULE_PROJECTS[0]!;
    out.project = { projectId: Number(p.id), projectName: p.name, status: { label: 'In progress' }, owner: { emailId: 'priya@acme.example' }, fields: [{ fieldId: 'cf_tier', fieldValue: 'Gold', fieldValueLabel: 'Gold' }] };
    out.phase_records = MOCK_PHASES;
    out.tasks = [
      mockTask(1, 'Kickoff call', 'Completed', 'Kickoff', ['priya@acme.example'], '2026-12-02'),
      mockTask(2, 'Set up SSO', 'In progress', 'Engineering setup', ['rachel@acme.example'], '2026-12-18', 'Backend'),
      mockTask(3, 'Build the data connector', 'To do', 'Engineering setup', ['sam@acme.example', 'rachel@acme.example'], '2027-01-08', 'Integrations'),
      mockTask(4, 'Import historical data', 'To do', 'Data migration', ['sam@acme.example'], '2027-01-20', 'Data'),
      mockTask(5, 'Go-live checklist', 'Blocked', 'Go-live', [], null),
    ];
    out.subtasks = [
      mockTask(6, 'Configure SAML', 'To do', 'Engineering setup', ['rachel@acme.example'], '2026-12-16', undefined, { taskId: 2, taskName: 'Set up SSO' }),
      mockTask(7, 'Load sample records', 'To do', 'Data migration', ['sam@acme.example'], '2027-01-15', undefined, { taskId: 4, taskName: 'Import historical data' }),
    ];
  }
  return out;
}

/** What the mock's "Search Jira Work Items" finds (any space): a few Epics and a Customer Implementation. */
export const MOCK_WORK_ITEMS = [
  { id: '10046', key: 'SCRUM-7', summary: 'All customers', work_type_id: '10101', work_type: 'Epic' },
  { id: '10052', key: 'SCRUM-12', summary: 'Acme onboarding', work_type_id: '10101', work_type: 'Epic' },
  { id: '10071', key: 'SCRUM-31', summary: 'Acme phase 2', work_type_id: '10101', work_type: 'Epic' },
  { id: '10080', key: 'SCRUM-40', summary: 'Globex rollout', work_type_id: '10102', work_type: 'Customer Implementation' },
];
/** Like the live workflow: work_type_id filters, query is a prefix of a summary word or an exact key. */
export function mockSearchWorkItems(payload: Record<string, unknown>) {
  const wt = typeof payload.work_type_id === 'string' ? payload.work_type_id : '';
  const q = typeof payload.query === 'string' ? payload.query.trim().toLowerCase() : '';
  const items = MOCK_WORK_ITEMS.filter((i) => (!wt || i.work_type_id === wt)
    && (!q || i.key.toLowerCase() === q || i.summary.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || i.summary.toLowerCase().startsWith(q)));
  return { items: items.map(({ work_type_id: _w, ...i }) => ({ ...i, label: `${i.key} — ${i.summary}` })), has_more: false };
}

/** What the mock's Jira workflows return: the fake Jira's spaces and their work types (levels as Jira's hierarchy reports them). */
export const MOCK_JIRA_SPACES = [
  { name: 'Hello RocketLane Jira Space (SCRUM)', value: '10000', types: [
    { id: '10100', name: 'Initiative', level: 2 }, { id: '10101', name: 'Epic', level: 1 }, { id: '10102', name: 'Customer Implementation', level: 1 },
    { id: '10103', name: 'Story', level: 0 }, { id: '10104', name: 'Task', level: 0 }, { id: '10105', name: 'Bug', level: 0 }, { id: '10106', name: 'Sub-task', level: -1, is_subtask: true },
  ] },
  { name: 'Customer Onboarding (COM2)', value: '10002', types: [
    { id: '10201', name: 'Epic', level: 1 }, { id: '10202', name: 'Task', level: 0 }, { id: '10203', name: 'Subtask', level: -1, is_subtask: true },
  ] },
] as const satisfies ReadonlyArray<{ name: string; value: string; types: ReadonlyArray<JiraWorkType> }>;
const mockWorkTypes = (spaceId: unknown): JiraWorkType[] => (MOCK_JIRA_SPACES.find((x) => x.value === String(spaceId))?.types ?? []).map((t) => ({ is_subtask: false, ...t }));

/** Runs the mock project's Jira workflows; anything else fails like a workflow with no response node. */
function runMockWorkflow(workflowId: string, payload: Record<string, unknown>): { ok: true; output: unknown } | { ok: false; error: string } {
  const name = MOCK_PROJECT_WORKFLOWS.find((w) => w.id === workflowId)?.name;
  if (name === 'Jira Spaces Data Source') return { ok: true, output: MOCK_JIRA_SPACES.map(({ name: n, value }) => ({ name: n, value })) };
  if (name === 'Jira Work Types API') {
    if (!MOCK_JIRA_SPACES.some((x) => x.value === String(payload.space_id))) return { ok: false, error: `Space ${String(payload.space_id)} was not found in Jira` };
    return { ok: true, output: { space_id: String(payload.space_id), work_types: mockWorkTypes(payload.space_id) } };
  }
  if (name === 'Jira Structure Validate API') {
    const sel: StructureSelection = { project: String(payload.project ?? ''), phase: String(payload.phase ?? ''), task: String(payload.task ?? ''), subtask: String(payload.subtask ?? '') };
    const errors = validateStructure(mockWorkTypes(payload.space_id), sel);
    return { ok: true, output: { valid: errors.length === 0, errors, structure: sel } };
  }
  if (name === 'Jira Field Mapping Options API') return { ok: true, output: mockFieldMappingOptions(mockWorkTypes(payload.space_id), payload) };
  if (name === 'Jira Field Mapping Validate API') return { ok: true, output: mockValidateFieldMapping(mockWorkTypes(payload.space_id), payload) };
  if (name === 'Search Jira Work Items') return { ok: true, output: mockSearchWorkItems(payload) };
  if (name === 'Jira Sync Rules Options API') return { ok: true, output: mockSyncRuleOptions(payload) };
  if (name === 'Jira Status Values API') return { ok: true, output: MOCK_STATUS_VALUES };
  if (name === 'Rocketlane Jira Work Item ID API') {
    // The mock keeps each project's "Jira Work Item ID" in memory.
    const pid = String(payload.project_id ?? '');
    if (!['get', 'set'].includes(String(payload.action)) || !/^\d{1,20}$/.test(pid)) return { ok: true, output: { ok: false, error: { code: 'BAD_REQUEST', message: 'action must be get or set and project_id digits' } } };
    if (payload.action === 'set') { if (payload.work_item_id == null) MOCK_PROJECT_ITEMS.delete(pid); else MOCK_PROJECT_ITEMS.set(pid, String(payload.work_item_id)); }
    return { ok: true, output: { ok: true, project_id: pid, field_id: 'mock', work_item_id: MOCK_PROJECT_ITEMS.get(pid) ?? null } };
  }
  return { ok: false, error: 'This workflow has nothing to return' };
}
const mockProject = (): RefoldProject => ({
  _id: MOCK_PROJECT_ID, project_name: MOCK_PROJECT_NAME, project_slug: 'rocketlane---jira-integration', environment: 'test', access_type: 'multi_tenant', is_published: false,
  allowed_applications: ['jira', 'rocketlane', 'salesforce', 'hibob'], project_config_settings: { config_fields: MOCK_PROJECT_FIELDS }, pages: [], updatedAt: '2026-12-01T10:00:00.000Z',
});
export const MOCK_JIRA_ACTIONS: ActionDef[] = ['httprequest', 'list_projects', 'get_project', 'get_project_issue_type_hierarchy', 'list_all_issue_types', 'search_fields', 'get_create_field_metadata',
  'list_statuses', 'get_project_statuses', 'get_issue', 'search_issues_jql', 'bulk_fetch_issues', 'create_issue', 'update_issue', 'delete_issue', 'get_available_transitions',
  'transition_issue', 'assign_issue', 'find_users', 'get_user', 'get_current_user', 'get_instance_info', 'get_all_resolutions'].map((id) => ({ name: id.replace(/_/g, ' '), action_id: id, operationId: id }));

interface OAuthCode { accountId: string; slug: string; site?: string; authProfileId?: string; connectionId?: string; expiresAt: number; used: boolean }
interface MockState {
  accounts: Record<string, { name: string; createdAt: string; updatedAt: string; connections: Record<string, ConnectedAccount[]> }>;
  /** Single-use codes behind `/__refold/oauth/:code`; opening one turns it into a consent session. */
  oauthCodes: Record<string, OAuthCode>;
  oauthSessions: Record<string, OAuthCode>;
  configs: Record<string, MockConfigDoc>;
  seq: number;
}
const emptyState = (): MockState => ({ accounts: {}, oauthCodes: {}, oauthSessions: {}, configs: {}, seq: 0 });
const rand = (n = 24) => randomBytes(n).toString('base64url');
const iso = (ms = Date.now()) => new Date(ms).toISOString();

export class MockStore {
  constructor(private app: HasDb) {}
  async load(): Promise<MockState> {
    const row = await this.app.db.query.settings.findFirst({ where: eq(schema.settings.key, MOCK_KEY) });
    return { ...emptyState(), ...((row?.value as Partial<MockState> | undefined) ?? {}) };
  }
  async save(s: MockState) {
    await this.app.db.insert(schema.settings).values({ key: MOCK_KEY, value: s }).onConflictDoUpdate({ target: schema.settings.key, set: { value: s } });
  }
}

function account(state: MockState, id: string, name?: string) {
  let a = state.accounts[id];
  if (!a) {
    const connections: Record<string, ConnectedAccount[]> = {};
    for (const app of MOCK_CATALOG.filter((c) => c.initial)) {
      connections[app.slug] = [connected(app, 1, '2026-11-02T10:00:00.000Z', state)];
      if (app.slug === 'hubspot') connections[app.slug]!.push({ ...connected(app, 2, '2026-11-03T10:00:00.000Z', state), status: 'expired' });
    }
    a = state.accounts[id] = { name: name ?? id, createdAt: '2026-11-02T10:00:00.000Z', updatedAt: '2026-11-02T10:00:00.000Z', connections };
  }
  return a;
}
function connected(app: CatalogApp, n: number, at: string, state: MockState, identifier?: string, profile?: ConnectProfile): ConnectedAccount {
  state.seq += 1;
  return {
    connection_id: `conn_${app.slug}_${state.seq}`,
    ...(profile ? { auth_profile_id: profile.id, auth_profile_name: profile.name } : {}),
    identifier: identifier ?? `${app.slug}-account-${n}@rocketlane.example`,
    auth_type: app.auth_type, connectedAt: at, status: 'active',
  };
}
const view = (id: string, a: MockState['accounts'][string]): LinkedAccount => ({
  _id: `mock_${id}`, account_id: id, name: a.name, environment: 'test', createdAt: a.createdAt, updatedAt: a.updatedAt,
  integrations: Object.entries(a.connections).flatMap(([slug, l]) => l.map((c) => ({ slug, ...c }))),
});
const item = (c: CatalogApp, a: MockState['accounts'][string]): ApplicationItem => ({
  slug: c.slug, name: c.name, auth_type: c.auth_type,
  connected: (a.connections[c.slug]?.length ?? 0) > 0,
  ...(c.multi ? { has_multi_auth_enabled: true } : {}),
  connected_accounts: a.connections[c.slug] ?? [],
});

/** Adds a connection, or refreshes the one named by `connectionId` (Reconnect). */
function upsertConnection(state: MockState, accountId: string, cat: CatalogApp, o: { connectionId?: string; authProfileId?: string; identifier?: string; site?: string }) {
  const a = account(state, accountId);
  const list = a.connections[cat.slug] ?? [];
  const profile = cat.profiles?.find((p) => p.id === o.authProfileId);
  if (o.connectionId) {
    const cur = list.find((c) => c.connection_id === o.connectionId);
    if (!cur) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find connection "${o.connectionId}"`);
    cur.connectedAt = iso(); cur.status = 'active';
    if (o.identifier) cur.identifier = o.identifier;
    if (o.site) cur.site_name = o.site;
  } else {
    const fresh = { ...connected(cat, list.length + 1, iso(), state, o.identifier, profile), ...(o.site ? { site_name: o.site } : {}) };
    a.connections[cat.slug] = cat.multi ? [...list, fresh] : [fresh];
  }
  a.updatedAt = iso();
}

/** In-process Refold: same interface as the live client, no network. State lives in the settings table. */
export class MockRefold implements RefoldBackend {
  private store: MockStore;
  constructor(private app: HasDb) { this.store = new MockStore(app); }

  async upsertLinkedAccount(id: string, name: string) {
    const s = await this.store.load();
    const isNew = !s.accounts[id];
    const a = account(s, id, name);
    a.name = name; if (!isNew) a.updatedAt = iso();
    await this.store.save(s);
    return { ...view(id, a), new_account: isNew };
  }

  async getLinkedAccount(id: string) {
    const s = await this.store.load();
    const a = account(s, id);
    await this.store.save(s);
    return view(id, a);
  }

  async listApplications(id: string): Promise<ApplicationItem[]> {
    const s = await this.store.load();
    const a = account(s, id);
    await this.store.save(s);
    return MOCK_CATALOG.map((c) => item(c, a));
  }

  async getApplication(id: string, slug: string): Promise<ApplicationItem> {
    const cat = bySlug(slug);
    if (!cat) throw notFoundApp(slug);
    const s = await this.store.load();
    const a = account(s, id);
    await this.store.save(s);
    return item(cat, a);
  }

  async getConnectForm(_id: string, slug: string, authType?: string): Promise<ConnectForm> {
    const cat = bySlug(slug);
    if (!cat) throw notFoundApp(slug);
    if (authType && authType !== cat.auth_type) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `${cat.name} does not support the auth type "${authType}"`);
    return {
      slug, name: cat.name, authType: cat.auth_type, ...(cat.auth_type === 'oauth2' ? { grantType: 'authorization_code' } : {}),
      flow: cat.auth_type === 'oauth2' ? 'oauth' : 'credentials', fields: cat.fields ?? [], profiles: cat.profiles ?? [],
    };
  }

  async connect(id: string, form: ConnectForm, input: ConnectInput): Promise<ConnectResult> {
    const cat = bySlug(form.slug);
    if (!cat) throw notFoundApp(form.slug);
    const s = await this.store.load();
    const a = account(s, id);
    if (input.connectionId && !a.connections[cat.slug]?.some((c) => c.connection_id === input.connectionId)) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find connection "${input.connectionId}"`);
    if (form.flow === 'credentials') {
      upsertConnection(s, id, cat, { connectionId: input.connectionId, authProfileId: input.authProfileId });
      await this.store.save(s);
      return { connected: true };
    }
    const now = Date.now();
    for (const [k, c] of Object.entries(s.oauthCodes)) if (c.expiresAt < now - CODE_TTL_MS) delete s.oauthCodes[k];
    for (const [k, c] of Object.entries(s.oauthSessions)) if (c.expiresAt < now - CODE_TTL_MS) delete s.oauthSessions[k];
    const code = rand(32);
    s.oauthCodes[code] = { accountId: id, slug: cat.slug, site: input.fields.site_name, authProfileId: input.authProfileId, connectionId: input.connectionId, expiresAt: now + CODE_TTL_MS, used: false };
    await this.store.save(s);
    return { authUrl: `/__refold/oauth/${code}` };
  }

  async deleteIntegration(id: string, slug: string, opts: DeleteOptions = {}) {
    if (!bySlug(slug)) throw notFoundApp(slug);
    const s = await this.store.load();
    const a = account(s, id);
    const list = a.connections[slug] ?? [];
    if (list.length > 1 && !opts.connectionId) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', 'Refold rejected the request: connection_id is required when several connections exist');
    if (opts.connectionId) {
      const next = list.filter((c) => c.connection_id !== opts.connectionId);
      if (next.length === list.length) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find connection "${opts.connectionId}"`);
      if (next.length) a.connections[slug] = next; else delete a.connections[slug];
    } else delete a.connections[slug];
    a.updatedAt = iso();
    await this.store.save(s);
    return view(id, a);
  }

  // ---------------------------------------------------------------- actions (mock mode uses the fake Jira, so nothing is executed)
  async listActions(_id: string, slug: string): Promise<ActionDef[]> {
    if (!bySlug(slug)) throw notFoundApp(slug);
    return slug === 'jira' ? MOCK_JIRA_ACTIONS : [];
  }
  async getActionSchema(_id: string, slug: string, actionId: string): Promise<ActionParamDef[]> {
    if (slug !== 'jira' || !MOCK_JIRA_ACTIONS.some((a) => a.action_id === actionId)) throw notFoundApp(slug);
    return [];
  }
  async executeAction(): Promise<ActionResult> {
    throw new RefoldError(400, 'REFOLD_BAD_REQUEST', 'Actions are not executed in mock mode: Jira is served by the fake Jira');
  }

  // ---------------------------------------------------------------- projects
  private cfgKey = (id: string, projectId: string, configId: string) => `${id}|${projectId}|${configId}`;
  private known(projectId: string) {
    if (projectId !== MOCK_PROJECT_ID) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the project "${projectId}"`);
  }
  private view(d: MockConfigDoc): ProjectConfig {
    const field = (f: (typeof MOCK_PROJECT_FIELDS)[number], values: Record<string, unknown>) => normaliseField({ ...f, ...(f._id in values ? { value: values[f._id] } : {}) });
    return normaliseProjectConfig({
      project_id: d.project_id, config_id: d.config_id, connections: d.connections, pages: [], field_errors: [],
      fields: MOCK_PROJECT_FIELDS.map((f) => field(f, d.fields)),
      workflows: MOCK_PROJECT_WORKFLOWS.map((w) => ({ ...w, enabled: d.workflows[w.id]?.enabled ?? false, fields: w.fields.map((f) => field(f, d.workflows[w.id]?.fields ?? {})) })),
    });
  }

  async listProjects(_id: string, q: { search?: string } = {}): Promise<RefoldProject[]> {
    const s = (q.search ?? '').trim().toLowerCase();
    return mockProject().project_name.toLowerCase().includes(s) ? [mockProject()] : [];
  }
  async getProject(_id: string, projectId: string): Promise<RefoldProject> { this.known(projectId); return mockProject(); }
  async listProjectWorkflows(_id: string, projectId: string): Promise<ProjectWorkflowDef[]> { this.known(projectId); return MOCK_PROJECT_WORKFLOWS.map(normaliseWorkflowDef); }
  async listProjectConfigIds(id: string, projectId: string): Promise<string[]> {
    this.known(projectId);
    const s = await this.store.load();
    return Object.entries(s.configs).filter(([k, c]) => k.startsWith(`${id}|`) && c.project_id === projectId).map(([, c]) => c.config_id);
  }
  async getProjectConfig(id: string, projectId: string, configId?: string): Promise<ProjectConfig> {
    this.known(projectId);
    const cid = configId || id;
    const d = (await this.store.load()).configs[this.cfgKey(id, projectId, cid)];
    if (!d) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the config "${cid}"`);
    return this.view(d);
  }
  async getOrCreateProjectConfig(id: string, projectId: string, opts: { configId?: string; connections?: Record<string, string | null> } = {}): Promise<ProjectConfig> {
    this.known(projectId);
    const cid = opts.configId || id;
    const s = await this.store.load();
    const k = this.cfgKey(id, projectId, cid);
    s.configs[k] ??= { project_id: projectId, config_id: cid, connections: { ...(opts.connections ?? {}) }, fields: {}, workflows: {} };
    await this.store.save(s);
    return this.view(s.configs[k]!);
  }
  async putProjectConfig(id: string, req: PutProjectConfigRequest): Promise<ProjectConfig> {
    this.known(req.projectId);
    const s = await this.store.load();
    const d = s.configs[this.cfgKey(id, req.projectId, req.configId)];
    if (!d) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the config "${req.configId}"`);
    // Like Refold: only fields the project declares are kept, and the set is replaced.
    const declared = new Set(MOCK_PROJECT_FIELDS.map((f) => f._id));
    d.fields = Object.fromEntries(Object.entries(req.fields).filter(([f]) => declared.has(f)));
    d.workflows = {};
    for (const w of req.workflows) {
      const def = MOCK_PROJECT_WORKFLOWS.find((x) => x.id === w.id);
      if (def) d.workflows[w.id] = { enabled: w.enabled, fields: Object.fromEntries(Object.entries(w.fields ?? {}).filter(([f]) => def.fields.some((x) => x._id === f))) };
    }
    if (req.connections) d.connections = { ...d.connections, ...req.connections };
    await this.store.save(s);
    return this.view(d);
  }
  async setProjectWorkflowEnabled(id: string, projectId: string, configId: string, workflowId: string, enabled: boolean): Promise<void> {
    this.known(projectId);
    const s = await this.store.load();
    const d = s.configs[this.cfgKey(id, projectId, configId)];
    if (!d) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the config "${configId}"`);
    if (!MOCK_PROJECT_WORKFLOWS.some((w) => w.id === workflowId)) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the workflow "${workflowId}"`);
    d.workflows[workflowId] = { enabled, fields: d.workflows[workflowId]?.fields ?? {} };
    await this.store.save(s);
  }
  async listExecutions(): Promise<ExecutionItem[]> { return []; }

  private runs = new Map<string, ExecutionDoc>();
  async executeWorkflow(_id: string, projectId: string, workflowId: string, payload: Record<string, unknown>, opts: ExecuteOptions = {}): Promise<WorkflowRun> {
    this.known(projectId);
    if (!MOCK_PROJECT_WORKFLOWS.some((w) => w.id === workflowId)) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the workflow "${workflowId}"`);
    const r = runMockWorkflow(workflowId, payload);
    const executionId = `mock-exec-${randomBytes(6).toString('hex')}`;
    this.runs.set(executionId, r.ok
      ? { status: 'COMPLETED', nodes: [{ node_type: 'start', node_status: 'Success' }, { node_type: 'response', node_name: 'Return', node_status: 'Success', latest_output: r.output }] }
      : { status: 'FAILED', nodes: [{ node_type: 'start', node_status: 'Success' }, { node_type: 'jira', node_name: 'Call Jira', node_status: 'Errored', latest_output: { message: r.error } }] });
    // sync_execution: the result comes back with the call.
    if (opts.syncMs) return r.ok ? { executionId, returnValue: r.output } : { executionId, errored: true, error: { message: r.error } };
    return { executionId };
  }
  async getExecution(_id: string, executionId: string): Promise<ExecutionDoc> {
    const d = this.runs.get(executionId);
    if (!d) throw new RefoldError(404, 'REFOLD_NOT_FOUND', 'Execution not found');
    return d;
  }
}

// ---------------------------------------------------------------- consent page (stands in for the provider's authorization screen)

export type OpenResult = { ok: true; sessionId: string; name: string; site?: string; reconnect: boolean } | { ok: false };

/** Opening the page spends the code (single use) and starts a consent session. */
export async function openOAuthCode(app: HasDb, code: string): Promise<OpenResult> {
  const store = new MockStore(app);
  const s = await store.load();
  const c = s.oauthCodes[code];
  if (!c || c.used || c.expiresAt < Date.now()) return { ok: false };
  c.used = true;
  const sessionId = rand(24);
  s.oauthSessions[sessionId] = { ...c, expiresAt: Date.now() + CODE_TTL_MS };
  await store.save(s);
  return { ok: true, sessionId, name: bySlug(c.slug)?.name ?? c.slug, site: c.site, reconnect: Boolean(c.connectionId) };
}

/** Authorize: the connection becomes active. Deny: nothing changes. Returns false for an unknown or expired session. */
export async function finishOAuthSession(app: HasDb, sessionId: string, approve: boolean): Promise<boolean> {
  const store = new MockStore(app);
  const s = await store.load();
  const sess = s.oauthSessions[sessionId];
  if (!sess || sess.expiresAt < Date.now()) return false;
  delete s.oauthSessions[sessionId];
  if (approve) {
    const cat = bySlug(sess.slug)!;
    upsertConnection(s, sess.accountId, cat, { connectionId: sess.connectionId, authProfileId: sess.authProfileId, identifier: `mock-user@${sess.site || `${sess.slug}.example`}`, site: sess.site });
  }
  await store.save(s);
  if (approve && sess.slug === 'jira') await (await import('./jira-connection.js')).onJiraConnectionChanged(app.db);   // the fake Jira follows the Refold connection
  return true;
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const PAGE_CSS = `*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f7f9;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f2430}
.card{width:420px;max-width:92vw;background:#fff;border:1px solid #eceef2;border-radius:12px;box-shadow:0 2px 12px rgba(20,24,40,.06);padding:28px}
.brand{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#6b7280;font-weight:600}
h1{font-size:20px;margin:16px 0 4px}p{margin:0 0 8px;color:#6b7280}.row{display:flex;gap:10px;margin-top:20px}
button{font:inherit;font-weight:600;border-radius:8px;padding:9px 16px;cursor:pointer;border:1px solid #d9dce3;background:#fff;color:#1f2430}
button.primary{background:#5b5bd6;border-color:#5b5bd6;color:#fff}.note{font-size:12px;color:#9ca3af;margin-top:20px}`;
const shell = (title: string, inner: string, testid: string, script = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body><main class="card" data-testid="${testid}"><div class="brand">Mock OAuth consent</div>${inner}<div class="note">A local stand-in for a provider's authorization screen. No real service is contacted.</div></main>${script}</body></html>`;

export function consentPage(o: Extract<OpenResult, { ok: true }>): string {
  return shell(`Authorize ${o.name}`, `<h1>Authorize ${esc(o.name)}</h1><p>Rocketlane is asking for access to ${esc(o.name)}${o.site ? ` on <b>${esc(o.site)}</b>` : ''}.</p>${o.reconnect ? '<p>This renews an existing connection.</p>' : ''}
<form method="post" class="row"><button class="primary" type="submit" formaction="/__refold/oauth/${esc(o.sessionId)}/authorize">Authorize</button><button type="submit" formaction="/__refold/oauth/${esc(o.sessionId)}/deny">Deny</button></form>`, 'mock-oauth-consent');
}
export const connectedPage = () => shell('Connected', '<h1>Connected</h1><p>Connected — you can close this window.</p>', 'mock-oauth-done', '<script>window.close()</script>');
export const deniedPage = () => shell('Denied', '<h1>Authorization denied</h1><p>Nothing was connected. You can close this window.</p>', 'mock-oauth-denied');
export const expiredPage = () => shell('Link expired', '<h1>This link is no longer valid</h1><p>Authorization links are single-use and expire after 5 minutes. Go back to Rocketlane and start again.</p>', 'mock-oauth-expired');
