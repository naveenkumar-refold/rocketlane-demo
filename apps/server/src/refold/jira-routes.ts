import type { FastifyInstance } from 'fastify';
import { RefoldError } from './errors.js';
import { cached, checkActionParams, JIRA_SLUG } from './jira-actions.js';
import { buildConfigDocs, loadPushStates, pushJiraConfigs } from './jira-config.js';
import { bindConcepts, getConfigOrNull, lookupProject } from './project.js';
import { normaliseField } from './project-model.js';
import { refoldClient, refoldJiraConnection, syncJiraConnectionRow, type RefoldJiraConnection } from './jira-connection.js';
import { pollRefoldJira } from './jira-poller.js';
import { MOCK_JIRA_ACTIONS } from './mock.js';
import { loadSettings } from './settings.js';

/** The concept mapping (prototype concept -> Refold concept), with where each lives in the Refold project. Also in docs/refold-jira-mapping.md. */
/** Which concept bindings (refold/project.ts CONCEPT_BINDINGS keys) carry each concept. Concepts with none live in actions or locally. */
export const CONCEPT_BINDING_KEYS: Record<string, string[]> = {
  setup_choice: ['setup_mode'], workspace_mapping: ['jira_space', 'structure_mapping'], field_mappings: ['field_mappings'],
  value_mappings: ['value_mappings'], sync_rules: ['rocketlane_to_jira', 'jira_to_rocketlane'], project_link: ['rocketlane_project_id'],
};

export function jiraConcepts(projectName: string): Array<{ key: string; prototype: string; refold: string; location: string; bindingKeys: string[] }> {
  return conceptRows(projectName).map((c) => ({ ...c, bindingKeys: CONCEPT_BINDING_KEYS[c.key] ?? [] }));
}

function conceptRows(projectName: string): Array<{ key: string; prototype: string; refold: string; location: string }> {
  const proj = `project "${projectName}"`;
  const field = (name: string) => `${proj} · config field "${name}"`;
  return [
    { key: 'connection', prototype: 'Connect with Atlassian, site', refold: 'Jira connection on the linked account (auth profile + site_name pre-requisite field -> connection_id); the project config can pick which one', location: `connection (application jira) · selectable in ${proj} config` },
    { key: 'reconnect_disconnect', prototype: 'Reconnect / Disconnect', refold: 'In-app connect with connection_id / DELETE linked-account/integration/jira?connection_id=', location: 'connection · connect with connection_id, delete integration' },
    { key: 'setup_choice', prototype: 'Setup choice (one space vs space per project)', refold: 'Project config (default config = linked account id) field "Setup Mode"', location: field('Setup Mode') },
    { key: 'workspace_mapping', prototype: 'Workspace mapping: space + structure (levels -> work types)', refold: 'Project config fields "Jira Space", "Structure Mapping"', location: `${proj} · config fields "Jira Space", "Structure Mapping"` },
    { key: 'field_mappings', prototype: 'Field mappings (+ directions)', refold: 'Project config field "Field Mappings" (lhs = Rocketlane field, rhs = Jira field)', location: field('Field Mappings') },
    { key: 'value_mappings', prototype: 'Value maps (status / priority / etc.)', refold: 'Project config field "Value Mappings"', location: field('Value Mappings') },
    { key: 'sync_rules', prototype: 'Sync rules (create / update triggers, conditions)', refold: 'Project workflows "Rocketlane to Jira" and "Jira to Rocketlane" (enabled flag) with workflow field "Rules"', location: `${proj} · workflows "Rocketlane to Jira", "Jira to Rocketlane" · field "Rules"` },
    { key: 'project_link', prototype: 'Project link + project-level mapping', refold: 'Per-project config rl-project-<projectId> of the project, same fields + "Rocketlane Project ID"', location: `${proj} · config rl-project-<projectId> · same fields + "Rocketlane Project ID"` },
    { key: 'jira_metadata', prototype: 'Jira metadata (spaces, hierarchy, fields, statuses, priorities, users)', refold: 'Actions list_projects, get_project_issue_type_hierarchy, get_create_field_metadata, get_project_statuses, httprequest GET /rest/api/3/priority, find_users', location: 'actions list_projects, get_project_issue_type_hierarchy, get_create_field_metadata, get_project_statuses, httprequest, find_users' },
    { key: 'work_items', prototype: 'Create / link / update / transition work items', refold: 'Actions create_issue, get_issue, search_issues_jql, update_issue, get_available_transitions + transition_issue', location: 'actions create_issue, get_issue, search_issues_jql, update_issue, get_available_transitions, transition_issue' },
    { key: 'inbound', prototype: 'Inbound (Jira -> Rocketlane) changes', refold: 'Polling action search_issues_jql (project = X AND updated >= <cursor>) until Refold workflows + webhooks exist', location: 'action search_issues_jql (polled)' },
    { key: 'logs', prototype: 'Sync logs / retry', refold: 'Local sync logs; each entry records the Refold action_id + status; Refold executions are listed when present', location: 'local sync log · detail refoldAction · Refold executions' },
    { key: 'object_links', prototype: 'Object links (task <-> issue)', refold: 'Local link table (Refold datastore later)', location: 'local table jira_item_links' },
  ];
}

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
    // The project the concepts live in, and which of its fields / workflows they are bound to (by name).
    let project: { id: string; name: string } | null = null;
    let bindings = bindConcepts([], []);
    const pclient = refoldClient(s, app.db);
    if (pclient) {
      try {
        const p = await lookupProject(s, pclient);
        project = { id: p._id, name: p.project_name };
        const cfg = await getConfigOrNull(pclient, s.linkedAccountId, p._id, s.linkedAccountId);
        bindings = cfg ? bindConcepts(cfg.fields, cfg.workflows)
          : bindConcepts((p.project_config_settings?.config_fields ?? []).map(normaliseField), await pclient.listProjectWorkflows(s.linkedAccountId, p._id).catch(() => []));
      } catch (e) { if (!(e instanceof RefoldError)) throw e; }
    }
    return {
      mode: s.mode,
      backend: mock ? 'fake' : 'refold',
      connection,
      project,
      bindings,
      concepts: jiraConcepts(project?.name ?? s.projectName),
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
