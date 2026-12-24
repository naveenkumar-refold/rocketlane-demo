import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A local fake of Refold + Jira-behind-Refold for tests (never the real services). Jira payloads follow the REST v3 shapes.
 * Every request is recorded in `seen`.
 */
export interface Seen { method: string; path: string; query: Record<string, string>; headers: http.IncomingHttpHeaders; body: any }
export interface JiraIssue { id: string; key: string; summary: string; description: any; status: string; assignee: { accountId: string; displayName: string; emailAddress: string } | null; priority: string; labels: string[]; duedate: string | null; start: string | null; parent: string | null; type: string; created: string; updated: string }

export const KEY = 'tk_fake_live_key_9999';
export const ACCOUNT = 'rocketlane-acme';
export const CONNECTION = 'conn_jira_test_1';
export const SITE_URL = 'https://acme-test.atlassian.net';
/** The Jira admin the app's webhook calls authenticate as (basic auth). */
export const FAKE_JIRA_ADMIN = { email: 'jira-admin@acme-test.example', token: 'fake-jira-admin-token' };
export const START_FIELD = 'customfield_10015';

/** The fake Refold project (fake ids): its config fields and workflows, as the real project shape declares them. */
export const PROJECT_ID = '64aaaaaaaaaaaaaaaaaaaaa1';
export const PROJECT_NAME = 'Rocketlane - Jira Integration';
export const FIELD_IDS = { setup_mode: '64cccccccccccccccccccc01', jira_space: '64cccccccccccccccccccc02', structure_mapping: '64cccccccccccccccccccc03', field_mappings: '64cccccccccccccccccccc04', value_mappings: '64cccccccccccccccccccc05', rocketlane_project_id: '64cccccccccccccccccccc06', sync_comments: '64cccccccccccccccccccc07' };
export const STRUCTURE_FIELD_IDS = { project: '64cccccccccccccccccccc08', phase: '64cccccccccccccccccccc09', task: '64cccccccccccccccccccc10', subtask: '64cccccccccccccccccccc11' };
export const JIRA_SETUP_FIELD_ID = '64cccccccccccccccccccc16';
export const PROJECT_ITEM_FIELD_IDS = { mode: '64cccccccccccccccccccc17', shared: '64cccccccccccccccccccc18' };
export const SYNC_RULE_FIELD_IDS = { rl_to_jira: '64cccccccccccccccccccc19', jira_to_rl: '64cccccccccccccccccccc20' };
export const FIELD_MAPPING_FIELD_IDS = { project: '64cccccccccccccccccccc12', phase: '64cccccccccccccccccccc13', task: '64cccccccccccccccccccc14', subtask: '64cccccccccccccccccccc15' };
/** Workflows run on demand (execute + poll the execution). */
export const RUN_WORKFLOW_IDS = { spaces: '64dddddddddddddddddddd03', work_types: '64dddddddddddddddddddd04', validate: '64dddddddddddddddddddd05', field_options: '64dddddddddddddddddddd06', field_validate: '64dddddddddddddddddddd07', search: '64dddddddddddddddddddd08', work_item: '64dddddddddddddddddddd09', rule_options: '64dddddddddddddddddddd10', status_values: '64dddddddddddddddddddd11' };
/** "Search Jira Work Items" of the fake: two Epics (30006) and a Task (30009) in space 20001. */
export const FAKE_WORK_ITEMS = [
  { id: '50001', key: 'ACME-1', summary: 'All customers', label: 'ACME-1 — All customers', work_type: 'Epic', work_type_id: '30006' },
  { id: '50002', key: 'ACME-2', summary: 'Acme onboarding', label: 'ACME-2 — Acme onboarding', work_type: 'Epic', work_type_id: '30006' },
  { id: '50003', key: 'ACME-3', summary: 'Acme task', label: 'ACME-3 — Acme task', work_type: 'Task', work_type_id: '30009' },
];
const RUN_WORKFLOWS = [
  { id: RUN_WORKFLOW_IDS.spaces, name: 'Jira Spaces Data Source' }, { id: RUN_WORKFLOW_IDS.work_types, name: 'Jira Work Types API' }, { id: RUN_WORKFLOW_IDS.validate, name: 'Jira Structure Validate API' },
  { id: RUN_WORKFLOW_IDS.field_options, name: 'Jira Field Mapping Options API' }, { id: RUN_WORKFLOW_IDS.field_validate, name: 'Jira Field Mapping Validate API' },
  { id: RUN_WORKFLOW_IDS.search, name: 'Search Jira Work Items' }, { id: RUN_WORKFLOW_IDS.work_item, name: 'Rocketlane Jira Work Item ID API' },
  { id: RUN_WORKFLOW_IDS.rule_options, name: 'Jira Sync Rules Options API' }, { id: RUN_WORKFLOW_IDS.status_values, name: 'Jira Status Values API' },
];
/** "Rocketlane Jira Work Item ID API" of the fake: get / set the project field, answering { ok, ... } like the real workflow. */
function fakeWorkItem(f: FakeRefold, b: any) {
  const fail = (code: string, message: string) => ({ ok: false, error: { code, message } });
  if (!['get', 'set'].includes(b.action) || !/^\d{1,20}$/.test(String(b.project_id))) return fail('BAD_REQUEST', 'action must be get or set and project_id digits');
  if (f.opts.noWorkItemField) return fail('FIELD_MISSING', 'Create a text project field named Jira Work Item ID in Rocketlane.');
  if (b.action === 'set') {
    if (b.work_item_id !== null && !/^\d{1,20}$/.test(String(b.work_item_id))) return fail('BAD_REQUEST', 'work_item_id must be digits or null');
    if (b.work_item_id === null) f.projectItems.delete(b.project_id); else f.projectItems.set(b.project_id, b.work_item_id);
  }
  return { ok: true, project_id: b.project_id, field_id: '777', work_item_id: f.projectItems.get(b.project_id) ?? null };
}
/** "Jira Field Mapping Options API" of the fake: a small task-level answer in the live shape. */
export const fakeFieldOptions = (b: any, mapped = true) => ({
  level: b.level, mapped, work_type_id: b.work_type_id,
  rocketlane_fields: [{ id: 'taskName', name: 'Task name', type: 'text', custom: false }, { id: 'dueDate', name: 'Due date', type: 'date', custom: false }, { id: 'cf_1', name: 'At Risk', type: 'yes_no', custom: true }],
  jira_fields: mapped ? [{ id: 'summary', name: 'Summary', type: 'text', required: true, read_only: false, custom: false }, { id: 'duedate', name: 'Due date', type: 'date', required: false, read_only: false, custom: false },
    { id: 'labels', name: 'Labels', type: 'labels', required: false, read_only: false, custom: false }] : [],
  compatibility: { text: ['text', 'url', 'labels'], date: ['date', 'datetime'], yes_no: ['select', 'multi_select'] },
  defaults: mapped ? [{ rl: 'taskName', jira: 'summary', direction: 'both' }, { rl: 'dueDate', jira: 'duedate', direction: 'both' }] : [],
  warnings: [],
});
export const FAKE_SPACES = [{ name: 'My PM Team (KAN)', value: '20001' }, { name: 'Other Space (OTH)', value: '20002' }];
export const FAKE_WORK_TYPES: Record<string, Array<{ id: string; name: string; level: number; is_subtask: boolean }>> = {
  '20001': [{ id: '30006', name: 'Epic', level: 1, is_subtask: false }, { id: '30008', name: 'Feature', level: 0, is_subtask: false }, { id: '30009', name: 'Task', level: 0, is_subtask: false }, { id: '30007', name: 'Subtask', level: -1, is_subtask: true }],
  '20002': [{ id: '40001', name: 'Task', level: 0, is_subtask: false }, { id: '40002', name: 'Sub-task', level: -1, is_subtask: true }],
};
export const WORKFLOW_IDS_FAKE = { rocketlane_to_jira: '64dddddddddddddddddddd01', jira_to_rocketlane: '64dddddddddddddddddddd02' };
export const RULES_FIELD_IDS = { rocketlane_to_jira: '64eeeeeeeeeeeeeeeeeeee01', jira_to_rocketlane: '64eeeeeeeeeeeeeeeeeeee02' };
const FIELD_DEFS: Array<{ _id: string; name: string; type: string }> = [
  { _id: FIELD_IDS.setup_mode, name: 'Setup Mode', type: 'select' }, { _id: FIELD_IDS.jira_space, name: 'Jira Space', type: 'text' },
  { _id: FIELD_IDS.structure_mapping, name: 'Structure Mapping', type: 'text' }, { _id: FIELD_IDS.field_mappings, name: 'Field Mappings', type: 'text' },
  { _id: FIELD_IDS.value_mappings, name: 'Value Mappings', type: 'text' }, { _id: FIELD_IDS.rocketlane_project_id, name: 'Rocketlane Project ID', type: 'text' },
  { _id: FIELD_IDS.sync_comments, name: 'Sync comments', type: 'boolean' },
  { _id: STRUCTURE_FIELD_IDS.project, name: 'Project Work Type', type: 'text' }, { _id: STRUCTURE_FIELD_IDS.phase, name: 'Phase Work Type', type: 'text' },
  { _id: STRUCTURE_FIELD_IDS.task, name: 'Task Work Type', type: 'text' }, { _id: STRUCTURE_FIELD_IDS.subtask, name: 'Subtask Work Type', type: 'text' },
  { _id: FIELD_MAPPING_FIELD_IDS.project, name: 'Project Field Mapping', type: 'json' }, { _id: FIELD_MAPPING_FIELD_IDS.phase, name: 'Phase Field Mapping', type: 'json' },
  { _id: FIELD_MAPPING_FIELD_IDS.task, name: 'Task Field Mapping', type: 'json' }, { _id: FIELD_MAPPING_FIELD_IDS.subtask, name: 'Subtask Field Mapping', type: 'json' },
  { _id: JIRA_SETUP_FIELD_ID, name: 'Jira Setup', type: 'select' },
  { _id: PROJECT_ITEM_FIELD_IDS.mode, name: 'Project Work Item Mode', type: 'select' }, { _id: PROJECT_ITEM_FIELD_IDS.shared, name: 'Shared Project Work Item', type: 'text' },
  { _id: SYNC_RULE_FIELD_IDS.rl_to_jira, name: 'Jira Sync Rules', type: 'json' }, { _id: SYNC_RULE_FIELD_IDS.jira_to_rl, name: 'Jira to Rocketlane Sync Rules', type: 'json' },
];
const WORKFLOW_DEFS = [
  { id: WORKFLOW_IDS_FAKE.rocketlane_to_jira, name: 'Rocketlane to Jira', rules: RULES_FIELD_IDS.rocketlane_to_jira }, { id: WORKFLOW_IDS_FAKE.jira_to_rocketlane, name: 'Jira to Rocketlane', rules: RULES_FIELD_IDS.jira_to_rocketlane },
];

