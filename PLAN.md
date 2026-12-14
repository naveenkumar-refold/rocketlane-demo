# Rocketlane mock platform: plan

Status: **approved 2026-12-14**, with the user's answers: Node installed by the user; `ExternalProvider` uses our own HTTP contract (Refold's API later); local-only for now, hosted on Vercel later; seed names OK.

## 0. What I read

| Input | Read | Notes |
|---|---|---|
| `reference/Rocketlane_Advanced_Jira_integration_functional_reference.docx` | All 17 sections | The source of truth for behaviour. |
| `reference/Rocketlane_API_Reference.md` | Parts 1, 2, 4 and 5 in full; Task and Phase object fields in Part 3 | I'll read the rest of Part 3 resource by resource while building milestone (a). |
| `reference/rocketlane-openapi.json` | Structure: 50 paths, 79 operations, 259 schemas, query filters declared per operation | Filters are spelled out as query parameters, so the filter parser can be driven by the spec. |
| `reference/Jira_integration_mock_v18.html` | `SLIDES`, the state object, the fake-Jira seed (`SITES`, `HIER`, `EXISTING`, `VSETS`, `FIELDS`), `wsLogs`, and the v18 task page (`taskView`, `tkMenu`, `tkPane`, `tkModal`) | I rendered the 14 slides in headless Chrome. |
| `screenshots/` | 22 of 28 viewed | 11, 14, 17, 31, 33 and 34 repeat patterns I've already seen; I'll compare against them in milestone (c). |
| `Rocketlane API — complete reference for building a mock.docx` (Downloads) | Checked | Same content as the `.md`. I'm treating the `.md` as the source. |
| `refold-public-api.yaml` (Downloads) | Outline only | Not listed in the brief. It may shape `ExternalProvider` (see the open questions at the end). |

## 1. Architecture

```
┌──────────────────────────── one Node process ────────────────────────────┐
│                                                                          │
│  /api/1.0/*  public API (79 ops)   /app/*  internal UI API   /__admin/*  │
│        │  auth · X-Request-Id · faults · Ajv validation          │       │
│        └───────────────┬──────────────────┬─────────────────────┘        │
│                        ▼                  ▼                              │
│              Domain services (projects, phases, tasks, fields, …)        │
│              one write path: validate → write → emit DomainEvent          │
│                        │                                                 │
│                 ┌──────┴───────── Event bus (in-process) ─────────┐      │
│                 ▼                                                 ▼      │
│     Webhook dispatcher                               IntegrationProvider │
│     automations → deliveries → log + retry           ├ FakeJiraProvider  │
│                                                      │   (fake Jira +    │
│                                                      │    sync engine)   │
│                                                      └ ExternalProvider  │
│                                                          (HTTP forward)  │
│                        ▼                                                 │
│                 SQLite (one file, shared by everything)                   │
└──────────────────────────────────────────────────────────────────────────┘
          ▲ React SPA (Vite dev server in dev, served by the same process in prod)
```

The main rule: **every write goes through the domain services.** Public API routes, the UI's internal routes, the dev panel and the Jira sync engine all call the same service functions. That's what keeps the UI and API consistent, and it means every change emits the same event, so webhooks and Jira sync fire whether a change came from the UI, the API or Jira.

### Stack

As the brief suggests: an npm-workspaces TypeScript monorepo.

| Concern | Choice | Why |
|---|---|---|
| Server | Fastify 5 | Uses Ajv natively, so OpenAPI schemas plug straight in as route schemas. |
| DB | SQLite through **libSQL** (`@libsql/client`) and Drizzle ORM | One local file now (`file:`), and the same code can point at a hosted libSQL (Turso) database when the mock moves to Vercel, whose functions have no persistent disk. Prebuilt binaries work on Node 26. |
| Request validation | Ajv, compiled from `rocketlane-openapi.json` request schemas at boot | Routes and validators come from the spec, not hand-copied. |
| Types | `openapi-typescript` generates `packages/api-types` | The UI and the server share response types. |
| Web | React 18, Vite, React Router, TanStack Query; plain CSS with design tokens | No UI kit: the design is matched to the screenshots by hand. |
| Tests | Vitest (unit, contract and webhook snapshots), Playwright (end-to-end) | Playwright uses the installed Chrome (`channel: 'chrome'`), so there's no browser download. |
| Run | `npm run dev` starts the server on :4000 and Vite on :5173 (proxied); `npm start` serves the built SPA from :4000 | Plus a multi-stage `Dockerfile`. |

