import { RefoldError } from './errors.js';
import type { ActionParamDef, ActionResult, RefoldBackend } from './types.js';

/**
 * Every Refold Jira action the integration uses, in one place: action id, parameters sent, and the Jira REST payload read back.
 *
 * Parameter names were verified against the live action schemas (GET .../actions/{action_id}) on 2026-12-15, except where marked.
 * Note the actions take IDs, not keys or names (project_id, issuetype_id, priority_id, assignee_id = Jira accountId); the backend
 * resolves them from the metadata it already fetches. `checkActionParams()` re-compares these names with the real schemas.
 *
 * Responses: HTTP 200 always; `node_status` Success | Errored and `http_status` tell the truth; `data` is Jira's raw response body;
 * `pagination` (when present) holds the next page cursor.
 */

export const JIRA_SLUG = 'jira';

/** What each action is used for and which parameters are sent. `verified` = confirmed from a real response. */
export const ACTION_USAGE: Record<string, { use: string; params: string[]; verified: boolean }> = {
  // verified against live schema 2026-12-15 (all entries below)
  list_projects: { use: 'Jira spaces: data.values[{id,key,name,style,simplified}]. Body {}', params: [], verified: true },
  get_project_issue_type_hierarchy: { use: 'Hierarchy levels and work types: data.hierarchy[{level,issueTypes[{id,name}]}]. projectId = numeric project id', params: ['projectId'], verified: true },
  get_create_field_metadata: { use: 'Fields of a work type on create: data.fields[{fieldId,name,required,schema,allowedValues}]', params: ['projectIdOrKey', 'issueTypeId'], verified: true },
  get_project_statuses: { use: 'Statuses of a space: data[{statuses[{name,statusCategory{key}}]}]', params: ['projectIdOrKey'], verified: true },
  httprequest: { use: 'Priorities (no dedicated action): GET /rest/api/3/priority. base_url is left unset (Refold sets the Jira base)', params: ['method', 'url_path'], verified: true },
  search_issues_jql: { use: 'Search (UI) and inbound polling (enhanced /search/jql): data.issues, nextPageToken, isLast', params: ['jql', 'fields', 'maxResults', 'nextPageToken'], verified: true },
  get_issue: { use: 'One work item', params: ['issueId'], verified: true },
  create_issue: { use: 'Create a work item: project_id, issuetype_id, summary, description (ADF), labels, assignee_id, parent_key, priority_id; other fields (duedate, start date custom field, required customfields) in additionalFields', params: ['project_id', 'issuetype_id', 'summary', 'additionalFields'], verified: true },
  update_issue: { use: 'Edit: summary and labels are top-level; everything else (description ADF, duedate, priority {id}, assignee {accountId}, parent, custom fields) goes in fields', params: ['issueId', 'summary', 'labels', 'fields'], verified: true },
  get_available_transitions: { use: 'Workflow moves from the current status: data.transitions[{id,to{name}}]', params: ['issueId'], verified: true },
  transition_issue: { use: 'Move a work item', params: ['issueId', 'transition_id'], verified: true },
  find_users: { use: 'Assignee lookup by email: data[{accountId,displayName,emailAddress}]', params: ['query'], verified: true },
  get_instance_info: { use: 'Site URL: data.baseUrl', params: [], verified: true },
};

// ---------------------------------------------------------------- what ran (for the sync log)
export interface RecordedAction { action: string; status: 'ok' | 'error'; httpStatus?: number }
let recorded: RecordedAction[] = [];
/** Actions executed since the last call. The sync log reads this when it writes an entry, so each log row says which Refold actions produced it. */
export function takeRecordedActions(): RecordedAction[] { const r = recorded; recorded = []; return r; }

/** Jira (not Refold) rejected the call. `status` is Jira's HTTP status. */
export class JiraActionError extends Error {
  constructor(public action: string, public status: number | undefined, public data: any, message: string) { super(message); }
}

