# Rocketlane Jira app

This folder packages the repo's Jira settings page as a Rocketlane Marketplace (custom) app, built and deployed with Rocketlane's
CLI `rli` (`@rocketlane/rli`). It is not an npm workspace of the repo: it has its own `package.json` and `node_modules`.

| Part | Source | Built into |
| --- | --- | --- |
| Manifest | `index.js` | `rli-dist/rli-server.js` (by `rli build`) |
| Server action `jiraApi`, `onAppInstall`, `onAppUninstall` | `apps/server/src/rl-app/` | `server-actions/lib/jira-server.cjs` (by `npm run build:rl-app`) |
| Widget `jira-settings` (left nav, "Jira") | `widgets/src/` and `apps/web` | `dist/` (by `rli build`) |
| Widget `jira-project` (project tab, "Jira") | same bundle (`apps/web/src/rl-app/ProjectJiraApp.tsx`) | `dist/` |

`server-actions/lib/` and `widgets/src/generated/` are generated and git-ignored.

## Build and run

From the repo root:

```sh
npm run build:rl-app        # server bundle (apps/server) + widget bundle (apps/web)
cd rocketlane-app
npm install                 # once
npm run dev                 # rli dev: local runtime with .rli/installation.json and .rli/kv.json
npm run build               # rli build
npm run deploy              # rli deploy (needs a Rocketlane developer login)
```

`.rli/installation.json` holds placeholder installation values for `rli dev` only. Put your own test key in it locally and never commit it.

## Installation fields

Only what differs per customer is asked:

| Name | Type | Meaning |
| --- | --- | --- |
| `refoldApiKey` | TEXT, secure | Refold Org API key (`pk...` production, `tk...` test) |
| `jiraAdminEmail` | TEXT | A Jira user with the Jira Administrators permission: the Jira webhook is created as this user |
| `jiraAdminApiToken` | TEXT, secure | That user's Atlassian API token; used only for the webhook API |

Everything else is fixed: Refold at `https://rocketlane.refold.ai`, the Refold project **Rocketlane - Jira Integration**, the linked
account `rl-<Rocketlane account id>`, the Jira site from the Jira connection, a webhook for every issue. (The parameters
`refoldBaseUrl`, `refoldProject`, `refoldLinkedAccountId`, `jiraWebhookJql`, `jiraSiteUrl` and `jiraWebhookUrl` are still read when
present, for tests and `rli dev`.)

A secure value may reach the action as a string or as `{ key, value }`; both are read.

## Server side

`apps/server/src/rl-app/` is TypeScript in the server workspace, bundled with esbuild (platform node, CommonJS, target node18) into one
file that `server-actions/jira-api.js` requires. The bundle contains the same Refold settings code the web app's Fastify routes use
(`apps/server/src/refold/`), through a small runtime interface (`RefoldEnv`: settings, Refold client, key/value store) instead of the
database. The build fails if the bundle pulls in the database (`@libsql`, `drizzle`).

### `jiraApi` server action

The widget calls `client.data.invoke('jiraApi', { method, path, body? })`. `path` may carry a query string. The action answers
`{ status, body }` with the status and JSON body the Fastify route would send; expected errors are not thrown but come back as
`{ errors: [{ errorCode, errorMessage, field? }] }` with their status (400, 401, 404, 429, 502, 503...). An unknown route is a 404.
The platform wraps the result as `{ response, success, errors }`.

