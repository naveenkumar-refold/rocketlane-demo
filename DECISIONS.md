# Decisions where the docs were silent

Each entry: what the docs leave open, what the mock does, and why. Check these against the real platform.

| # | Area | Docs say | Mock does | Why |
|---|---|---|---|---|
| D1 | Unknown filter field or operator | "400 or ignore (not documented)" | 400 `BAD_REQUEST`, `field` set to the parameter name | Surfaces integration bugs instead of silently returning everything. |
| D2 | Invalid `sortBy` | Not documented | 400 `BAD_REQUEST`, `field: "sortBy"` | Same reason as D1. |
| D3 | Expired or unknown `pageToken` | Valid 15 minutes | 400 `BAD_REQUEST`, `field: "pageToken"` | Lets clients test their restart-from-scratch path. |
| D4 | Page token with conflicting query parameters | "Keep the filters and sort with the token" | The token's stored query wins; other parameters are ignored | Matches the guide's advice. |
| D5 | Rate limiting | Not documented | Off by default; fault injection can return 429 `{"errors":[{"errorCode":"TOO_MANY_REQUESTS",…}]}` with `Retry-After` | Resilience testing without guessing real limits. |
| D6 | Webhook retries | Not documented | No automatic retries; manual Retry in the delivery log and dev panel | Matches the documented "exactly one delivery". |
| D7 | Webhook URL scheme | HTTPS only | HTTPS required, except `http://localhost`, `http://127.0.0.1` and hosts on an allowlist setting | Local receivers are usually plain HTTP. |
| D8 | Webhook `resourceType` for project and phase events | Only `TASK` documented | `PROJECT` / `PHASE`, with `data.project` / `data.phase` shaped like the API objects; behind a setting, off by default | Follows the task pattern. |
| D9 | Prototype vs doc: Logs columns | Prototype adds a "Mapping" column; the doc says when, project, event, result | Doc columns only | The brief says the doc wins. |
| D10 | Prototype vs brief: where Advanced Jira lives | The doc says Settings → Integrations → Jira | A separate **Advanced Jira** card and page; the existing Jira card stays | The brief asks for a card next to Jira, and the doc says it ships alongside the existing integration. |
| D11 | Batch size for existing tasks on link | "In batches" | 50 per batch | The prototype's default. |
| D12 | Echo prevention | Not described | Changes written by the sync engine carry `source=integration` and aren't sent back to the other side | Avoids ping-pong loops in two-way sync. |
| D13 | List filtering | Not specified | Filters, sorting and paging run in memory over the built API objects | Matches the API shapes exactly; fine at mock scale. |
| D14 | Connecting a different Jira site | "Requires confirmation" | `completeConnect(site, { confirm: true })`; without it, 400 with `field: siteId`; links and mappings kept | Doc §4. |
| D15 | Retrying a log row | Not specified | Creates a new outcome row (`retryOf` = original) and stamps the original with `retried_at`; non-retryable rows can still be retried; with no handler, a failed "Nothing to retry" row | Keeps history; retry is a tester tool. |
| D16 | Logs error count | "With the error count" | Counts every failed row, including ones already retried | Simple, and honest about history. |
| D17 | Default mapping for a space with no Epic level (team-managed) | Not specified | Setup 1: project → no work item; setup 2: phase stays a phase | Only valid choices are offered. |
| D18 | Top of the structure chain | "Exactly one level below the row above" | With no mapped level above (project is none or the space), the first mapped level may be level 0 or 1 | A setup-2 space has no level above 1; a task directly under the space is allowed. |
| D19 | Locking the mapping's space and structure | "Locked while linked" | Workspace mapping is locked while any project is linked to it; a project mapping while that project is linked; field maps and rules stay editable | Doc §10 and UC5. |
| D20 | Required-on-create coverage | "Mapped or given a default" | Covered if mapped `rl2j`/`both`, or any row for that field has a non-empty `defaultValue` | Doc §8. |
| D21 | Read-only Jira fields | Key, Created, Resolved | Type `readonly`, compatible with Rocketlane TEXT, DATE and NUMBER; direction `j2rl` or `off` only | Doc §8 and UC6. |
| D22 | New fake work items | Not specified | Priority Medium; first workflow status; an unknown assignee email leaves the item unassigned | Unknown users aren't invented. |
| D23 | Settings sidebar items not visible in any screenshot | — | A "Workspace" section holds Integrations, Rate cards, Invoicing and Expenses | Best guess; check against the real app. |
| D24 | Brand logos | — | Generic inline SVG placeholders, not the vendors' artwork | Avoids copying logos. |
| D25 | Default list order | Not specified | With no `sortBy`, id ascending; `sortOrder` (default DESC) applies only with `sortBy`; nulls last | Stable pages. |
| D26 | Filter matching | Operators listed; semantics not | Only filters the operation declares are accepted; `eq` exact; `cn`/`nc` case-insensitive; array fields (assignees) match if any element matches | Strict, so integration bugs surface. |
| D27 | Page tokens | Valid 15 min | Reusable until expiry; each page issues a new token carrying the original query | Clients may re-fetch a page. |
| D28 | `pageSize` < 1 or non-numeric | Not specified | 400 `field: pageSize` | Consistent with D1. |
| D29 | Custom-field filters | Not declared in the spec | Accepted on the list endpoint of the matching object type only | Follows Part 1. |
| D30 | Validation vs not-found order | Not specified | Body and path validation (400) before reference lookups (404) | Cheaper checks first. |
| D31 | Null and empty values | Not specified | In PUT, `null` or `""` clears the field; responses omit absent values rather than sending `null` | Matches the published examples. |
| D32 | Project `owner` on create | Spec marks it required; docs say it defaults to the caller | Optional; defaults to the API key's user | Docs win. |
| D33 | Customer by `companyName` on project create | Not specified | Case-insensitive match; an unknown name creates the company | Matches "accept by companyName". |
| D34 | Company and field uniqueness | Not specified | Company names unique (case-insensitive); field labels unique per object type; deleting a company with projects is 400 | Avoids ambiguous references. |
| D35 | No-op PUT | Not specified | No event, no `updatedAt` bump | Prevents spurious webhooks. |
| D36 | `changedFields` | Lists changed fields | Excludes `updatedAt` / `updatedBy`; derived fields count (a status change reports `["status","startDateActual"]`) | Faithful to the object diff. |
| D37 | Actual dates | Set on entering in-progress / completed categories | Also set at creation; leaving the completed category clears `dueDateActual` | Consistent state. |
| D38 | Template import | Not specified | Events: PROJECT_CREATED, then PHASE/TASK_CREATED per item, then PROJECT_UPDATED (`sources`, `dueDate`); due date = start + duration − 1 | Each object announces itself. |
| D39 | Assigning a placeholder to a user | Not specified | User becomes a project member and an assignee on that placeholder's tasks (TASK_UPDATED each) | Matches product behaviour. |
| D40 | Cascade order on delete | "Should cascade" | Events children-first: tasks, phases, then project; time entries soft-deleted | Receivers can clean up bottom-up. |
| D41 | Webhook passwords | Not specified | Never returned by the API; stored delivery logs show `Basic ***` (the real header goes on the wire) | Don't leak secrets in the UI. |
| D42 | Empty assignee set | "Sent as `{}`" | `{}` for `data.task.assignees` and for `assignees` in `changeLog.from`/`to`; followers keep `{members:[],placeholders:[]}` | The doc names assignees only. |
| D43 | Automation filters | Not documented | Fields: phase, status, priority, project, assignee (email), follower, `field:<id>` (value or label), any top-level key; case-insensitive; no filter = always matches | Covers the trigger conditions testers need. |
| D44 | Deleting a webhook | Not specified | Also deletes its automations; disabled webhooks/automations are skipped with no delivery row | No dangling automations. |
| D45 | Redirects from a receiver | Not specified | Not followed; a 3xx counts as a failure | Only 200/204 succeed (Part 4). |
| D46 | Retrying a delivery | Not specified | Uses the webhook's current URL and auth, same body with a new `eventTriggeredAt`; `attempt` + 1; 400 if the webhook was deleted | Lets testers fix a URL and retry. |
| D47 | Event replay (dev panel) | — | Re-delivers through webhooks only, not through Jira sync | Avoids duplicate work items. |
| D48 | `budgetHours` decimal | "Hours.minutes decimal"; example 1.65 = 1 h 39 min | Stored as minutes (`round(h×60)`), returned as minutes/60 to 2 decimals | The worded rule contradicts its own example; the example wins. |
| D49 | Time-off CUSTOM cap | "Capped at capacity" | Currently capped at the weekly `capacityInMinutes` (2400); FULL_DAY = capacity/5, HALF_DAY = half | Changed at wave-2 integration: CUSTOM is capped at one working day (capacity/5 = 480). |
| D50 | Time entry defaults | Not specified | `user` defaults to the API key's user; with no budget, the project's default budget is attached; soft delete, listed only with `includeDeleted.eq=true` | Matches product behaviour. |
| D51 | Budget status and defaults | Not specified | Uses the project status list; first budget in a project is the default; currency from the project; contract blocks that don't match the billing type are dropped | |
| D52 | Recognition-plan PUTs | "Replace the whole plan" | New ids each time; empty array clears; revenue/percentage derived from each other via `budgetAmount`; total ≤ 100% | |
| D53 | Invoice amounts | Not specified | Computed from line items and payments; only `status` is stored | Keeps totals consistent. |
| D54 | Allocation date filter | Not specified | Returns allocations within [`startDate`, `endDate`]; reversed dates 400 | |
| D55 | Changes while disconnected | "Sync pauses" | One skipped log row per event for linked projects; Jira-side changes made while disconnected are marked processed, not replayed on reconnect; local clean-up (deletes) still runs | Reconnect resumes from now. |
| D56 | Epic ownership | Not specified | Only an Epic the project created gets project name/owner/due-date writes; linked or fixed Epics are Jira-owned; Epics may be shared by several projects (UC3/UC4) | Don't overwrite a shared Epic. |
| D57 | Field direction vs creation | Not specified | `j2rl` mapping: nothing created in Jira (preview refuses create modes); `rl2j`: no inbound; a field row set to off with a default still supplies the default on create | |
| D58 | Subtasks and rules | Not specified | Rules evaluated for top-level tasks only; subtasks follow their parent (created after it); existing-task counts include subtasks | Matches "subtasks follow their task". |
| D59 | Missing parent work item | Not specified | Creating a task's work item when its mapped phase has none creates the phase's item first | Keeps the hierarchy. |
| D60 | Inbound scope | Not specified | Only level-0 items become tasks, level −1 subtasks when the parent is linked; Epics never come in; in setup 1 the item must be under a linked project's Epic; missing target phase → no phase; no backfill of existing items | |
| D61 | Unlink then edit | Not specified | No tombstone: if an unlinked task still meets the rule on its next change, a new work item is created | Schema has no suppression flag; revisit if testers object. |
| D62 | Retry semantics | "Retry re-runs" | Full sync of that one object, ignoring rules; outcome is a new row, original marked retried | Consistent with D15. |
| D63 | Unlinking at project level | Not specified | `unlinkObject('PROJECT')` drops only the Epic link; the project stays linked | Project unlink is `unlinkProject`. |
| D64 | Task and phase `budgets` | Spec lists the field, no rule | Each task and phase reports its project's default budget | Matches screenshot 09 ("Default Project Budget"). |
| D65 | Reconnect flow | Not specified | Reconnect goes back through the Atlassian consent page (`/oauth/atlassian/consent?reconnect=1`) | Mirrors a real OAuth refresh. |
| D66 | Mapping tab with setup 2 | Not specified | Workspace Mapping tab hidden for setup 2; the mapping lives on each project's Jira page | Setup 2 maps per project. |
| D67 | Manual-create attribution | "Created from Rocketlane by …" footer | Acting user passed as optional `actor` on `CreateWorkItemForm` / `LinkProjectOptions`; the RPC route fills it from the session (client values ignored) | Closes the 4b contract gap. |
| D68 | Logs direction filter | Mock shows a direction filter | Omitted: `SyncLog` has no direction field; status/project/search filters are client-side | Avoids a contract change late. |
| D69 | External provider errors | Not specified | Timeout → 502 `UPSTREAM_TIMEOUT` (15 s, `EXTERNAL_PROVIDER_TIMEOUT_MS`); refused → 502 `UPSTREAM_UNAVAILABLE`; malformed reply → 502 `UPSTREAM_ERROR`; upstream envelopes pass through with their status | Clear failure modes for the Refold implementation. |
| D70 | External callback | Not specified | `POST /integrations/external/callback`, same bearer secret, `{ops:[…]}` run as actor source `integration`; optional `X-Actor-Email` | Lets the external service write back without echo. |
| D71 | Runtime packaging | Not specified | Server runs from TS source via `tsx` (shared package is TS-only); OpenAPI spec read from `reference/` or `OPENAPI_PATH`; data on a `/data` volume | Simplest working image; Dockerfile not built locally (no Docker). |
| D72 | Dev presets | PLAN §7 | `setup1-mapped` and `setup2`; each resets the whole database first | Deterministic starting points for testers and E2E. |
| D73 | Refold connect UX | Hosted portal (earlier stage) | In-app Connect modal replaces the hosted portal; the portal route, `createConnectUrl` and the mock hosted page are removed | Users stay in the app; the modal renders the same fields Refold's portal asks for. |
| D74 | Refold endpoints | Public spec only | Connect uses `POST /api/v1/{slug}/integrate` (OAuth) and `POST /api/v2/app/{slug}/save` (key-based) with a session token, and `GET /api/v2/f-sdk/application/{slug}` for placeholders only | These are what Refold's own SDK calls; the public spec has no equivalent. Placeholders are best effort. |
| D75 | Connect form and profiles | Not specified | Fields are the auth schema's `connection_fields` (`oauth2`: first grant), minus `disabled`; `profile_fields` are never asked. Profiles offered: shared (no linked account) or ours, matching the auth type; only `{id, name, isDefault}` reach the browser | Mirrors Refold's portal; client credentials stay server side. |
| D76 | Connect success rule | Not specified | Poll the app every 3 s for 180 s. Success: an active connection not present before (same `connection_id` when reconnecting); a single-auth app with no active connection before succeeds on any active one. Popup closed + 6 s without success stops with "Try again" | Copy of the Refold SDK rule; the extra single-auth clause stops an already-active app counting as an instant success on Reconnect. |
| D77 | Popup handling | Not specified | `window.open` runs synchronously in the click, before the server call; the authorization URL is assigned afterwards and the popup is closed on any failure | Avoids popup blockers. |
