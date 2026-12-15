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
export const START_FIELD = 'customfield_10015';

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
  /** Config store: key = configId. `declared` limits which field ids survive a PUT (mimics a template that doesn't declare them). */
  configs: Map<string, { fields: Record<string, unknown>; workflows: Record<string, { enabled: boolean; fields: Record<string, unknown> }> }>;
  opts: { declared: string[] | null; putStatus: number | null; connected: boolean; failAction: Record<string, { http: number; data: any }> };
  stamp: (n: number) => string;
  close: () => Promise<void>;
  reset: () => void;
}

export async function startFakeRefold(): Promise<FakeRefold> {
  let seq = 0;
  const f = {} as FakeRefold;
  f.seen = []; f.issues = new Map(); f.configs = new Map();
  f.opts = { declared: null, putStatus: null, connected: true, failAction: {} };
  f.stamp = (n) => new Date(Date.UTC(2026, 11, 10, 10, 0, 0) + n * 60_000).toISOString().replace('Z', '+0000');
  f.reset = () => { f.seen.length = 0; f.issues.clear(); f.configs.clear(); seq = 0; f.opts = { declared: null, putStatus: null, connected: true, failAction: {} }; };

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

      if (p === '/api/v2/public/linked-account' && s.method === 'PUT') return send(200, { account_id: s.body.account_id, name: s.body.name, new_account: true });
      if (p === '/api/v2/public/application') {
        const jira = { slug: 'jira', name: 'Jira', auth_type: 'oauth2', connected: f.opts.connected, connected_accounts: f.opts.connected ? [{ connection_id: CONNECTION, identifier: 'fake-admin@acme-test.example', auth_profile_name: 'Shared', status: 'active', connectedAt: '2026-12-01T10:00:00.000Z' }] : [] };
        return send(200, s.query.slug ? jira : [jira]);
      }
      if (p === '/api/v2/integration-schema/jira/actions' && s.method === 'GET') {
        return send(200, ['httprequest', 'list_projects', 'get_issue', 'create_issue', 'update_issue'].map((id) => ({ name: id, action_id: id, operationId: id, description: id })));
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
          case 'httprequest': return action([{ id: '1', name: 'High' }, { id: '2', name: 'Medium' }, { id: '3', name: 'Low' }]);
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

      // config
      if (p === '/api/v2/public/config' && s.method === 'POST') {
        const id = s.body.config_id;
        if (!f.configs.has(id)) f.configs.set(id, { fields: {}, workflows: {} });
        return send(200, { slug: 'jira', config_id: id, fields: [], workflows: [] });
      }
      if (p === '/api/v2/public/config' && s.method === 'PUT') {
        if (f.opts.putStatus) return send(f.opts.putStatus, { message: 'boom' });
        const id = s.body.config_id;
        const c = f.configs.get(id) ?? { fields: {}, workflows: {} };
        const ok = (k: string) => !f.opts.declared || f.opts.declared.includes(k);
        c.fields = Object.fromEntries(Object.entries(s.body.fields as Record<string, unknown>).filter(([k]) => ok(k)));
        c.workflows = {};
        for (const w of s.body.workflows) if (ok(`workflow:${w.id}`)) c.workflows[w.id] = { enabled: w.enabled, fields: Object.fromEntries(Object.entries(w.fields as Record<string, unknown>).filter(([k]) => ok(`workflow:${w.id}.${k}`))) };
        f.configs.set(id, c);
        return send(200, { slug: 'jira', config_id: id, fields: [], workflows: [] });
      }
      const cm = p.match(/^\/api\/v2\/public\/slug\/jira\/config\/(.+)$/);
      if (cm && s.method === 'GET') {
        const c = f.configs.get(decodeURIComponent(cm[1]!));
        if (!c) return send(404, { message: 'no config' });
        return send(200, {
          slug: 'jira', config_id: cm[1], fields: Object.entries(c.fields).map(([id, value]) => ({ id, value })),
          workflows: Object.entries(c.workflows).map(([id, w]) => ({ id, enabled: w.enabled, fields: Object.entries(w.fields).map(([fid, value]) => ({ id: fid, value })) })),
        });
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