### Repository layout

```
apps/server/       Fastify app
  src/api/         public /api/1.0 routes (generated table + handlers per resource)
  src/app-api/     internal routes for the SPA
  src/admin/       /__admin routes (webhooks, reset, faults, Jira simulation)
  src/domain/      services + event bus
  src/webhooks/    automations, dispatcher, deliveries
  src/integrations/
    provider.ts    IntegrationProvider interface
    fake-jira/     fake Jira store, sync engine, FakeJiraProvider
    external/      ExternalProvider (HTTP)
  src/db/          Drizzle schema, migrations, seed
apps/web/          React SPA
  src/ui/          shared components (rail, sidebar, header, tabs, table, drawer, pane, menu, pills, avatar, empty state)
  src/screens/     one folder per screen
packages/api-types generated from the OpenAPI spec
tests/contract     Vitest against the running server
tests/e2e          Playwright UC specs
reference/ screenshots/   the inputs (read-only)
```

## 2. Data model

IDs are integers from a shared sequence starting at 200, so they look like the docs' examples. Timestamps are stored as epoch ms and dates as `YYYY-MM-DD` text.

### 2.1 Rocketlane core (backs the public API)

| Table | Key columns / notes |
|---|---|
| `users` | id, email, first/last name, type (TEAM_MEMBER / PARTNER / CUSTOMER), status, role_id, company_id, capacity_minutes, holiday_calendar |
| `roles`, `placeholders` | seeded; templates reference placeholders |
| `api_keys` | id, name, key_hash, key_prefix, user_id, created_at. The plaintext is shown once on create. |
| `companies`, `company_notes` | account owner, NOTE-field notes and tags |
| `statuses` | object_type (PROJECT / PHASE / TASK), value, label, category (TODO / IN_PROGRESS / DONE), color |
| `priorities` | value, label |
| `fields`, `field_options` | object_type, type (immutable), label, description, enabled, section, private; options use a per-field `optionValue` counter |
| `field_values` | object_type, object_id, field_id, value_json |
| `projects`, `project_members` | members carry a role: member, customer or champion |
| `project_placeholders` | placeholder ↔ user assignments |
| `phases` | project_id, dates, actual dates, status, private, position |
| `tasks` | project_id, phase_id, parent_task_id, type, status, priority, dates and actual dates, effort, progress, at_risk, archived, private, billable, external_reference_id, description_html, private_note_html, position |
| `task_assignees`, `task_followers`, `task_dependencies` | members or placeholders |
| `templates`, `template_phases`, `template_tasks` | used by `sources` on project create and by `import-template` |
| `time_entries`, `time_entry_categories`, `time_offs`, `resource_allocations` | |
| `spaces`, `space_documents` | |
| `budgets`, `budget_rev_rec_plans`, `custom_rev_rec_configs` | |
| `invoices`, `invoice_lines`, `invoice_payments` | read-only via the API; seeded |
| `page_tokens` | token, query snapshot, offset, expires_at (15 min) |

### 2.2 Webhooks and events

| Table | Notes |
|---|---|
| `webhooks` | name, url, description, basic_auth_user, basic_auth_pass, enabled |
| `automations` | name, trigger (TASK_CREATED / UPDATED / DELETED, plus PROJECT_* and PHASE_* when the extended-events setting is on), filter_json (same condition-tree shape as Jira sync rules), webhook_id, enabled |
| `domain_events` | event_id, type, resource, before/after JSON, changed_fields, actor, occurred_at. An outbox replayable from the dev panel. |
| `webhook_deliveries` | event_id, webhook_id, request headers and body, response code and body (truncated), latency_ms, error, attempt, retry_of, sent_at |
| `settings` | `emitProjectPhaseEvents`, fault-injection config |