const STATUSES = [['To Do', 'new'], ['In Progress', 'indeterminate'], ['Done', 'done']] as const;
const USERS = [{ accountId: 'acc-priya', displayName: 'Priya Raman', emailAddress: 'priya.raman@refold.example' }];

/** Real action parameter schemas (captured from a live org 2026-12-15): [all names, required names]. */
export const ACTION_SCHEMAS: Record<string, [string[], string[]]> = {
  create_issue: [['project_id', 'issuetype_id', 'summary', 'labels', 'assignee_id', 'parent_key', 'description', 'priority_id', 'reporter_id', 'security_id', 'fixVersions_id', 'components', 'additionalFields'], ['project_id', 'issuetype_id', 'summary']],
  find_users: [['query', 'maxResults'], ['query']],
  get_available_transitions: [['issueId', 'includeUnavailableTransitions'], ['issueId']],
  get_create_field_metadata: [['projectIdOrKey', 'issueTypeId'], ['projectIdOrKey', 'issueTypeId']],
  get_instance_info: [[], []],
  get_issue: [['issueId', 'fields', 'expand'], ['issueId']],
  get_project_issue_type_hierarchy: [['projectId'], ['projectId']],
  get_project_statuses: [['projectIdOrKey'], ['projectIdOrKey']],
  httprequest: [['method', 'base_url', 'url_path', 'body', 'query_string', 'headers', 'pagination', 'body_type', 'response_type', 'use_response_bucket', 'bucket_object_settings'], ['method']],
  list_projects: [['*'], []],
  search_issues_jql: [['jql', 'fields', 'nextPageToken', 'maxResults', 'expand'], ['jql']],
  transition_issue: [['issueId', 'transition_id', 'fields'], ['issueId', 'transition_id']],
  update_issue: [['issueId', 'labels', 'summary', 'fields', 'notifyUsers', 'returnIssue'], ['issueId']],
};