| Method | Path | As in the web app |
| --- | --- | --- |
| GET | `/app/refold/jira/mapping-config` | yes |
| GET | `/app/refold/jira/structure` | yes |
| GET | `/app/refold/jira/spaces` | yes |
| GET | `/app/refold/jira/work-types?space_id=` | yes |
| POST | `/app/refold/jira/structure` | yes |
| GET | `/app/refold/jira/field-mapping` | yes |
| GET | `/app/refold/jira/field-mapping/options?level=&space_id=&work_type_id=` | yes |
| POST | `/app/refold/jira/field-mapping` | yes |
| GET | `/app/refold/applications` | yes |
| GET | `/app/refold/applications/:slug` | yes |
| GET | `/app/refold/applications/:slug/connect-form?authType=` | yes |
| POST | `/app/refold/applications/:slug/connect` | yes |
| DELETE | `/app/refold/applications/:slug/connections/:connectionId?` | yes |
| GET | `/app/rl/connection` | app only |
| PUT | `/app/rl/setup` body `{ setup: 'single' \| 'per_project' }` | app only (400 on another value) |
| GET | `/app/rl/project?rl_project=` | app only: the project's link `{ rlProjectId, configId, linked, linkedAt }` |
| POST | `/app/rl/project/link?rl_project=` | app only: Link to Jira (creates the project's config) |

`/app/rl/connection` (and `PUT /app/rl/setup`) answer:

```ts
{
  linkedAccountId: string;
  refold: { configured: boolean; error: string | null };   // configured: an API key is set; error: Refold could not be asked
  jira: { status: 'connected' | 'disconnected' | 'not_connected'; site: string | null; account: string | null; connectionId: string | null };
  setup: 'single' | 'per_project' | null;
}
```

`disconnected` means Refold holds a Jira connection that needs reconnecting; `not_connected` means it holds none.

### Linked account

Each Rocketlane workspace uses one Refold linked account. It is, first match wins:

1. the `refoldLinkedAccountId` installation field;
2. kv `refold.linkedAccountId` (written by `onAppInstall`);
3. `rl-<Rocketlane account id>`, the account id read from the action context
   (`context.installation.productAccountId`, else `context.account.accountId`, else `context.account.id`).

With none of them the action answers 400 "This installation has no Refold linked account yet; reinstall the app or set Refold linked
account ID".

### Lifecycle

- `onAppInstall`: without `refoldLinkedAccountId`, upserts the Refold linked account `rl-<account id>` (`PUT /api/v2/public/linked-account`,
  `udf.rocketlane_account_id`) and stores its id in kv `refold.linkedAccountId` (set only if absent). Once stored, a reinstall does
  nothing. Problems are logged and returned, never thrown, so the install itself does not fail.
  If nothing is stored when the server action runs (the install event did not arrive, or failed), the action creates
  `rl-<account id>` the same way on its first call.
- `onAppUninstall`: clears the app's kv keys (`refold.linkedAccountId`, `jira.setup`, `jira.refold-jira-mapping-config`). The Refold
  linked account, its Jira connection and its project config are kept: whether an uninstall should remove them is a product decision
  for later.

### Key/value store

| Key | Value |
| --- | --- |
| `refold.linkedAccountId` | the linked account created on install |
| `jira.setup` | `single` or `per_project` |
| `jira.refold-jira-mapping-config` | the Refold config id the Mappings tab uses (and the base URL / account / project it belongs to) |

The API key is never logged, stored in kv or returned.

### Local testing without Rocketlane

The repo's server (`npm run dev` at the root, not in production) exposes `POST /app/rl-app/invoke` with body
`{ action: 'jiraApi', payload: { method, path, body? } }`. It runs the same `jiraApi` with an installation made from the local Refold
settings (Settings > Integrations > Configure Refold: key, base URL, project, linked account), a kv stored in the `settings` table
(keys `rl-app:<key>`), and answers 200 with `{ status, body }`. In mock mode it uses the in-process mock Refold.

Tests: `apps/server/test/rl-app.test.ts` (`cd apps/server && npx vitest run test/rl-app.test.ts`).

## Widget

The screens are the web app's own components (`apps/web/src/integrations/jira/`: Mappings, Field mapping, the Jira connect flow),
mounted by `apps/web/src/rl-app/` with three tabs: **Connection**, **Mappings** and **Field mapping** (the last two once "One space for
all projects" is saved). There is no Logs tab: the sync does not run in the app.

To avoid two copies of React and differences between Vite and the webpack setup `rli build` uses, the UI is pre-built:

1. `npm run build:rl-app -w apps/web` (part of the root `npm run build:rl-app`) builds `apps/web/src/rl-app/main.tsx` with Vite into
   `widgets/src/generated/jira-settings.js` (an ES module with React inside, about 450 KB), `jira-settings.css` and `jira-settings.d.ts`.
2. `widgets/src/index.tsx` is the entry `rli build` compiles. It waits for `window.rliSdk`, initialises it, and calls
   `mount(rootElement, { invoke, notify })`:
   - `invoke(req)` = `client.data.invoke('jiraApi', req, { async: true })` (async, because Mappings calls run Refold workflows that can
     take up to about 45 s); `success: false` or a reply without `{ status, body }` becomes an error;
   - `notify(type, message)` = `client.interface.show('notification', { type, message })`, so toasts look native.
3. `widgets/public/index.html` loads Rocketlane's SDK (`https://rli-sdk.s3.us-east-1.amazonaws.com/index.js`).

Inside the bundle, `api()` (`apps/web/src/api.ts`) sends every request through the transport set by `mount`, so the screens behave
exactly as in the web app.

### Check the widget in a normal browser

```sh
npm run dev                                                   # repo root: server on :4000, web on :5173
API_TARGET=http://localhost:4000 npm run dev:rl-app -w apps/web   # harness on :5215
open http://localhost:5215/rl-app.html
```

The harness mounts the same bundle source with a transport that posts to `POST /app/rl-app/invoke` (above). Its e2e test runs only
when pointed at a running harness: `RL_APP_HARNESS_URL=http://localhost:5215 npx playwright test e2e/rl-app-harness.spec.ts`.

## Making the custom app, step by step

1. Raise `version` in `index.js` (and `package.json`): Rocketlane refuses an upload whose version is not greater than the last
   uploaded one ("Version is not greater than last uploaded version").
2. `npm run build:rl-app` at the repo root.
3. `cd rocketlane-app && npm install`.
4. `npm run build` (`rli build`). It validates the manifest, widget, server action, installation fields and event handlers, and writes
   `dist/`, `rli-dist/` and `app.zip`.
5. Upload `app.zip`. In `@rocketlane/rli` 1.7.0-beta.29 the `login`, `deploy` and `list` commands are switched off, so send
   `app.zip` to your Rocketlane partner contact, or use a CLI version they give you where `npx rli login -t <token>` works (the
   token goes to the OS keychain, service `rli`, never into this folder) and then `npm run deploy`, which uploads `app.zip` to an
   app already registered to your developer account.
   **`app.zip` includes `.rli/installation.json`.** Put the placeholder key back in it before building a zip to upload.
6. In Rocketlane, install the app and fill in the installation fields: your Refold API key, and the Refold linked account ID if this
   workspace should use an existing linked account (otherwise `rl-<account id>` is created).
7. To see it before publishing: in the Rocketlane browser tab run `localStorage.setItem('rl-dev-mode', 'true')`, reload, run
   `npm run dev` here, and open the **Jira** item in the left navigation.

## Project tab ("Each project connects to its own space")

The second widget, `jira-project` (location `project_tab`), is a **Jira** tab inside each project. It is the same bundle: the entry
reads `widgetId` from its URL and, for this widget, the project from `client.data.get('project')` (its id and name).

- **Jira is not connected**: the tab says so; there is nothing to set up.
- **Workspace uses one space for all projects**: the tab says so, and follows the admin's **Project Work Item Mode** (Mappings,
  below the Project row). *Create a new {T} for each project* and *One {T} for all projects*: nothing to choose. *Project owner links
  an existing {T}* and *Project owner decides*: the owner searches Jira ("Search Jira Work Items") and links one, or unlinks it. The
  item's Jira id is saved in the Rocketlane project custom field **Jira Work Item ID** (a text field of projects; the workflow creates
  it the first time it is needed), by the Refold workflow **Rocketlane Jira Work Item ID API** (`{ action: "get" | "set", project_id, work_item_id }`).
  Routes: `GET`/`PUT /app/rl/project/work-item?rl_project=<id>` `{ id | null }`.