### 2.3 Advanced Jira: integration-owned tables

These sit behind `IntegrationProvider`, so they can move into the real integration later. The data model allows several connections, as the doc requires, although V1 uses one.

| Table | Notes |
|---|---|
| `jira_connections` | id, provider (`fake` / `external`), site, account_email, status (connected / disconnected / token_error), setup (`single` / `per_project` / null), last_success_at, created_at |
| `jira_mappings` | id, connection_id, scope (`workspace` / `project`), project_id (setup 2), space_key; **structure** (project_type or `none` or `space`, which_epic_mode = create / link / decide / fixed, fixed_epic_key, phase_type or `phase`, task_type, subtask_type or `skip`); direction (both / rl2j / j2rl); field_maps_json (per level: rows of rl_field, dir, jira_field, default); value_maps_json (per field: j2r, r2j, miss = skip / default); rules_out_json; rules_in_json (enabled, tree, target phase); updated_at |
| `jira_project_links` | project_id, mapping_id, space_key, epic_key, epic_mode_chosen, existing_tasks (`create` / `skip`), status (linked / paused), linked_at, last_synced_at |
| `jira_item_links` | rl_type (PROJECT / PHASE / TASK / SUBTASK), rl_id, jira_key, jira_type, space_key, source (rule / manual / inbound / project_link), linked_at, last_synced_at |
| `jira_sync_logs` | id, at, project_id, link_id, event, result (ok / failed / skipped), message, guidance, payload_json, retryable, retried_at, retry_of. Purged after 30 days. |
| `jira_sync_jobs` | Queue for batch creation and retries: kind, payload, state, attempts |

### 2.4 Fake Jira (only `FakeJiraProvider` touches these)

| Table | Seed, from the prototype |
|---|---|
| `fj_sites` | `safwaan-rl-jira`, `safwaan-rl-dept-2` |
| `fj_spaces` | SCRUM (company-managed, Premium), COM2 (company-managed, Standard), SP2MON (team-managed, on dept-2), plus ACME, GLX, INI, HOO, UMB and OPS for setup 2 |
| `fj_work_types` | space, name, level: SCRUM = Initiative (2); Epic and Customer Implementation (1); Story, Task, Bug (0); Sub-task (−1); and so on per `HIER` |
| `fj_fields` | space, work_type, id, name, type (string / text / date / datetime / number / option / multi-option / labels / user / priority / status / readonly), required_on_create. Includes **Team**, a required select on COM2 Story, which drives UC13. |
| `fj_statuses`, `fj_transitions` | To Do, In Progress, In Review, Blocked, Done with categories; one missing transition (Done → To Do) so "no path" can be tested |
| `fj_users` | matched to Rocketlane users by email, plus "Engineering bot" |
| `fj_work_items` | key, space, type, summary, description, status, assignee, priority, labels, due, start, parent_key, story_points, team, created, updated, resolved. Seeded with SCRUM-5/12/40/49/51/52/55/57/58/61 and COM2-8/14/21, as in the prototype. |
| `fj_changelog` | Jira-side changes, which the sync engine reads for inbound sync |

## 3. IntegrationProvider

```ts
interface IntegrationProvider {
  // connection
  getConnection(): Promise<Connection | null>
  beginConnect(): Promise<{ consentUrl: string }>          // fake: our own consent page
  completeConnect(site: string): Promise<Connection>
  reconnect(): Promise<Connection>; disconnect(): Promise<void>
  setSetup(mode: 'single' | 'per_project'): Promise<void>
  // Jira metadata (read live)
  listSites(); listSpaces(); getHierarchy(spaceKey); listFields(spaceKey, workType)
  listStatuses(spaceKey); listPriorities(); searchWorkItems(spaceKey, q, types?)
  // mappings
  getWorkspaceMapping(); saveWorkspaceMapping(m)           // validates structure + required fields
  getProjectMapping(projectId); saveProjectMapping(projectId, m)
  // project link
  previewProjectLink(projectId) → { summaryLine, choices }
  linkProject(projectId, opts); unlinkProject(projectId); getProjectLink(projectId)
  // object controls
  getObjectLink(rlType, rlId)                               // feeds the pane's Jira section
  prepareCreate(rlType, rlId)                               // pre-filled create dialog
  createWorkItem(rlType, rlId, form); linkWorkItem(rlType, rlId, key); unlinkObject(rlType, rlId)
  // logs
  listLogs({ filter, cursor }); retryLog(logId)
  // events in
  onRocketlaneEvent(evt: DomainEvent): Promise<void>        // the sync engine's outbound trigger
}
```