export interface FakeRefold {
  base: string; seen: Seen[]; issues: Map<string, JiraIssue>;
  /** Jira's admin webhooks (/rest/webhooks/1.0/webhook on the site, basic auth as FAKE_JIRA_ADMIN). */
  /** "Rocketlane Jira Work Item ID API": each Rocketlane project's field "Jira Work Item ID" (project id -> value). */
  projectItems: Map<string, string>;
  webhooks: Array<{ id: number; name: string; url: string; events: string[]; filters: Record<string, string>; enabled: boolean; excludeBody: boolean }>;
  /** Linked accounts upserted with PUT /api/v2/public/linked-account, by id. */
  linkedAccounts: Map<string, { name?: string; udf?: Record<string, string> }>;
  /** Project config store: key = configId. Values by field id. */
  configs: Map<string, { fields: Record<string, unknown>; workflows: Record<string, { enabled: boolean; fields: Record<string, unknown> }>; connections: Record<string, string | null> }>;
  /** `omitFields`: names the project does not declare; `omitWorkflows`: workflow names not declared; `noProject`: the project list is empty; `projectAccess`: 403 on config POST. */
  opts: { omitFields: string[]; omitWorkflows: string[]; noProject: boolean; putStatus: number | null; connected: boolean; failAction: Record<string, { http: number; data: any }>;
    /** Workflow runs: polls that answer RUNNING before COMPLETED; return the result with the execute call; make a run FAILED; the validate answer. */
    /** Merged into the "Jira Sync Rules Options API" answer (e.g. `schema`, `operators`, `project`, `phase_records`, `subtasks`). */
    ruleOptionsExtra: Record<string, unknown> | null;
    runningPolls: number; syncReturn: boolean; /** Answer as an older Refold would: no result with sync_execution (the caller polls). */ ignoreSync: boolean; failRun: string[]; validate: { valid: boolean; errors: string[] } | null;
    /** Field Mapping: replace the Options output; answer mapped:false; the Field Mapping Validate answer. (Fail a run with `failRun`.) */
    fieldOptions: unknown; fieldOptionsUnmapped: boolean; fieldValidate: unknown | ((body: any) => unknown);
    /** The Jira admin user lacks the Jira Administrators permission (403). */
    adminForbidden: boolean;
    /** Events this Jira site refuses (400 "Invalid event name", the first one only, like Jira). */
    invalidEvents: string[];
    /** Rocketlane has no project field "Jira Work Item ID" (the work item workflow answers FIELD_MISSING). */
    noWorkItemField: boolean };
  stamp: (n: number) => string;
  close: () => Promise<void>;
  reset: () => void;
}