const jiraMessage = (data: any): string => {
  const em: string[] = Array.isArray(data?.errorMessages) ? data.errorMessages : [];
  const errs = data?.errors && typeof data.errors === 'object' ? Object.values(data.errors).map(String) : [];
  return [...em, ...errs].filter(Boolean).join('; ') || (typeof data?.message === 'string' ? data.message : '') || 'Jira rejected the request';
};

export class JiraActions {
  constructor(private client: RefoldBackend, private accountId: string, private connectionId?: string) {}

  /** Executes one action. Throws JiraActionError when Jira failed (node_status Errored or http_status >= 400); RefoldError when Refold did. */
  async run(action: string, body: Record<string, unknown> = {}): Promise<ActionResult> {
    let r: ActionResult;
    try {
      r = await this.client.executeAction(this.accountId, JIRA_SLUG, action, body, { connectionId: this.connectionId });
    } catch (e) {
      recorded.push({ action, status: 'error' });
      throw e;
    }
    const failed = r.nodeStatus === 'Errored' || (r.httpStatus !== undefined && r.httpStatus >= 400);
    recorded.push({ action, status: failed ? 'error' : 'ok', ...(r.httpStatus !== undefined ? { httpStatus: r.httpStatus } : {}) });
    if (failed) throw new JiraActionError(action, r.httpStatus, r.data, `Jira (${action}): ${jiraMessage(r.data)}`);
    return r;
  }

  listProjects() { return this.run('list_projects', {}); }
  getHierarchy(projectId: string) { return this.run('get_project_issue_type_hierarchy', { projectId }); }
  createMeta(projectIdOrKey: string, issueTypeId: string) { return this.run('get_create_field_metadata', { projectIdOrKey, issueTypeId }); }
  projectStatuses(projectIdOrKey: string) { return this.run('get_project_statuses', { projectIdOrKey }); }
  priorities() { return this.run('httprequest', { method: 'GET', url_path: '/rest/api/3/priority' }); }
  search(o: { jql: string; fields?: string[]; maxResults?: number; nextPageToken?: string }) {
    return this.run('search_issues_jql', { jql: o.jql, fields: o.fields ?? ['*all'], maxResults: o.maxResults ?? 50, ...(o.nextPageToken ? { nextPageToken: o.nextPageToken } : {}) });
  }
  getIssue(issueId: string) { return this.run('get_issue', { issueId }); }
  createIssue(p: Record<string, unknown>) { return this.run('create_issue', p); }
  /** `p` holds the action's own parameters besides issueId (summary, labels, fields). */
  updateIssue(issueId: string, p: Record<string, unknown>) { return this.run('update_issue', { issueId, ...p }); }
  transitions(issueId: string) { return this.run('get_available_transitions', { issueId }); }
  transition(issueId: string, transitionId: string) { return this.run('transition_issue', { issueId, transition_id: transitionId }); }
  findUsers(query: string) { return this.run('find_users', { query }); }
  instanceInfo() { return this.run('get_instance_info', {}); }
}

/**
 * Compares the parameter names this module sends with the real parameter schemas (GET .../actions/{action_id}).
 * Returns, per action, the names we send that Refold does not list. Empty object = all confirmed.
 */
export async function checkActionParams(client: RefoldBackend, accountId: string): Promise<Record<string, { unknown: string[]; declared: string[] } | { error: string }>> {
  const out: Record<string, { unknown: string[]; declared: string[] } | { error: string }> = {};
  for (const [id, u] of Object.entries(ACTION_USAGE)) {
    try {
      const declared: ActionParamDef[] = await client.getActionSchema(accountId, JIRA_SLUG, id);
      const names = declared.map((p) => p.name);
      const unknown = u.params.filter((p) => !names.includes(p));
      if (unknown.length) out[id] = { unknown, declared: names };
    } catch (e) { out[id] = { error: e instanceof RefoldError ? e.message : String((e as Error).message) }; }
  }
  return out;
}

// ---------------------------------------------------------------- small TTL cache (metadata and connection lookups)
const cache = new Map<string, { at: number; value: unknown }>();
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}
export function clearJiraCaches(prefix = '') { for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k); }