- **`FakeJiraProvider`** (default) implements all of this in-process against the `fj_*` tables, with a sync engine that applies the doc's rules (section 4 below).
- **`ExternalProvider`** forwards each method as `POST {baseUrl}/{method}` with a JSON body and a shared-secret header, and forwards `onRocketlaneEvent` as a webhook-style POST. The provider is chosen in Settings → Advanced Jira (hidden "Developer" section) or with `INTEGRATION_PROVIDER=external` and `EXTERNAL_PROVIDER_URL`. The HTTP contract is written up in `docs/external-provider.md` with an OpenAPI file. (Open question 2 asks whether this should target the Refold API instead.)

## 4. Sync engine (fake provider)

| Trigger | Behaviour (functional doc section) |
|---|---|
| Project linked, setup 1 | Epic created or linked per the which-Epic mode (§7); existing tasks queued in batches of 50 when the choice is "create"; a log row per batch and per item (§10, UC9) |
| Project linked, setup 2 | Project bound to the space; mapped phases get work items; tasks follow (UC5) |
| Task created or changed, and now meets an outbound rule | Work item of the mapped type created under the mapped parent (nearest mapped level above) (§7, §9) |
| Mapped field changed in Rocketlane | Jira updated if the field direction allows. Status goes through `fj_transitions`; if there's no path, the change is skipped and logged (§8). An unmatched value is left unchanged and logged. |
| Phase renamed or task moved (phase mapped) | Work item renamed or re-parented (§7) |
| Fake Jira change (from the dev panel) | Inbound field sync per direction; a new item matching an inbound rule becomes a Rocketlane task in the linked project (UC6) |
| Work type removed or required field added (dev panel) | Next sync fails, the log shows guidance, Retry re-runs it (UC13) |
| Disconnect | Links kept, sync paused, events logged as skipped; reconnecting resumes (UC12) |
| Unlink at any level | Link row deleted; nothing touched in Jira (UC11) |

Jira-originated writes into Rocketlane use the domain services with the actor "Jira integration", so they also fire Rocketlane webhooks. The changelog carries a `source: 'integration'` marker so an inbound change isn't echoed back to Jira.

## 5. Routes

### Public API: `/api/1.0/*`, all 79 operations
Generated from the spec: a route table built from `paths`, a request validator per operation, and a handler per `operationId` in `src/api/<resource>.ts`. The cross-cutting behaviour follows Part 1 and Part 5: `api-key` auth, `X-Request-Id`, the error envelope, `{data, pagination}`, cursor tokens, `field.op=value`, `match`, custom-field filters, `sortBy`/`sortOrder`, `includeFields`/`includeAllFields`, `userId`/`emailId` resolution, cascades, archive, actual dates on status-category transitions, and computed project metrics.

### Private admin: `/__admin/*` (header `x-admin-token`)
`POST/GET/PUT/DELETE /webhooks`, `POST/GET/DELETE /automations`, `GET /deliveries`, `POST /deliveries/:id/retry`, `POST /events/fire`, `POST /reset`, `GET/PUT /faults`, `GET /api-keys`, and fake-Jira simulation (`POST /jira/items/:key`, `POST /jira/spaces/:key/work-types/:name/remove`, `POST /jira/spaces/:key/fields`).

### Internal UI API: `/app/*` (cookie session as the seeded admin user)
Anything the public API lacks: statuses, priorities, templates, project members as shown in the UI, field sections, API keys, webhooks, automations, deliveries, current user, and `/app/jira/*`, a thin pass-through to `IntegrationProvider`.

## 6. Screens