- **Each project connects to its own space**: the tab shows **Link to Jira**. It creates the project's own Refold config,
  `<linked account id>-project-<Rocketlane project id>`, copying the workspace's Jira connection from the linked account's default
  config, so nobody logs in again. Then the tab has the project's own **Mappings** (Project starts at "No work item": the space
  stands for the project) and **Field mapping**, the same screens as the workspace page.
- Every Mappings / Field mapping request of the tab carries `rl_project=<id>`; the server then reads and writes that project's config
  (409 `PROJECT_NOT_LINKED` before linking, 409 `PER_PROJECT_OFF` unless the workspace uses per-project setup), and runs the
  Refold workflows with that config (`config_id` header). The connection and the Refold applications stay workspace-wide.
- Harness: `http://localhost:5215/rl-app.html?project=<id>&projectName=<name>`.

## If the widget is blank or shows an error

The widget logs every start-up step to the browser console with the prefix `[Jira app]`, and shows any error in the page instead of
going blank. The widget runs in an iframe on `s3.us-east-1.amazonaws.com`, so in Chrome DevTools choose that frame in the console's
context menu (it says `top` by default), or type `Jira app` in the console filter.

| Last `[Jira app]` line | Meaning |
| --- | --- |
| none | The widget's script did not run: check the Network tab for `main.*.js` and the SDK `index.js` |
| `SDK found; calling init()` | The SDK could not register the widget with the Rocketlane page (after 15 s the widget says so) |
| `mounted`, then `jiraApi ... failed` / `unexpected reply` | The `jiraApi` server action failed; the logged reply shows why |
| `The screen crashed:` | A bug in the screen; the stack is shown in the page |
| `first jiraApi reply, as received:` | Shows the exact shape Rocketlane hands back for a server action (the widget peels `{ response }`, `{ success, result }`, `{ status \| statusCode, body }` and JSON-string layers) |

