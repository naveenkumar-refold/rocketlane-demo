import type { FastifyInstance } from 'fastify';
import { RefoldError } from './errors.js';
import { cached, checkActionParams, JIRA_SLUG } from './jira-actions.js';
import { buildConfigDocs, loadPushStates, pushJiraConfigs } from './jira-config.js';
import { refoldClient, refoldJiraConnection, syncJiraConnectionRow, type RefoldJiraConnection } from './jira-connection.js';
import { pollRefoldJira } from './jira-poller.js';
import { MOCK_JIRA_ACTIONS } from './mock.js';
import { loadSettings } from './settings.js';

/** The concept mapping (prototype concept -> Refold concept). Also written to docs/refold-jira-mapping.md. */
export const JIRA_CONCEPTS: Array<{ key: string; prototype: string; refold: string; location: string }> = [
  { key: 'connection', prototype: 'Connect with Atlassian, site', refold: 'Jira connection on the linked account (auth profile + site_name pre-requisite field -> connection_id)', location: 'connection (application jira, connected_accounts)' },
  { key: 'reconnect_disconnect', prototype: 'Reconnect / Disconnect', refold: 'In-app connect with connection_id / DELETE linked-account/integration/jira?connection_id=', location: 'connection · connect with connection_id, delete integration' },
  { key: 'setup_choice', prototype: 'Setup choice (one space vs space per project)', refold: 'Default config (config_id = linked account id) field setup_mode', location: 'config <linked account id> · field setup_mode' },
  { key: 'workspace_mapping', prototype: 'Workspace mapping: space + structure (levels -> work types)', refold: 'Default config fields jira_space, structure_mapping', location: 'config <linked account id> · fields jira_space, structure_mapping' },
  { key: 'field_mappings', prototype: 'Field mappings (+ directions)', refold: 'Default config field field_mappings (Refold mapping field: lhs = Rocketlane field, rhs = Jira field)', location: 'config <linked account id> · field field_mappings' },
  { key: 'value_mappings', prototype: 'Value maps (status / priority / etc.)', refold: 'Default config field value_mappings', location: 'config <linked account id> · field value_mappings' },
  { key: 'sync_rules', prototype: 'Sync rules (create / update triggers, conditions)', refold: 'Config workflows rocketlane_to_jira and jira_to_rocketlane (enabled flag) with workflow field rules', location: 'config workflows rocketlane_to_jira, jira_to_rocketlane · field rules' },
  { key: 'project_link', prototype: 'Project link + project-level mapping', refold: 'Per-project config rl-project-<projectId>, same field ids + rocketlane_project_id', location: 'config rl-project-<projectId> · same fields + rocketlane_project_id' },
  { key: 'jira_metadata', prototype: 'Jira metadata (spaces, hierarchy, fields, statuses, priorities, users)', refold: 'Actions list_projects, get_project_issue_type_hierarchy, get_create_field_metadata, get_project_statuses, httprequest GET /rest/api/3/priority, find_users', location: 'actions list_projects, get_project_issue_type_hierarchy, get_create_field_metadata, get_project_statuses, httprequest, find_users' },
  { key: 'work_items', prototype: 'Create / link / update / transition work items', refold: 'Actions create_issue, get_issue, search_issues_jql, update_issue, get_available_transitions + transition_issue', location: 'actions create_issue, get_issue, search_issues_jql, update_issue, get_available_transitions, transition_issue' },
  { key: 'inbound', prototype: 'Inbound (Jira -> Rocketlane) changes', refold: 'Polling action search_issues_jql (project = X AND updated >= <cursor>) until Refold workflows + webhooks exist', location: 'action search_issues_jql (polled)' },
  { key: 'logs', prototype: 'Sync logs / retry', refold: 'Local sync logs; each entry records the Refold action_id + status; Refold executions are listed when present', location: 'local sync log · detail refoldAction · Refold executions' },
  { key: 'object_links', prototype: 'Object links (task <-> issue)', refold: 'Local link table (Refold datastore later)', location: 'local table jira_item_links' },
];