The shell is the left icon rail (search, notifications, home, dashboards, customers, projects, tasks, people, templates; gift, chat, avatar) on a `#ECECEC` stage with a white rounded panel.

| Screen | Route | Ref | Data |
|---|---|---|---|
| Home | `/` | 01 | My tasks (empty state), personal tasks |
| Projects list | `/projects` | 02 | Live: status, current phases, progress, phase chevrons, due date |
| New project | `/projects/new` | 03 | Basic info works; Financials, teams and fields tabs follow the same pattern |
| Project → Overview | `/projects/:id/overview` | 12 | KPI cards, phases progress, project info |
| Project → Project plan (board and timeline) | `/projects/:id/plan` | 04, 05 | Phase columns or Gantt; add task |
| Project → List | `/projects/:id/list` | 06 | Task table, inline add |
| Project → Board | `/projects/:id/board` | 13 | Kanban by status, drag to change status |
| Task / subtask / phase pane | `?task=` or `?phase=` overlay | 07, 08, 09, 19 | Edit name, status, assignee, dates, priority, custom fields; subtasks; More actions with the Jira items; Jira section |
| Project settings → General, Team members, **Jira** | `/projects/:id/settings/*` | 10, 11, slides 8, 10–14 | |
| Templates: categories, list, editor | `/templates/*` | 14–17 | Phases and tasks editable |
| All tasks | `/tasks` | 18 | Saved-view sidebar filters work |
| Settings → Integrations | `/settings/integrations` | 20 | With an **Advanced Jira** card next to Jira |
| Settings → Jira (existing) | `/settings/integrations/jira` | 21 | Static "not connected" page |
| Settings → **Advanced Jira**: Connection / Mapping / Logs | `/settings/integrations/advanced-jira/*` | slides 1–9, 22 | Consent page at `/oauth/atlassian/consent` (Atlassian-style) |
| Settings → API | `/settings/api` | 30 | Create (key shown once), revoke |
| Settings → Project fields, Task fields, new-field drawer | `/settings/fields/*` | 31–33 | Backed by `fields` |
| Settings → Webhooks, drawer, delivery log | `/settings/webhooks` | 34, 35 | |
| Settings → Automations | `/settings/automations` | — (minimal) | Trigger, filter, Send webhook |
| Dev panel | `/__dev` | — | Reset and reseed, keys, deliveries, fire event, Jira simulation, faults |
| Everything else (Financials, Spaces, Chat, …) | | | Placeholder with an empty state |

Prototype styling (Inter, blue buttons) is replaced with the screenshots' styling: `system-ui`, black primary buttons, `#0F62FE` links and tabs. The prototype's "Workspace admin" and "Project owner" banners and the bottom slide bar are presentation devices, so they're dropped.

## 7. Seed data

- **Users**: the admin user tied to the default API key (Shrey Jariwala, as in the screenshots), team members (Karthik Ramaiah, Rachel, Richard Knox, Paul, Arnav Saxena, Priya Raman, Sam K.), 2 partners, 3–5 customers. Emails are on fake domains.
- **Statuses**: task statuses To do, In progress, Completed, Blocked, plus **Ready for engineering** (in-progress category, needed by UC2); project statuses Proposed, In progress, …; priorities Critical, High, Medium, Low.
- **Projects from screenshots 02, 04–06, 18**: [Sample] Acme 2 week onboarding (4 phases, the 16 tasks in screenshot 06); [Sample] Modert 5 week onboarding (phases and tasks visible in 18 and 19, filled in so the workspace totals 72 tasks); Sally Supervisor Opportunity, Test Project For Acme 2 and Test Opportunity (Proposed, empty).
- **Projects for the use cases**: *Acme Onboarding* (setup 1; phase "Engineering setup", 24 tasks, some "Ready for engineering") and *Globex Rollout* (setup 2; phases Discovery, Configuration, Integration build, Go-live).
- Everything else on Part 5's checklist: companies, custom fields of every type, 2 templates with placeholders, time entries and offs, allocations, spaces and documents, budgets of each billing type, revenue-recognition configs, invoices.
- **Advanced Jira** starts disconnected, so UC1 runs from scratch. The dev panel offers presets: "connected, setup 1 mapped" and "connected, setup 2".