Warnings on the Rocketlane page such as `Invalid origin 'https://s3.us-east-1.amazonaws.com' for comlink proxy` come from the host
page, not from this app.

## Status value mapping

On each Field mapping pill (task, subtask, phase), the Status → Status row has **Map values**. The dialog reads both lists from the
optional Refold workflow **Jira Status Values API** (`GET /app/refold/jira/field-mapping/status-values?level=&space_id=&work_type_id=`):

```
in:  { "level": "task", "space_id": "<Jira space id>", "work_type_id": "<Jira work type id>" }
out: { "rocketlane_statuses": [{ "value": 1, "label": "To do", "category": "todo" }, ...],
       "jira_statuses": [{ "id": "10001", "name": "In Review", "statusCategory": { "key": "indeterminate" } }, ...] }
```

A category is `todo` / `in_progress` / `done` or Jira's key (`new` / `indeterminate` / `done`); a Rocketlane status with none uses its
built-in one (1 To do, 2 In progress, 3 Completed). One table per direction the row syncs in; every status starts on
"Default (by category)": Jira → Rocketlane takes the built-in Rocketlane status of the category, Rocketlane → Jira the first Jira status
of the category. Only statuses set to something else go into the row's `value_map` (Rocketlane number → Jira status id under
`rl_to_jira`, Jira status id → Rocketlane number under `jira_to_rl`); the row's other keys (such as `values: "by_category"`), the other
rows and any top-level keys the app doesn't know are kept when the tab's **Save config** writes the mapping.

## Sync rules

