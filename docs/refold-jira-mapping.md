# Advanced Jira on Refold

How the Advanced Jira prototype concepts map to Refold, what to declare in the Refold dashboard, and what is still open.
Code: `apps/server/src/refold/jira-*.ts`, `apps/server/src/integrations/fake-jira/backend.ts`.

## Concept mapping

The Jira block is backed by a Refold **Project** (default name `Rocketlane - Jira Integration`; Settings -> Refold has a project picker and
an optional project id). A project bundles apps (`allowed_applications`), project-level config fields, workflows and per-account configs.
Config values are written to the project, not to the Jira application config.

| Prototype concept | Refold concept | Location |
|---|---|---|
| Connect with Atlassian, site | Jira **connection** on the linked account (auth profile + `site_name` pre-requisite field -> connection_id); the project config's `connections.jira` selects which one the app uses | connection (application `jira`, `connected_accounts`) |
| Reconnect / Disconnect | In-app connect with `connection_id` / `DELETE linked-account/integration/jira?connection_id=` | connection |
| Setup choice (one space vs space per project) | Project config field **Setup Mode** (default config = linked account id) | project · config field `Setup Mode` |
| Workspace mapping: space + structure | Project config fields **Jira Space**, **Structure Mapping** | project · config fields |
| Field mappings (+ directions) | Project config field **Field Mappings** (lhs = Rocketlane field, rhs = Jira field) | project · config field |
| Value maps (status/priority/etc.) | Project config field **Value Mappings** | project · config field |
| Sync rules (create/update triggers, conditions) | Project workflows **Rocketlane to Jira**, **Jira to Rocketlane** (enabled flag) with workflow field **Rules** | project · workflows |
| Project link + project-level mapping | Per-project config `rl-project-<projectId>` of the same project: same fields + **Rocketlane Project ID** | project · config `rl-project-<projectId>` |
| Jira metadata | Actions `list_projects`, `get_project_issue_type_hierarchy`, `get_create_field_metadata`, `get_project_statuses`, `httprequest` GET `/rest/api/3/priority`, `find_users` | actions |
| Create / link / update / transition work items | Actions `create_issue`, `get_issue`, `search_issues_jql`, `update_issue`, `get_available_transitions` + `transition_issue` | actions |
| Inbound (Jira -> Rocketlane) | Polling `search_issues_jql` until Refold workflows + webhooks exist | action `search_issues_jql` |
| Sync logs / retry | Local sync logs; each entry records the Refold `action_id` + status; Refold executions listed when present | local log, `GET /app/refold/jira/executions` |
| Object links (task <-> issue) | Local link table (Refold datastore later) | table `jira_item_links` |

`GET /app/refold/jira/overview` returns the same table (`concepts`, locations naming the project) plus `project` and `bindings`.

## What the admin adds to the project in Refold

Refold's public API cannot create config field or workflow definitions: build them in the Refold dashboard, on the project, with exactly
these names (matching ignores case and punctuation: `Setup Mode`, `setup_mode` and `setup-mode` are the same). The Jira app must be in the
project's allowed applications. Nothing else needs configuring in this app: concepts are bound **by name**.

| Concept | Kind | Expected name in the project | Type | Value we write |
|---|---|---|---|---|
| `setup_mode` | config field | `Setup Mode` | select (`one_space`, `space_per_project`) or text | `one_space` / `space_per_project` / null |
| `jira_space` | config field | `Jira Space` | text | Jira project key |
| `structure_mapping` | config field | `Structure Mapping` | text | `{project, whichEpic?, fixedEpicKey?, phase, task, subtask}` |
| `field_mappings` | config field | `Field Mappings` | text | `{direction, rows:[{level, lhs:{id,label}, rhs:{id,label}, direction, defaultValue?, locked?}]}` |
| `value_mappings` | config field | `Value Mappings` | text | `{ "<level>:<rlField>": {j2r, r2j, miss, defaultJ2r?, defaultR2j?} }` |
| `rocketlane_project_id` | config field | `Rocketlane Project ID` | text | project id (project configs only) |
| `rocketlane_to_jira` | workflow | `Rocketlane to Jira` | workflow field `Rules` (text) | enabled + outbound rule `{mode, root}` |
| `jira_to_rocketlane` | workflow | `Jira to Rocketlane` | workflow field `Rules` (text) | enabled + inbound rule `{enabled, mode, root, targetPhase}` |

Other fields in the project (for example `Sync comments`) are left alone: every push reads the current config, overlays only the bound
values and PUTs the full set (the endpoint replaces fields and workflows).