## 8. Milestones

Each milestone ends runnable, with its tests passing, and gets a DECISIONS.md update.

| | Scope | Done when |
|---|---|---|
| **a. API, store, seed** | Monorepo, DB schema and migrations, seed, spec-driven routes for all 79 operations, auth, envelopes, pagination, filters, sort, shaping, behaviours | Contract suite green: every operation returns spec-valid payloads; auth, 404 and 400 cases; pagination across pages; each filter operator |
| **b. Webhooks and dev panel** | Event bus, automations, dispatcher (10 s timeout, 2xx = 200/204), delivery log and retry, admin endpoints, `/__dev`, fault injection | Snapshot tests for every event type; a local echo receiver test |
| **c. App shell and core screens** | Shared components and every screen in §6 except Advanced Jira | Screenshot diff at 1394×868 against each `screenshots/` file, differences fixed; editing a task in the UI shows a delivery in the log |
| **d. Advanced Jira on the fake provider** | Fake Jira, sync engine, all Advanced Jira screens, task/phase/subtask controls, Logs | Playwright UC1, UC2, UC5, UC7, UC8, UC11, UC13 green |
| **e. External provider and remaining E2E** | `ExternalProvider` and its contract doc, a stub server for tests, the remaining UCs (3, 4, 6, 9, 10, 12), Dockerfile | Full suite green against both providers (external pointed at a stub that wraps the fake) |

## 9. Delivery: branches, PRs and subagents

The foundation (`stage/0-foundation`) is written by the lead (Opus). It fixes the contracts every later branch builds on: the DB schema, event bus, service context, `IntegrationProvider` and its DTOs, the spec-driven route table, error envelope, design tokens, and a stub module per area so parallel branches don't collide. Implementation stages are built by Sonnet subagents, each in its own git worktree and branch. The lead reviews each one (diff, tests, screenshots) before pushing it and opening a PR against `main`.

| Wave | Branch | Builds | Depends on |
|---|---|---|---|
| 0 | `stage/0-foundation` | Contracts and scaffold (lead) | — |
| 1 | `stage/1a-api-core` | List engine, validation, projects, phases, tasks, users, fields, companies, full seed, contract harness | 0 |
| 1 | `stage/4a-fake-jira` | Fake Jira store and seed; provider connection, metadata, mapping (with validation) and logs | 0 |
| 1 | `stage/3a-ui-shell` | Rail, shared components, layouts, component gallery | 0 |
| 2 | `stage/1b-api-financials` | Time, allocations, spaces, budgets, invoices | 1a |
| 2 | `stage/2-webhooks` | Automations, dispatcher, delivery log, admin endpoints, fault injection, dev panel, webhook settings screens | 1a, 3a |
| 2 | `stage/3b-ui-core` | App API, core screens and task pane | 1a, 3a |
| 2 | `stage/4b-jira-sync` | Sync engine, project link, object create/link/unlink | 1a, 4a |
| 3 | `stage/4c-jira-ui` | Advanced Jira settings, project Jira page, pane controls | 3b, 4b |
| 4 | `stage/5-external-e2e` | `ExternalProvider` and its contract, Playwright UCs, Dockerfile, Vercel notes | all |

Branches in a later wave start from a local merge of the waves they depend on, so their PRs show the earlier waves' changes until those merge. **Merge PRs in wave order.**

## 10. Hosting on Vercel later (not built yet)

Vercel runs serverless functions with no persistent disk and no long-running processes. To host there: point `DATABASE_URL` at a hosted libSQL database (Turso); run the Fastify app as a single serverless function; run webhook dispatch and the sync-job queue inline per request or on a Vercel Cron, instead of in the background. Page tokens already live in the DB, not in memory, for this reason.

## 11. Questions resolved

1. Node: installed by the user (v26).
2. ExternalProvider: our own contract for now; Refold's API later.
3. Local only for now; Vercel later (section 10).
4. Seed names from the sandbox screenshots: OK.