The Jira page's **Sync rules** tab (one space for all projects) chooses which records sync, one tab per direction. Each tab reads and
writes one JSON config field of the Refold project, like the field mappings: **Jira Sync Rules** (Rocketlane tasks, Rocketlane → Jira)
and **Jira to Rocketlane Sync Rules** (Jira work items, Jira → Rocketlane). Saved as a JSON object:

```json
{ "version": 1, "default": { "rules": [] }, "projects": { "<rocketlane project id>": { "rules": [] } } }
```

- `default` holds the workspace rules. A project's entry in `projects` replaces them for that project (no merging). On the project's
  Jira tab: *Use workspace rules* (no entry; choosing it deletes the entry) or *Custom rules for this project* (starts from a copy).
  A project with its own Jira settings ("Each project connects to its own space") edits its own config's `default`.
- A rule is `{ id, name, enabled, condition }` (Rocketlane → Jira may also carry `action`, kept but not shown). Rules are checked top
  to bottom, the first enabled match wins; they can be dragged (or moved with the arrows) and turned off.
- Rocketlane → Jira rules each say which work item they decide about: `work_item` is `project`, `phase`, `task` or `subtask` (a rule
  saved without one is a task rule). The work item is picked once per rule; its conditions use that work item's fields. A record syncs
  only when it passes its own work item's rules and those of every work item above it (project → phase → task → sub-task), each
  checked as above; a work item with no enabled rules lets everything through. So a project rule stops all of a project's records and
  a phase rule the tasks in its phases (phases that stay in Rocketlane are never sent themselves). Sub-task rules are shown disabled
  while the Mappings tab's Sub-task is "Don't sync". Jira → Rocketlane rules have no work item.
- A condition is a group `{ op: "AND" | "OR", children }` of groups and leaves `{ field, operator, value }`, two levels of nesting below
  the rule. Operators: `eq neq contains not_contains starts_with` (one value), `in not_in` (a list), `gt gte lt lte` (a number or
  YYYY-MM-DD), `is_empty is_not_empty` (no value). Text ignores case and surrounding spaces; on a list field any one item may match.
- No rules, no enabled rules, or an empty, missing or unreadable setting: everything syncs.
- Save is blocked until every rule passes the checks (an empty group never matches; every leaf needs a field, an operator and, except
  the empty checks, a value). The server checks again and writes nothing otherwise, so the setting is always valid JSON.
- The logic (checks, matching, the plain-English summary) is `packages/shared/src/sync-rules.ts`, used by the page, its Preview and
  the server.

The field pickers come from the workflow **Jira Sync Rules Options API**: its `schema` gives each work item's fields
(`{ key, label, type, options?, custom? }`, `type` one of `text single_choice multi_choice user date number yes_no`; `options` are
`{ value, label }`, the value is what is saved) and `operators` the operators of each type, which the page offers and the checks
enforce. Values a field comes without are filled from the workflow's flat lists (`task_statuses`, `phases`, `users`,
`custom_field_options`). With `{ rl_project_id, include_tasks: true }` it also gives a project's `project`, `phase_records`, `tasks`
and `subtasks` for **Preview**, which runs the draft rules on every record, with its parents, in the browser. Without a `schema` (an
older workflow, or before it answers) each work item has built-in fields, the task custom fields come from **Jira Field Mapping
Options API** (for the saved space and Task Work Type), and values are typed. Jira → Rocketlane takes Jira's priorities from that
answer and the work types from **Jira Work Types API**.

