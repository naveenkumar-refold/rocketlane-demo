# Advanced Jira on Refold

How the Advanced Jira prototype concepts map to Refold, what to declare in the Refold dashboard, and what is still open.
Code: `apps/server/src/refold/jira-*.ts`, `apps/server/src/integrations/fake-jira/backend.ts`.

## Concept mapping

| Prototype concept | Refold concept | Location |
|---|---|---|
| Connect with Atlassian, site | Jira **connection** on the linked account (auth profile + `site_name` pre-requisite field -> connection_id) | connection (application `jira`, `connected_accounts`) |
| Reconnect / Disconnect | In-app connect with `connection_id` / `DELETE linked-account/integration/jira?connection_id=` | connection |
| Setup choice (one space vs space per project) | Default config (config_id = linked account id) field `setup_mode` | config `<linked account id>` · field `setup_mode` |
| Workspace mapping: space + structure | Default config fields `jira_space`, `structure_mapping` | config `<linked account id>` · fields `jira_space`, `structure_mapping` |
| Field mappings (+ directions) | Default config field `field_mappings` (Refold mapping field: lhs = Rocketlane field, rhs = Jira field) | config `<linked account id>` · field `field_mappings` |
| Value maps (status/priority/etc.) | Default config field `value_mappings` | config `<linked account id>` · field `value_mappings` |
| Sync rules (create/update triggers, conditions) | Config workflows `rocketlane_to_jira`, `jira_to_rocketlane` (enabled flag) with workflow field `rules` | config workflows · field `rules` |
| Project link + project-level mapping | Per-project config `rl-project-<projectId>`, same field ids + `rocketlane_project_id` | config `rl-project-<projectId>` |
| Jira metadata | Actions `list_projects`, `get_project_issue_type_hierarchy`, `get_create_field_metadata`, `get_project_statuses`, `httprequest` GET `/rest/api/3/priority`, `find_users` | actions |
| Create / link / update / transition work items | Actions `create_issue`, `get_issue`, `search_issues_jql`, `update_issue`, `get_available_transitions` + `transition_issue` | actions |
| Inbound (Jira -> Rocketlane) | Polling `search_issues_jql` until Refold workflows + webhooks exist | action `search_issues_jql` |
| Sync logs / retry | Local sync logs; each entry records the Refold `action_id` + status; Refold executions listed when present | local log, `GET /app/refold/jira/executions` |
| Object links (task <-> issue) | Local link table (Refold datastore later) | table `jira_item_links` |

`GET /app/refold/jira/overview` returns the same table (`concepts`) next to the live state.

## Config to declare in the Refold dashboard (Jira template)

Refold's public API cannot create config field definitions; they are created in the dashboard. Until they exist, a push is recorded as
`local-only` with the missing ids (the local database is authoritative either way). Declare, on the **Jira** app config template:

| Field id | Type (suggested) | Value we send |
|---|---|---|
| `setup_mode` | select / text | `single` or `per_project` |
| `jira_space` | text | Jira project key |
| `structure_mapping` | JSON | `{project, whichEpic?, fixedEpicKey?, phase, task, subtask}` (work type names, or `none` / `space` / `phase` / `skip`) |
| `field_mappings` | mapping (lhs = Rocketlane field, rhs = Jira field) | `{direction, rows:[{level, lhs:{id,label}, rhs:{id,label}, direction, defaultValue?, locked?}]}` |
| `value_mappings` | JSON | `{ "<level>:<rlField>": {j2r, r2j, miss, defaultJ2r?, defaultR2j?} }` |
| `rocketlane_project_id` | text | project id (project configs only) |

Workflows (ids exactly): `rocketlane_to_jira` and `jira_to_rocketlane`, each with workflow field `rules` (JSON): the outbound rule
(`{mode, root}`) and the inbound rule (`{enabled, mode, root, targetPhase}`). `enabled` is on when the rule is active and the mapping direction allows it.

After the PUT we GET the config back; any field or workflow field not present with our value is listed in `missingFields`
(`workflow:<id>`, `workflow:<id>.enabled`, `workflow:<id>.rules` for workflows). Refold may normalise values of some field types; a
normalised value would show as missing, not as an error.

## Actions used

All calls: `POST {base}/api/v2/integration-schema/jira/actions/{action_id}/execute`, headers `x-api-key`, `linked_account_id`, `connection_id` (when known).
The HTTP status is always 200: `node_status` / `http_status` carry Jira's result (`data` is Jira's raw REST body). Details and per-action notes: `refold/jira-actions.ts`.

| Action | Body we send | Verified |
|---|---|---|
| `list_projects` | `{}` | yes (real response) |
| `get_project_issue_type_hierarchy` | `{projectId}` | name unverified |
| `get_create_field_metadata` | `{projectIdOrKey, issueTypeId}` | names unverified |
| `get_project_statuses` | `{projectIdOrKey}` | name unverified |
| `httprequest` | `{method:'GET', url:'/rest/api/3/priority'}` | names unverified; falls back to the five default priorities |
| `search_issues_jql` | `{jql, fields:['*all'], maxResults, nextPageToken?}` | names unverified |
| `get_issue` | `{issueIdOrKey}` | name unverified |
| `create_issue` | `{fields:{project:{key}, issuetype:{name}, summary, description (ADF), assignee:{accountId}, priority:{name}, labels, duedate, parent:{key}, <start date field>, ...}}` | name unverified |
| `update_issue` | `{issueIdOrKey, fields:{only what changed}}` | names unverified |
| `get_available_transitions` / `transition_issue` | `{issueIdOrKey}` / `{issueIdOrKey, transition:{id}}` | names unverified |
| `find_users` | `{query: email}` | name unverified |
| `get_instance_info` | `{}` (site URL from `baseUrl`) | unverified |

Parameter names follow Jira's OpenAPI names (Refold builds these actions from it). Run `GET /app/refold/jira/actions-check` in live mode: it
fetches each action's schema and lists the names we send that Refold does not declare. Fix them in `jira-actions.ts` only.

## Polling (inbound)

Every `JIRA_POLL_INTERVAL_MS` (default 30 s), in the job runner, live mode with Jira connected: for each linked space, `search_issues_jql` with
`project = "X" AND updated >= -Nm ORDER BY updated ASC` (relative window since the stored cursor + 5 min, independent of time zones; pages by `nextPageToken`).
Results update the local mirror (`rj_work_items`) and append changelog rows (source `jira`) for the differences; the existing inbound pipeline then
updates Rocketlane. The first pass of a space is a baseline: unseen items are stored silently so existing Jira data is not replayed. Not run under
`NODE_ENV=test` unless `JIRA_SYNC_AUTORUN=true`. `POST /app/refold/jira/poll` runs one pass now.

## Limitations and open points

- Action parameter names other than `list_projects` are unconfirmed (see above).
- Atlassian often hides user emails; assignees without an email cannot be matched to Rocketlane users (outbound lookup uses `find_users`).
- Jira's "Start date" is a custom field: the field named "Start date" is exposed as `startdate`.
- Statuses are the union over the space's work types; transitions follow only what the workflow offers from the current status (no multi-hop).
- The mirror holds items the integration wrote or saw; deletions in Jira are not detected.
- Config push needs the dashboard template; the Refold side does not yet act on the config (no Refold workflows exist yet).
- In live mode, `reconnect()` on the provider only reports state; the reconnect is the in-app connect with `connection_id`.
- `reference/refold-public-api.yaml` is gitignored and not part of this repo.