Text-typed fields (`text`, `textarea`, `string`) hold objects as **JSON strings**; they are parsed back when read. A `select` gets the plain string.

### Config ids and the push

- Default config (`config_id` = the linked account id): workspace settings. `rl-project-<rocketlaneProjectId>`: one per linked Rocketlane project. All live under the one Refold project (`project_id`).
- A push is `POST /api/v2/public/config` (get-or-create) -> `PUT /api/v2/public/config` (full set) -> `GET .../projects/{id}/config[/{configId}]`.
- Concepts with no matching field/workflow are not sent. They are listed in `missingFields` by expected name (`Field Mappings`, `workflow:Rocketlane to Jira`, `workflow:Rocketlane to Jira.Rules`, `workflow:<name>.enabled`) and the config shows `local-only`. A value Refold normalised also shows as missing. The local database is authoritative either way.
- A missing project (no project with that name / id) is recorded as `error`.
- The project config's `connections.jira`, when set, chooses which Jira connection the actions use; otherwise the first active one.

### Server routes (session auth)

`GET /app/refold/projects?search=` (picker), `GET /app/refold/project?configId=` (project, apps with their connections, fields with values,
workflows, bindings; never fails for Refold problems: `found:false` / `error`), `PUT /app/refold/project/config` (merge and PUT the full set),
`PATCH /app/refold/project/workflows/:workflowId` (`{enabled}`).

## Actions used

All calls: `POST {base}/api/v2/integration-schema/jira/actions/{action_id}/execute`, headers `x-api-key`, `linked_account_id`, `connection_id` (when known).
The HTTP status is always 200: `node_status` / `http_status` carry Jira's result (`data` is Jira's raw REST body). Details and per-action notes: `refold/jira-actions.ts`.

| Action | Body we send (verified against the live schemas 2026-12-15) |
|---|---|
| `list_projects` | `{}` |
| `get_project_issue_type_hierarchy` | `{projectId}` (numeric id) |
| `get_create_field_metadata` | `{projectIdOrKey, issueTypeId}` |
| `get_project_statuses` | `{projectIdOrKey}` |
| `httprequest` | `{method:'GET', url_path:'/rest/api/3/priority'}` (`base_url` unset) |
| `search_issues_jql` | `{jql, fields:['*all'], maxResults, nextPageToken?}` |
| `get_issue` | `{issueId}` |
| `create_issue` | `{project_id, issuetype_id, summary, description? (ADF), labels?, assignee_id?, parent_key?, priority_id?, additionalFields?:{duedate, <start date field>, custom...}}` (ids resolved from metadata) |
| `update_issue` | `{issueId, summary?, labels?, fields?:{description (ADF), duedate, priority:{id}, assignee:{accountId}, parent, custom...}}` |
| `get_available_transitions` / `transition_issue` | `{issueId}` / `{issueId, transition_id}` |
| `find_users` | `{query: email}` |
| `get_instance_info` | `{}` |

`GET /app/refold/jira/actions-check` (live mode) re-checks the names against Refold's action schemas. Fix names in `jira-actions.ts` only.

## Polling (inbound)

Every `JIRA_POLL_INTERVAL_MS` (default 30 s), in the job runner, live mode with Jira connected: for each linked space, `search_issues_jql` with
`project = "X" AND updated >= -Nm ORDER BY updated ASC` (relative window since the stored cursor + 5 min, independent of time zones; pages by `nextPageToken`).
Results update the local mirror (`rj_work_items`) and append changelog rows (source `jira`) for the differences; the existing inbound pipeline then
updates Rocketlane. The first pass of a space is a baseline: unseen items are stored silently so existing Jira data is not replayed. Not run under
`NODE_ENV=test` unless `JIRA_SYNC_AUTORUN=true`. `POST /app/refold/jira/poll` runs one pass now.

## Limitations and open points

- Atlassian often hides user emails; assignees without an email cannot be matched to Rocketlane users (outbound lookup uses `find_users`).
- Jira's "Start date" is a custom field: the field named "Start date" is exposed as `startdate`.
- Statuses are the union over the space's work types; transitions follow only what the workflow offers from the current status (no multi-hop).
- The mirror holds items the integration wrote or saw; deletions in Jira are not detected.
- Config push needs the project's fields/workflows to exist (see above); the Refold side does not yet act on the config.
- In live mode, `reconnect()` on the provider only reports state; the reconnect is the in-app connect with `connection_id`.
- `reference/refold-public-api.yaml` is gitignored and not part of this repo.