/** /app/refold/jira/*: the Jira card's overview and the Refold-side controls. Registered inside the session-auth scope of refoldPlugin. */
export async function jiraRefoldRoutes(app: FastifyInstance) {
  app.get('/app/refold/jira/overview', async () => {
    const s = await loadSettings(app);
    await syncJiraConnectionRow(app.db);
    const mock = s.mode === 'mock';
    let rc: RefoldJiraConnection | null = null;
    try { rc = await refoldJiraConnection(app.db, s); } catch (e) { if (!(e instanceof RefoldError)) throw e; }
    let connection = rc ? { connectionId: rc.connectionId, site: rc.site, identifier: rc.identifier, profileName: rc.profileName, status: rc.status, connectedAt: rc.connectedAt } : null;
    if (!connection) {   // mock mode: a connection made through the fake's own flow (not through Refold)
      const c = mock ? await app.provider.getConnection() : null;
      if (c && c.status !== 'disconnected') connection = { connectionId: null, site: c.site, identifier: c.accountEmail, profileName: null, status: c.status as 'connected', connectedAt: c.connectedAt };
    }

    let states = await loadPushStates(app.db);
    const docs = await buildConfigDocs(app.db);
    if (mock && docs.some((d) => !states[d.configId])) states = await pushJiraConfigs(app.db);   // the mock answers instantly

    let actionsAvailable: string[] = MOCK_JIRA_ACTIONS.map((a) => a.action_id);
    if (!mock) {
      const client = refoldClient(s, app.db);
      actionsAvailable = [];
      if (client) {
        try { actionsAvailable = (await cached(`${s.baseUrl}|${s.linkedAccountId}|actions`, 10 * 60_000, () => client.listActions(s.linkedAccountId, JIRA_SLUG))).map((a) => a.action_id); } catch { /* shown as none */ }
      }
    }
    return {
      mode: s.mode,
      backend: mock ? 'fake' : 'refold',
      connection,
      concepts: JIRA_CONCEPTS,
      configs: docs.map((d) => {
        const st = states[d.configId];
        return {
          configId: d.configId, scope: d.scope, ...(d.projectId !== undefined ? { projectId: d.projectId, projectName: d.projectName } : {}),
          pushStatus: st?.pushStatus ?? 'local-only', missingFields: st?.missingFields ?? [], lastPushedAt: st?.lastPushedAt ?? null, ...(st?.error ? { error: st.error } : {}),
        };
      }),
      actionsAvailable,
    };
  });

  /** Re-push every config to Refold now. */
  app.post('/app/refold/jira/push', async () => {
    const states = await pushJiraConfigs(app.db);
    const docs = await buildConfigDocs(app.db);
    return { configs: docs.map((d) => ({ configId: d.configId, ...(states[d.configId] ?? { pushStatus: 'local-only', missingFields: [], lastPushedAt: null }) })) };
  });

  /** Poll Jira for changes now (live mode). */
  app.post('/app/refold/jira/poll', async () => pollRefoldJira(app.db));

  /** Refold executions of the Jira app (empty until Refold workflows exist). */
  app.get('/app/refold/jira/executions', async () => {
    const s = await loadSettings(app);
    const client = refoldClient(s, app.db);
    if (!client || s.mode === 'mock') return { data: [] };
    return { data: await client.listExecutions(s.linkedAccountId, { slug: JIRA_SLUG, limit: 20 }) };
  });

  /** Live: which of the parameter names this app sends are not declared by Refold's action schemas (see jira-actions.ts). */
  app.get('/app/refold/jira/actions-check', async () => {
    const s = await loadSettings(app);
    const client = refoldClient(s, app.db);
    if (!client || s.mode === 'mock') return { checked: false, reason: 'Needs live mode', unknownParams: {} };
    return { checked: true, unknownParams: await checkActionParams(client, s.linkedAccountId) };
  });
}