export async function startFakeRefold(): Promise<FakeRefold> {
  let seq = 0;
  const f = {} as FakeRefold;
  f.seen = []; f.webhooks = []; f.projectItems = new Map(); f.issues = new Map(); f.configs = new Map(); f.linkedAccounts = new Map();
  f.opts = { omitFields: [], omitWorkflows: [], noProject: false, putStatus: null, connected: true, failAction: {}, runningPolls: 1, syncReturn: false, ignoreSync: false, failRun: [], validate: null, fieldOptions: undefined, fieldOptionsUnmapped: false, fieldValidate: null, adminForbidden: false, invalidEvents: [], noWorkItemField: false, ruleOptionsExtra: null };
  const runs = new Map<string, { polls: number; workflow: string; output: unknown; failed: boolean }>();
  f.stamp = (n) => new Date(Date.UTC(2026, 11, 10, 10, 0, 0) + n * 60_000).toISOString().replace('Z', '+0000');
  f.reset = () => { f.seen.length = 0; f.webhooks.length = 0; f.projectItems.clear(); f.issues.clear(); f.configs.clear(); f.linkedAccounts.clear(); seq = 0; f.opts = { omitFields: [], omitWorkflows: [], noProject: false, putStatus: null, connected: true, failAction: {}, runningPolls: 1, syncReturn: false, ignoreSync: false, failRun: [], validate: null, fieldOptions: undefined, fieldOptionsUnmapped: false, fieldValidate: null, adminForbidden: false, invalidEvents: [], noWorkItemField: false, ruleOptionsExtra: null }; runs.clear(); };

  const issueJson = (i: JiraIssue) => ({
    id: i.id, key: i.key, self: `https://api.atlassian.com/ex/jira/cloud-test/rest/api/3/issue/${i.id}`,
    fields: {
      summary: i.summary, description: i.description, status: { name: i.status, statusCategory: { key: STATUSES.find((s) => s[0] === i.status)![1] } },
      assignee: i.assignee, priority: { name: i.priority }, labels: i.labels, duedate: i.duedate, [START_FIELD]: i.start, parent: i.parent ? { key: i.parent } : undefined,
      issuetype: { name: i.type }, project: { key: 'KAN' }, created: i.created, updated: i.updated, resolutiondate: i.status === 'Done' ? i.updated : null,
    },
  });

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const u = new URL(req.url!, 'http://x');
      const raw = Buffer.concat(chunks).toString();
      const s: Seen = { method: req.method!, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: req.headers, body: raw ? JSON.parse(raw) : undefined };
      f.seen.push(s);
      const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      const action = (data: unknown, http_status = 200) => send(200, { node_status: http_status >= 400 ? 'Errored' : 'Success', http_status, data });
      const p = s.path;

      if (p === '/api/v2/public/linked-account' && s.method === 'PUT') {
        const id = s.body.account_id ?? s.body.linked_account_id;
        const isNew = !f.linkedAccounts.has(id);
        f.linkedAccounts.set(id, { name: s.body.name, ...(s.body.udf ? { udf: s.body.udf } : {}) });
        return send(200, { account_id: id, name: s.body.name, ...(s.body.udf ? { udf: s.body.udf } : {}), new_account: isNew });
      }
      // connect / disconnect (Jira only: an OAuth form with a site name)
      if (p === '/api/v2/public/auth-schema/jira' && s.method === 'GET') {
        return send(200, { name: 'Jira', supported_auth_types: ['oauth2'], auth_types: { oauth2: { grant_type: 'authorization_code', connection_fields: [{ name: 'site_name', label: 'Site Name', type: 'text', required: true }] } } });
      }
      if (p.startsWith('/api/v2/public/auth-schema/') && s.method === 'GET') return send(404, { message: 'auth schema not found' });
      if (p === '/api/v2/public/auth-profile' && s.method === 'GET') return send(200, { docs: [{ _id: 'prof_jira_shared', name: 'Shared', linked_account_id: null, auth_type: 'oauth2', is_default: true }] });
      if (p === '/api/v2/public/session-token' && s.method === 'POST') return send(200, { token: `fake-session-${s.body?.linked_account_id}`, expires_in: 3600 });
      if (p === '/api/v1/jira/integrate' && s.method === 'POST') return send(200, { auth_url: `https://auth.fake-refold.test/authorize?state=${++seq}` });
      if (p === '/api/v2/public/linked-account/integration/jira' && s.method === 'DELETE') { f.opts.connected = false; return send(200, { account_id: s.query.linked_account_id, integrations: [] }); }
      if (p === '/api/v2/public/application') {
        const jira = { slug: 'jira', name: 'Jira', auth_type: 'oauth2', connected: f.opts.connected, connected_accounts: f.opts.connected ? [{ connection_id: CONNECTION, identifier: 'fake-admin@acme-test.example', auth_profile_name: 'Shared', status: 'active', connectedAt: '2026-12-01T10:00:00.000Z' }] : [] };
        if (s.query.slug === 'rock-3233') return send(200, { slug: 'rock-3233', name: 'Rocketlane', auth_type: 'keybased', connected: false, connected_accounts: [] });
        if (s.query.slug && s.query.slug !== 'jira') return send(404, { message: 'application not found' });
        return send(200, s.query.slug ? jira : [jira]);
      }
      if (p === '/api/v2/integration-schema/jira/actions' && s.method === 'GET') {
        return send(200, ['httprequest', 'list_projects', 'get_issue', 'create_issue', 'update_issue'].map((id) => ({ name: id, action_id: id, operationId: id, description: id })));
      }
      // ---- the Jira site's admin webhook API (basic auth as a Jira admin)
      const hm = p.match(/^\/rest\/webhooks\/1\.0\/webhook(?:\/(\d+))?$/);
      if (hm) {
        const expected = `Basic ${Buffer.from(`${FAKE_JIRA_ADMIN.email}:${FAKE_JIRA_ADMIN.token}`).toString('base64')}`;
        if (s.headers.authorization !== expected) return send(401, { errorMessages: ['Unauthorized'] });
        if (f.opts.adminForbidden) return send(403, { errorMessages: ['Forbidden'] });
        const out = (w: FakeRefold['webhooks'][number]) => ({ self: `${f.base}/rest/webhooks/1.0/webhook/${w.id}`, lastUpdated: 1, ...w, id: undefined });
        // Like Jira: undocumented fields are refused with 400.
        const ALLOWED = ['name', 'description', 'url', 'events', 'filters', 'excludeBody', 'secret'];
        const unknown = Object.keys(s.body ?? {}).filter((k) => !ALLOWED.includes(k));
        if ((s.method === 'POST' || s.method === 'PUT') && unknown.length) return send(400, { messages: [`Unrecognized field "${unknown[0]}"`] });
        const invalid = (s.method === 'POST' || s.method === 'PUT') ? (s.body?.events ?? []).find((e: string) => f.opts.invalidEvents.includes(e)) : undefined;
        if (invalid) return send(400, { messages: [{ key: `Invalid event name '${invalid}'.` }] });
        const bad = (x: any) => !/^https:\/\//.test(String(x?.url)) || !Array.isArray(x?.events) || !x.events.length || !x?.name;
        if (!hm[1] && s.method === 'GET') return send(200, f.webhooks.map(out));
        if (!hm[1] && s.method === 'POST') {
          if (bad(s.body)) return send(400, { errorMessages: ['Invalid webhook'] });
          const w = { id: 70 + f.webhooks.length, name: s.body.name, url: s.body.url, events: s.body.events, filters: s.body.filters ?? {}, enabled: true, excludeBody: !!s.body.excludeBody };
          f.webhooks.push(w);
          return send(201, out(w));
        }
        const w = f.webhooks.find((x) => x.id === Number(hm[1]));
        if (!w) return send(404, { errorMessages: ['Webhook not found'] });
        if (s.method === 'PUT') {
          if (bad(s.body)) return send(400, { errorMessages: ['Invalid webhook'] });
          Object.assign(w, { name: s.body.name, url: s.body.url, events: s.body.events, filters: s.body.filters ?? {} });
          return send(200, out(w));
        }
        if (s.method === 'GET') return send(200, out(w));
      }
      const sm = p.match(/^\/api\/v2\/integration-schema\/jira\/actions\/([a-z_]+)$/);
      if (sm && s.method === 'GET') {
        const sch = ACTION_SCHEMAS[sm[1]!];
        return sch ? send(200, sch[0].filter((n) => n !== '*').map((name) => ({ name, type: 'text', required: sch[1].includes(name) }))) : send(404, { message: 'no action' });
      }
      const m = p.match(/^\/api\/v2\/integration-schema\/jira\/actions\/([a-z_]+)\/execute$/);
      if (m && s.method === 'POST') {
        const id = m[1]!, b = s.body ?? {};
        const sch = ACTION_SCHEMAS[id];
        if (sch && sch[0][0] !== '*') {   // Refold rejects unknown / missing required parameters
          const unknown = Object.keys(b).filter((k) => !sch[0].includes(k)), missing = sch[1].filter((k) => b[k] === undefined);
          if (unknown.length || missing.length) return send(400, { message: `Invalid parameters for ${id}: unknown [${unknown}] missing [${missing}]` });
        }
        if (id === 'httprequest' && b.base_url) return send(400, { message: 'base_url must be unset' });
        const fail = f.opts.failAction[id];
        if (fail) return action(fail.data, fail.http);
        switch (id) {
          case 'list_projects':
            return action({ self: 'https://api.atlassian.com/ex/jira/cloud-test/rest/api/3/project/search?maxResults=50', total: 1, isLast: true, values: [{ id: '10001', key: 'KAN', name: 'My PM Team', projectTypeKey: 'software', simplified: true, style: 'next-gen' }] });
          case 'get_instance_info': return action({ baseUrl: SITE_URL, version: '1001.0.0', deploymentType: 'Cloud' });
          case 'get_project_issue_type_hierarchy':
            return action({ projectId: 10001, hierarchy: [{ level: 1, name: 'Epic', issueTypes: [{ id: '10003', name: 'Epic' }] }, { level: 0, name: 'Base', issueTypes: [{ id: '10002', name: 'Task' }] }, { level: -1, name: 'Subtask', issueTypes: [{ id: '10004', name: 'Subtask' }] }] });
          case 'get_create_field_metadata':
            return action({ maxResults: 50, total: 9, fields: [
              { required: true, name: 'Project', key: 'project', fieldId: 'project', schema: { type: 'project' }, hasDefaultValue: false },
              { required: true, name: 'Work type', key: 'issuetype', fieldId: 'issuetype', schema: { type: 'issuetype' }, hasDefaultValue: false },
              { required: true, name: 'Summary', key: 'summary', fieldId: 'summary', schema: { type: 'string', system: 'summary' }, hasDefaultValue: false },
              { required: false, name: 'Description', key: 'description', fieldId: 'description', schema: { type: 'string', system: 'description' } },
              { required: false, name: 'Assignee', key: 'assignee', fieldId: 'assignee', schema: { type: 'user', system: 'assignee' } },
              { required: false, name: 'Due date', key: 'duedate', fieldId: 'duedate', schema: { type: 'date', system: 'duedate' } },
              { required: false, name: 'Priority', key: 'priority', fieldId: 'priority', schema: { type: 'priority', system: 'priority' }, allowedValues: [{ name: 'High' }, { name: 'Medium' }, { name: 'Low' }] },
              { required: false, name: 'Labels', key: 'labels', fieldId: 'labels', schema: { type: 'array', items: 'string', system: 'labels' } },
              { required: false, name: 'Start date', key: START_FIELD, fieldId: START_FIELD, schema: { type: 'date', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:datepicker', customId: 10015 } },
            ] });
          case 'get_project_statuses':
            return action([{ id: '10002', name: 'Task', statuses: STATUSES.map(([name, key], i) => ({ id: String(10000 + i), name, statusCategory: { key } })) }]);
          case 'httprequest': {
            return action([{ id: '1', name: 'High' }, { id: '2', name: 'Medium' }, { id: '3', name: 'Low' }]);
          }
          case 'find_users': return action(USERS.filter((x) => x.emailAddress === b.query));
          case 'create_issue': {
            const n = ++seq; const key = `KAN-${n}`;
            const now = f.stamp(n);
            const add = b.additionalFields ?? {};
            f.issues.set(key, {
              id: String(10100 + n), key, summary: b.summary, description: b.description ?? null, status: 'To Do', assignee: b.assignee_id ? USERS.find((u) => u.accountId === b.assignee_id) ?? null : null,
              priority: ({ '1': 'High', '2': 'Medium', '3': 'Low' } as Record<string, string>)[b.priority_id] ?? 'Medium', labels: b.labels ?? [], duedate: add.duedate ?? null, start: add[START_FIELD] ?? null, parent: b.parent_key ?? null,
              type: b.issuetype_id === '10002' ? 'Task' : 'Epic', created: now, updated: now,
            });
            return action({ id: String(10100 + n), key, self: 'x' }, 201);
          }
          case 'get_issue': {
            const i = f.issues.get(b.issueId);
            return i ? action(issueJson(i)) : action({ errorMessages: ['Issue does not exist or you do not have permission to see it.'], errors: {} }, 404);
          }
          case 'update_issue': {
            const i = f.issues.get(b.issueId);
            if (!i) return action({ errorMessages: ['Issue does not exist'], errors: {} }, 404);
            const fl = b.fields ?? {};
            if ('summary' in b) i.summary = b.summary;
            if ('labels' in b) i.labels = b.labels;
            if ('duedate' in fl) i.duedate = fl.duedate;
            if ('description' in fl) i.description = fl.description;
            if ('priority' in fl) i.priority = ({ '1': 'High', '2': 'Medium', '3': 'Low' } as Record<string, string>)[fl.priority?.id];
            i.updated = f.stamp(100 + f.seen.length);
            return action({}, 204);
          }
          case 'get_available_transitions': {
            const i = f.issues.get(b.issueId)!;
            return action({ transitions: STATUSES.filter(([n]) => n !== i.status && !(i.status === 'Done' && n === 'To Do')).map(([name, key], k) => ({ id: String(11 + k), name, to: { name, statusCategory: { key } } })) });
          }
          case 'transition_issue': {
            const i = f.issues.get(b.issueId)!;
            const t = ['11', '12', '13'].indexOf(b.transition_id);
            const target = STATUSES.filter(([n]) => n !== i.status && !(i.status === 'Done' && n === 'To Do'))[t];
            i.status = target![0]; i.updated = f.stamp(200 + f.seen.length);
            return action({}, 204);
          }
          case 'search_issues_jql':
            return action({ issues: [...f.issues.values()].map(issueJson), isLast: true });
        }
        return send(404, { error: 'unknown action ' + id });
      }

      // projects
      const fieldDefs = () => FIELD_DEFS.filter((d) => !f.opts.omitFields.includes(d.name));
      const workflowDefs = () => WORKFLOW_DEFS.filter((d) => !f.opts.omitWorkflows.includes(d.name));
      const project = () => ({
        _id: PROJECT_ID, project_name: PROJECT_NAME, org_id: '64bbbbbbbbbbbbbbbbbbbbb2', project_slug: 'rocketlane---jira-integration', environment: 'test',
        allowed_applications: ['jira', 'rock-3233'],
        project_config_settings: { config_fields: fieldDefs().map((d) => ({ ...d, labels: [], possible_options: d.type === 'select' ? ['one_space', 'space_per_project'] : [], data_source: '', allow_multiple_select: false, help_text: '', parent: '', hidden: false, associated_page: '', required: false })) },
        access_type: 'multi_tenant', is_published: false, pages: [], createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z',
      });
      const fieldJson = (d: { _id: string; name: string; type: string }, value: unknown) => ({ id: d._id, name: d.name, field_type: d.type, required: false, help_text: '', options: [], parent: '', multiple: false, hidden: false, data_source: '', associated_page: '', ...(value !== undefined ? { value } : {}) });
      const configJson = (id: string) => {
        const c = f.configs.get(id)!;
        return {
          project_id: PROJECT_ID, connections: c.connections, config_id: id, pages: [], field_errors: [],
          fields: fieldDefs().map((d) => fieldJson(d, c.fields[d._id])),
          workflows: workflowDefs().map((w) => ({ id: w.id, name: w.name, enabled: c.workflows[w.id]?.enabled ?? false, description: '', associated_app_slugs: ['jira'], fields: [fieldJson({ _id: w.rules, name: 'Rules', type: 'text' }, c.workflows[w.id]?.fields[w.rules])] })),
        };
      };
      if (p === '/api/v2/public/projects' && s.method === 'GET') {
        const q = (s.query.search ?? '').toLowerCase();
        const docs = f.opts.noProject ? [] : [project()].filter((x) => x.project_name.toLowerCase().includes(q));
        return send(200, { docs, totalDocs: docs.length, limit: 50, totalPages: 1, page: 1, hasNextPage: false });
      }
      const pm = p.match(/^\/api\/v2\/public\/projects\/([^/]+)(\/workflows)?$/);
      if (pm && s.method === 'GET') {
        if (pm[1] !== PROJECT_ID) return send(404, { message: 'project not found' });
        return send(200, pm[2] ? [...workflowDefs(), ...RUN_WORKFLOWS.filter((w) => !f.opts.omitWorkflows.includes(w.name))].map((w) => ({ _id: w.id, name: w.name, description: '', enabled: true, associated_app_slugs: ['jira'] })) : project());
      }
      const em = p.match(/^\/api\/v2\/public\/workflow\/([^/]+)\/execute$/);
      if (em && s.method === 'POST') {
        const wf = RUN_WORKFLOWS.find((w) => w.id === em[1]);
        if (!wf || s.headers.project_id !== PROJECT_ID) return send(404, { message: 'Workflow not found' });
        const b = s.body ?? {};
        const output = wf.id === RUN_WORKFLOW_IDS.spaces ? FAKE_SPACES
          : wf.id === RUN_WORKFLOW_IDS.work_types ? { space_id: b.space_id, work_types: FAKE_WORK_TYPES[b.space_id] ?? [] }
          : wf.id === RUN_WORKFLOW_IDS.field_options ? (f.opts.fieldOptions !== undefined ? f.opts.fieldOptions : fakeFieldOptions(b, !f.opts.fieldOptionsUnmapped))
          : wf.id === RUN_WORKFLOW_IDS.search ? { items: FAKE_WORK_ITEMS.filter((i) => (!b.work_type_id || i.work_type_id === b.work_type_id) && (!b.query || i.summary.toLowerCase().includes(String(b.query).toLowerCase()) || i.key === b.query)).map(({ work_type_id: _w, ...i }) => i), has_more: false }
          : wf.id === RUN_WORKFLOW_IDS.work_item ? fakeWorkItem(f, b)
          : wf.id === RUN_WORKFLOW_IDS.rule_options ? { task_statuses: ['To do', 'In progress', 'Done'], phases: ['Kickoff', 'Build'], users: [{ email: 'ana@acme-test.example' }], projects: [{ id: '77', name: 'Acme' }],
            ...(b.include_tasks ? { tasks: [{ taskId: 1, taskName: 'Build API', status: { label: 'In progress' }, phase: { phaseName: 'Build' }, assignees: { members: [{ emailId: 'ana@acme-test.example' }] }, fields: [] },
              { taskId: 2, taskName: 'Kickoff', status: { label: 'Done' }, phase: { phaseName: 'Kickoff' }, assignees: { members: [] }, fields: [] }] } : {}), ...(f.opts.ruleOptionsExtra ?? {}) }
          : wf.id === RUN_WORKFLOW_IDS.status_values ? { rocketlane_statuses: [{ value: 1, label: 'To do' }, { value: 2, label: 'In progress' }, { value: 3, label: 'Completed' }, { value: 7, label: 'On hold' }],
            jira_statuses: [{ id: '1', name: 'To Do', statusCategory: { key: 'new' } }, { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } }, { id: '5', name: 'Done', category: 'done' }] }
          : wf.id === RUN_WORKFLOW_IDS.field_validate ? ((typeof f.opts.fieldValidate === 'function' ? f.opts.fieldValidate(b) : f.opts.fieldValidate) ?? { valid: true, errors: [], warnings: [] })
          : { ...(f.opts.validate ?? { valid: true, errors: [] }), structure: { project: b.project, phase: b.phase, task: b.task, subtask: b.subtask } };
        const id = `exec-${++seq}`;
        runs.set(id, { polls: 0, workflow: wf.name, output, failed: f.opts.failRun.includes(wf.name) });
        // sync_execution: Refold answers once the run has finished, with its result (or errored).
        if (s.headers.sync_execution === 'true' && !f.opts.ignoreSync) {
          runs.get(id)!.polls = f.opts.runningPolls;
          return send(200, f.opts.failRun.includes(wf.name) ? { execution_id: id, errored: true, execution_error: { message: 'Jira said no' } } : { execution_id: id, return_value: output, errored: false });
        }
        return send(200, f.opts.syncReturn ? { execution_id: id, return_value: output, errored: false } : { execution_id: id });
      }
      const xm = p.match(/^\/api\/v2\/public\/execution\/([^/]+)$/);
      if (xm && s.method === 'GET') {
        const r = runs.get(xm[1]); if (!r) return send(404, { message: 'Execution not found', error_code: 'INVALID_INSTANCE_ID' });
        r.polls += 1;
        if (r.polls <= f.opts.runningPolls) return send(200, { status: 'RUNNING', nodes: [{ node_type: 'start', node_status: 'Success' }] });
        if (r.failed) return send(200, { status: 'FAILED', nodes: [{ node_type: 'start', node_status: 'Success' }, { node_type: 'jira', node_name: 'Get work types', node_status: 'Errored', latest_output: { message: 'Jira said no' } }] });
        return send(200, { status: 'COMPLETED', nodes: [{ node_type: 'start', node_status: 'Success', latest_output: { status: 'initialized' } }, { node_type: 'response', node_name: 'Return', node_status: 'Success', latest_output: r.output }] });
      }
      const wm = p.match(/^\/api\/v2\/workflow-service\/public\/projects\/([^/]+)\/(configs|config(?:\/([^/]+)(?:\/workflows\/([^/]+))?)?)$/);
      if (wm) {
        if (wm[1] !== PROJECT_ID) return send(404, { message: 'project not found' });
        if (wm[2] === 'configs') return send(200, [...f.configs.keys()].map((id) => ({ _id: `cfg-${id}`, config_id: id })));
        const cid = wm[3] ? decodeURIComponent(wm[3]) : String(s.headers.linked_account_id);
        if (wm[4] && s.method === 'PATCH') {
          const c = f.configs.get(cid); if (!c) return send(404, { message: 'no config' });
          c.workflows[wm[4]] = { enabled: Boolean(s.body.enabled), fields: c.workflows[wm[4]]?.fields ?? {} };
          return send(200, {});
        }
        if (s.method === 'GET') return f.configs.has(cid) ? send(200, configJson(cid)) : send(404, { message: 'config not found' });
      }
      if (p === '/api/v2/public/config' && s.method === 'POST') {
        if (s.body.project_id !== PROJECT_ID) return send(404, { message: 'project not found' });
        const id = s.body.config_id ?? String(s.headers.linked_account_id);
        if (!f.configs.has(id)) f.configs.set(id, { fields: {}, workflows: {}, connections: s.body.connections ?? {} });
        return send(200, configJson(id));
      }
      if (p === '/api/v2/public/config' && s.method === 'PUT') {
        if (f.opts.putStatus) return send(f.opts.putStatus, { message: 'boom' });
        const id = s.body.config_id;
        const c = f.configs.get(id);
        if (!c) return send(404, { message: 'config not found' });
        const declared = new Set(fieldDefs().map((d) => d._id));
        c.fields = Object.fromEntries(Object.entries(s.body.fields as Record<string, unknown>).filter(([k]) => declared.has(k)));   // replaces
        c.workflows = {};
        for (const w of s.body.workflows) if (workflowDefs().some((d) => d.id === w.id)) c.workflows[w.id] = { enabled: w.enabled, fields: w.fields ?? {} };
        if (s.body.connections) c.connections = s.body.connections;
        return send(200, configJson(id));
      }
      if (p === '/api/v2/public/execution') return send(200, { docs: [] });
      send(404, { error: 'nope', path: p });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  f.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  f.close = () => new Promise<void>((r) => { server.close(() => r()); });
  return f;
}