That workflow can take minutes (about 3 on a large workspace), longer than Refold's synchronous answer allows (HTTP 500 after about a
minute). So it runs in Refold's background: `GET /sync-rules` answers at once with the saved rules and the built-in fields; the page
then asks `GET /sync-rules/options`, which starts the run (or checks the one it started; the execution id is kept in the app's
storage under `<key>.run`) and answers `pending: true` until it has finished. The page asks again every 4 s; no request waits for
the workflow. Its lists are kept per project (`jira.sync-rule-options.v2.<project | workspace>`): fresh for 10 minutes; older ones are
shown at once while a new run fetches them. Preview runs the same way (`pending` until the project's records arrive); its records are
not kept.

Routes: `GET /app/refold/jira/sync-rules`, `PUT /app/refold/jira/sync-rules` `{ direction, scope: "default" | "project", rules | null }`,
`GET /app/refold/jira/sync-rules/options`, `GET /app/refold/jira/sync-rules/preview?project_id=` (all also with `rl_project`, from the project tab).

## Jira webhook

The webhook URL is built in: `npm run build:rl-app` reads `JIRA_WEBHOOK_URL` from `rocketlane-app/.env` (git-ignored, as the URL holds
real Refold ids) or the environment, with `{linkedAccountId}` where each account's id goes. Without it the build warns and the app
makes no webhook. With the Jira admin's email and API token set, the app makes a Jira **admin webhook** (Jira settings → System →
Webhooks) for the linked account with Jira's webhook REST API: `GET`, `POST` and `PUT /rest/webhooks/1.0/webhook`. Refold's OAuth Jira
connection can't call that API (Jira answers 401 "scope does not match"), so these calls go straight to the Jira site as the admin
(basic auth). Code: `apps/server/src/refold/jira-webhook.ts`, `apps/server/src/rl-app/webhook.ts`.

- **Events:** every admin webhook event of Jira Cloud (issues, comments, worklogs, attachments, issue links, issue properties,
  projects, versions, users, Jira settings, sprints, boards, work types, filters). **Scope:** `jiraWebhookJql`, or every issue.
- **When:** at install if the account's Jira is already connected. Otherwise on the first Jira page load after Jira is connected.
  Admin webhooks don't expire, so nothing runs on a schedule.
- **One per linked account:** recorded in kv `jira.jira-webhook`. A webhook Jira already has with the same URL is adopted (also one
  made by hand) and given every event. A new URL or JQL updates the same webhook (`PUT`).
- If Jira refuses (wrong token, user not a Jira admin), the Connection tab says why; a page load tries again at most hourly.
  The API token is never stored in kv, returned to the page or logged.

## Speed

Each screen request is a server action run (the widget's SDK checks for the result every 500 ms), and each run calls Refold several
times. To keep that short:

- **One request per screen.** Mappings: `GET /app/refold/jira/mappings` (structure, Jira spaces, the saved space's work types).
  Field mapping: `GET /app/refold/jira/field-mapping/screen` (view, every pill's options, spaces). A part that fails comes back as
  `{ value: null, error }` and the screen asks for it on its own route; only the main view fails the request.
- **Each Refold read once per request** (`apps/server/src/refold/request-cache.ts`): steps that need the same project, workflow list or
  config share one call; a write forgets what was read.
- **Lookups kept in the app's storage** (kv `jira.refold-lookups`, 10 minutes): the Refold project and its workflow list, so the next
  requests skip them (about 1.4 s measured). Config values are always read fresh. A missing workflow or field, or a "not found" from
  Refold, forgets them, so a workflow added in Refold shows on the next load. Uninstall clears the key.
- **Synchronous workflow runs** (`sync_execution: true`): Refold answers with the run's result, so nothing is polled. If an answer
  has no result, the run is polled as before.
- Independent reads run at the same time (the project and the stored config id; spaces alongside the structure; all pills' options).

## Known limits of this version

- Rocketlane cannot add items to a project's Settings menu; the project's Jira page is a project tab (`project_tab`).
- Unlinking a project (removing its config) is not in the app yet.
- No sync log in the app; the sync itself runs in Refold workflows, driven by events.
- The Refold Org API key is an installation field of each installation. For a Marketplace listing it should become an app-level secret
  instead, once Rocketlane supports app-level secrets.
- `rli` is a beta (`1.7.0-beta.29`); its template reads the SDK result as `resp.response ?? resp`, and so do we.
