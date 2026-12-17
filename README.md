# Rocketlane mock platform

A working mock of Rocketlane: a web app that looks and behaves like Rocketlane, a backend serving
Rocketlane's public REST API (`/api/1.0`, all 79 operations), webhooks, and the Advanced Jira
integration screens on a swappable `IntegrationProvider` (fake Jira by default). It's a test bed
for integrations. See `PLAN.md` for the architecture and delivery plan.

## Prerequisites

- Node 22+ (developed on 26)
- `reference/rocketlane-openapi.json` (committed) is read at boot; set `OPENAPI_PATH` to use another copy.
  The other reference inputs (docs, mocks, screenshots) stay local and are gitignored.
- `DECISIONS.md` records every choice made where the docs were silent.

## Run

```bash
npm install
npm run dev          # API + UI: server on :4000, UI on http://localhost:5173 (Vite proxies /api, /app, /__admin)
npm run build        # type-check shared + server, build the SPA into apps/web/dist
npm start            # production-style: one process on :4000 serves API + built SPA (run `npm run build` first)
npm run db:reset     # wipe and reseed the local SQLite DB (apps/server/data/rocketlane.db)
```

Call the API with the seeded key:

```bash
curl -H 'api-key: rl-mock-dev-key' http://localhost:4000/api/1.0/projects
```

Admin endpoints (`/__admin/*`) need the header `x-admin-token: dev-admin-token`.

## Tests

```bash
npm test             # server tests (Vitest, in-memory DB): API contract, webhooks, Jira sync, external provider
npm run typecheck    # all workspaces
npm run test:e2e     # Playwright end-to-end (see below)
```

### End-to-end (Playwright)

`npm run test:e2e` starts its own API on `:4090` (fresh scratch DB under `test-results/`, background Jira sync on)
and Vite on `:5195`, then drives the UI in Chrome (`channel: 'chrome'`, 1394x868). Chrome must be installed; no
browser download is needed. Specs live in `e2e/`:

| Spec | Covers |
|---|---|
| `uc01-connect` | UC1 connect Jira and pick a setup |
| `uc02-setup1-epic` | UC2 Epic per project, two-way sync, rename |
| `uc03-uc04-existing-epic` | UC3 link an existing Epic, UC4 one Epic for all projects |
| `uc05-setup2-phases` | UC5 own space, phases as Epics |
| `uc06-jira-to-rl` | UC6 Jira work items come back as tasks |
| `uc07-create-by-hand`, `uc08-link-existing` | UC7, UC8 |
| `uc09-existing-tasks`, `uc10-relink`, `uc11-unlink` | UC9, UC10, UC11 |
| `uc12-connection` | UC12 disconnect, token error, switching sites |
| `uc13-failures` | UC13 skipped events, failures, Retry |
| `webhook` | Webhook + automation created in the UI, delivery received and logged |
| `dev-presets` | Dev panel Fake Jira presets |
| `refold-connect` | Refold mock: Log in to Jira on the Jira page (in-app Connect / Reconnect / Disconnect with the OAuth popup, key-based connect, Configure drawer |

Each test resets the database (`POST /__admin/reset`) and mostly starts from a dev-panel preset. Simulated Jira-side
changes and `sync-now` go through `/__admin/jira/*`.

## Dev panel

`/__dev` in the UI: reset and reseed, API keys, webhook deliveries, fire events, fault injection, settings, and a
**Fake Jira** section: edit or create Jira-side work items, break a space (remove a work type, add a required field),
force a token error, run the sync now, and two presets, **Preset: connected, setup 1 mapped** and
**Preset: connected, setup 2** (`POST /__admin/jira/preset/:name`, names `setup1-mapped` and `setup2`).

## Integration providers

The Advanced Jira screens talk to an `IntegrationProvider` (`packages/shared/src/provider.ts`) through
`POST /app/jira/rpc/:method`.

- `INTEGRATION_PROVIDER=fake` (default): an in-process fake Jira with the sync engine, plus the `/__admin/jira/*` simulation routes.
- `INTEGRATION_PROVIDER=external`: every method is forwarded over HTTP to another service
  (`POST {EXTERNAL_PROVIDER_URL}/rpc/{method}`, Rocketlane events to `{url}/events`), and that service can write back through
  `POST /integrations/external/callback`. The full contract is in `docs/external-provider-contract.md`;
  `scripts/external-provider-reference.ts` is a working reference implementation:

```bash
EXTERNAL_PROVIDER_SECRET=s3cret PORT=4100 npx tsx scripts/external-provider-reference.ts
INTEGRATION_PROVIDER=external EXTERNAL_PROVIDER_URL=http://localhost:4100 EXTERNAL_PROVIDER_SECRET=s3cret npm run dev
```

## Configuration

| Env var | Default | |
|---|---|---|
| `PORT` | `4000` | |
| `DATABASE_URL` | `file:apps/server/data/rocketlane.db` | Any libSQL URL; `:memory:` for tests; a hosted libSQL (Turso) URL for Vercel later |
| `DATABASE_AUTH_TOKEN` | | For hosted libSQL |
| `OPENAPI_PATH` | `reference/rocketlane-openapi.json` | The spec is required at boot (committed at this path) |
| `PUBLIC_BASE_URL` | `http://localhost:4000/api` | Used to build `pagination.nextPage` |
| `ADMIN_TOKEN` | `dev-admin-token` | |
| `INTEGRATION_PROVIDER` | `fake` | `fake` or `external` |
| `EXTERNAL_PROVIDER_URL` | | Base URL for `ExternalProvider` (required when `external`) |
| `EXTERNAL_PROVIDER_SECRET` | | Bearer secret in both directions (required when `external`) |
| `EXTERNAL_PROVIDER_TIMEOUT_MS` | `15000` | Per-call timeout; slower answers become `502 UPSTREAM_TIMEOUT` |
| `JIRA_SYNC_AUTORUN` | | `true` forces the background Jira sync runner on under `NODE_ENV=test` (it is on otherwise) |
| `REFOLD_BASE_URL` | `https://rocketlane.refold.ai` | Refold API base URL (overrides the stored setting; live mode only) |
| `REFOLD_API_KEY` | | Refold Org API key, `pk...` production or `tk...` test (overrides the stored key; never returned to the browser) |
| `REFOLD_LINKED_ACCOUNT_ID` | `rocketlane-<workspace company slug>` | Refold linked account that represents this workspace |
| `REFOLD_TIMEOUT_MS` | `10000` | Per-call timeout for live Refold calls |
| `WEB_DIST_PATH` | `apps/web/dist` | Where the server finds the built SPA |
| `SEED_ON_EMPTY` | `true` | Seed an empty database at boot |
| `LOG_LEVEL` | `info` | |

## Refold integrations

Settings → Integrations shows the app cards from the design (Zapier, Jira, Salesforce, Slack, Workato, HubSpot, NetSuite). Only
**Jira** is live: it opens `/settings/integrations/jira`, laid out like the prototype. **Log in to Jira** opens Refold's connect
(Site Name, then Atlassian's consent). Once connected, the page shows Status, Jira account, Jira site and Permissions, Reconnect ·
Disconnect, and **How projects connect to Jira**. Saving "Each project connects to its own space" ends there; saving "One space for all
projects" turns on the **Mappings** tab, which shows the fields of a Refold config of the project (default "Rocketlane - Jira
Integration", changeable in the header's Refold button): the config id stored earlier, else an existing config of the project, else a
newly created one (`GET /app/refold/jira/mapping-config`). The tab has two sections:

- **Jira space**: the spaces come from the project's "Jira Spaces Data Source" workflow. Changing the space reloads the Structure section and clears it.
- **Project, phase, task and subtask**: the space's work types (and their levels) come from the "Jira Work Types API" workflow. Each row
  only offers types exactly one level below the row above it, a type used by one row is greyed out in the others, and a choice that no
  longer fits is cleared with "Please re-select" (rules in `packages/shared/src/jira-structure.ts`).

**Save changes** runs "Jira Structure Validate API" and, only if it answers `valid: true`, writes Jira Space and Project / Phase / Task /
Subtask Work Type (as text) to the config. Workflows run through `callRefoldWorkflow` (`apps/server/src/refold/jira-structure.ts`):
`POST /api/v2/public/workflow/{id}/execute` with the `project_id` header, then `GET /api/v2/public/execution/{id}` until the run
completes; the output is the response node's `latest_output`. Workflows and fields are found by name. Powered by [Refold](https://refold.ai)
(API reference: `reference/refold-public-api.yaml`). Connection settings live in the `settings` table (key `refold`) and are edited
in the UI (Configure). The API key is write-only: the browser only ever sees `apiKeySet` and its last 4 characters.

**Field Mapping** (after Structure) has one tab per level whose Work Type is a Jira work type ("Task ⇄ Story"; levels set to No work
item / Stays a phase / Don't sync have none). `GET /app/refold/jira/field-mapping` returns the tabs, the saved mappings and the mapping
direction; each tab's Rocketlane and Jira fields, type compatibility and default rows come from the "Jira Field Mapping Options API"
workflow (`GET /app/refold/jira/field-mapping/options?level=&space_id=&work_type_id=`). Rows follow live rules (rules in
`packages/shared/src/jira-field-mapping.ts`): only compatible Jira fields are offered, a Jira field is written by one row only, a
read-only Jira field can only be read, required Jira fields need a row or a default value, and "Map values" is offered when both
fields have values (a yes/no field has Yes/No; not for Status). **Save** (`POST /app/refold/jira/field-mapping`) runs "Jira Field
Mapping Validate API"; errors are shown and nothing is written; warnings are shown with **Save anyway** (re-posts with `force: true`);
otherwise `{"version":1, ...payload}` is written as a JSON object to the level's "Project / Phase / Task / Subtask Field Mapping" config
field. In mock mode the workflows answer with realistic fields and live-style validation messages (`apps/server/src/refold/mock-field-mapping.ts`).

Connecting happens **in the app**, not on Refold's hosted portal. **Connect** opens a modal with the app's connection fields
(for Jira: Site Name) and, when several Auth Profiles are eligible, a profile picker. For OAuth apps the server asks Refold for the
authorization URL and the browser opens it in a popup; Refold's own callback stores the token and the modal polls the app every 3 s
(up to 180 s) until a new active connection appears, then closes the popup and refreshes the project's apps. Key-based apps save their
fields directly, with no popup. Each connection has **Reconnect** and **Disconnect**; a connection whose status is not `active`
shows "Needs reconnect".

- **Mock mode (default)**: an in-process Refold with 9 apps and one project (apps Jira, Rocketlane, Salesforce, HiBob) and realistic auth schemas (Jira with a Site Name field, Salesforce with
  two profiles, key-based HiBob, HubSpot with one expired connection), no network. OAuth connect returns a local
  "Mock OAuth consent" page (`/__refold/oauth/:code`, single-use, 5 minute expiry) where **Authorize** activates the connection.
  State is stored in the DB and cleared by `/__admin/reset`.
- **Live mode**: calls the real API with the Org API key (`x-api-key`): `PUT /api/v2/public/linked-account` (on save),
  `GET /api/v2/public/application[?slug=]` (header `linked_account_id`), `GET /api/v2/public/auth-schema/{slug}` and
  `GET /api/v2/public/auth-profile` for the form, `DELETE /api/v2/public/linked-account/integration/{slug}` to disconnect.
  With a session token (`POST /api/v2/public/session-token`) as Bearer it calls `POST /api/v1/{slug}/integrate` (OAuth) or
  `POST /api/v2/app/{slug}/save` (key-based), and `GET /api/v2/f-sdk/application/{slug}` for field placeholders. The last three are
  the endpoints Refold's own SDK uses; the public spec has no equivalent. Authorization URLs and field values are never stored or logged.

Internal routes: `GET|PUT /app/refold/settings`, `POST /app/refold/test`, `GET /app/refold/applications`,
`GET /app/refold/applications/:slug`, `GET /app/refold/applications/:slug/connect-form`,
`POST /app/refold/applications/:slug/connect` (`{fields, authProfileId?, connectionId?}` returns `{authUrl}` or `{connected}`),
`DELETE /app/refold/applications/:slug/connections/:connectionId?`.
Refold failures come back in the usual error envelope with codes `REFOLD_UNAUTHORIZED`, `REFOLD_NOT_FOUND`,
`REFOLD_RATE_LIMITED` (with `retryAfter` seconds), `REFOLD_UNAVAILABLE` and `REFOLD_ERROR` (Refold's own message, e.g. no OAuth client
credentials). Tests only use mock mode or a local fake server.

### Advanced Jira on Refold

The Jira card in Settings → Integrations is the home of Advanced Jira, powered by Refold. The **connection** is the Refold Jira connection
(the in-app Connect above). **Jira data and writes** go through Refold Jira actions in live mode and through the in-process fake Jira in mock
mode (`JiraBackend`: `FakeJiraBackend` or `RefoldJiraBackend`, picked per call from the Refold mode). **Mappings and settings** stay in the local
database (authoritative) and are mirrored, best effort, to Refold as app configs (`setup_mode`, `jira_space`, `structure_mapping`,
`field_mappings`, `value_mappings`, workflows `rocketlane_to_jira` / `jira_to_rocketlane`). Inbound changes are polled with the
`search_issues_jql` action every 30 s (`JIRA_POLL_INTERVAL_MS`; never under `NODE_ENV=test` unless `JIRA_SYNC_AUTORUN=true`).
Concept table, config field ids to declare in Refold's Jira template, action usage and limitations: `docs/refold-jira-mapping.md`.
Routes: `GET /app/refold/jira/overview`, `POST /app/refold/jira/push` (re-push all configs), `POST /app/refold/jira/poll`,
`GET /app/refold/jira/executions`, `GET /app/refold/jira/actions-check` (live: parameter names we send vs Refold's action schemas).

## Docker and hosting

`docker build -t rocketlane-mock .` (the image copies the committed `reference/rocketlane-openapi.json` and reads it from
`/app/reference/` unless `OPENAPI_PATH` says otherwise), then `docker run -p 4000:4000 -v rl-data:/data rocketlane-mock`.
Notes for Vercel/Turso are in `docs/deploy-vercel.md`.

## Layout

```
apps/server     Fastify + libSQL/Drizzle: public API, /app (UI API), /__admin, webhooks, integrations
apps/web        React + Vite SPA
packages/shared Types shared by server and web: domain events, condition trees, IntegrationProvider
e2e             Playwright specs (UC1-UC13, webhooks)
docs            External provider contract, Vercel notes
scripts         external-provider-reference.ts, screenshot.mjs
```
