# External provider contract

The Rocketlane mock can hand the whole Advanced Jira integration to an external HTTP service
(for example Refold). Set `INTEGRATION_PROVIDER=external`, `EXTERNAL_PROVIDER_URL` and
`EXTERNAL_PROVIDER_SECRET`. The mock keeps all UI, domain and webhook behaviour; the external
service owns connection state, Jira access, mappings, links, logs and the sync engine.

Types referenced below (`Connection`, `Mapping`, `ProjectLink`, ...) are defined in
`packages/shared/src/provider.ts` (the `IntegrationProvider` interface, source of truth) and
`packages/shared/src/events.ts` (`DomainEvent`). Behaviour is specified by
`reference/Rocketlane_Advanced_Jira_integration_functional_reference.docx` (UC1 to UC13).
A working reference implementation is `scripts/external-provider-reference.ts`.

## Transport

| | |
|---|---|
| Rocketlane to provider | `POST {EXTERNAL_PROVIDER_URL}/rpc/{method}` and `POST {EXTERNAL_PROVIDER_URL}/events` |
| Provider to Rocketlane | `POST {rocketlane}/integrations/external/callback` |
| Auth (both directions) | `Authorization: Bearer {EXTERNAL_PROVIDER_SECRET}` (same shared secret) |
| Body | `application/json` |
| Correlation | Rocketlane sends `X-Request-Id: <uuid>` on every call; echo it back on the response |
| Timeout | 15 s per call (`EXTERNAL_PROVIDER_TIMEOUT_MS`), then `502 UPSTREAM_TIMEOUT` to the UI |
| Single tenant | The mock has one Rocketlane workspace and one Jira connection; there is no tenant id |

## RPC calls

Request: `{ "args": [ ...positional arguments... ] }`. Arguments are exactly the parameters of the
`IntegrationProvider` method, in order, JSON-serialised. Omitted trailing optional arguments may be absent.

Success (HTTP 200): `{ "result": <value> }`. Methods returning `void` return `{ "result": null }`.
An unknown method returns 404.

Failure: any non-2xx status with the Rocketlane error envelope

```json
{ "errors": [ { "errorCode": "BAD_REQUEST", "errorMessage": "Bad Request: ...", "field": "siteId" } ] }
```

Rocketlane relays the status, `errorCode`, `errorMessage` and `field` to the UI unchanged, and the UI shows
`errorMessage`, so write it for end users (the functional reference lists the exact wording for many cases).
Use 400 for user-fixable problems (validation, "Jira isn't connected", unsupported choices), 401 for a bad
secret, 404 for unknown ids, 5xx for your own faults. A non-2xx without an envelope, or a 2xx without a
`result` key, is reported as `502 UPSTREAM_ERROR`.

Errors Rocketlane itself generates when it cannot get an answer:

| Condition | Status | errorCode |
|---|---|---|
| No answer within 15 s | 502 | `UPSTREAM_TIMEOUT` |
| Connection refused / DNS failure | 502 | `UPSTREAM_UNAVAILABLE` |
| Malformed or non-envelope error | 502 | `UPSTREAM_ERROR` |

### Methods

`Acting user`: for `linkProject` (args[1]) and `createWorkItem` (args[2]) the Rocketlane UI fills the options
object's `actor` field `{ userId, email, name }` before the call. Use it to write
"Created from Rocketlane by <name>" into created work items.

Connection

| Method | Args | Result |
|---|---|---|
| `getConnection` | none | `Connection \| null` |
| `listSites` | none | `JiraSite[]` |
| `completeConnect` | `siteId: string, opts?: { confirm?: boolean }` | `Connection`. Switching to a different site than the stored one requires `confirm: true`, otherwise 400 |
| `reconnect` | none | `Connection` |
| `disconnect` | none | `null` |
| `setSetup` | `mode: 'single' \| 'per_project'` | `Connection` |

Jira metadata (read live; 400 "Jira isn't connected" when not connected)

| Method | Args | Result |
|---|---|---|
| `listSpaces` | none | `JiraSpace[]` |
| `getHierarchy` | `spaceKey` | `SpaceHierarchy` |
| `listFields` | `spaceKey, workType` | `JiraField[]` |
| `listStatuses` | `spaceKey` | `JiraStatus[]` |
| `listPriorities` | none | `string[]` |
| `searchWorkItems` | `spaceKey, query, types?: string[]` | `JiraWorkItemSummary[]` |

Mappings

| Method | Args | Result |
|---|---|---|
| `getWorkspaceMapping` | none | `Mapping \| null` |
| `saveWorkspaceMapping` | `mapping: Mapping` | `{ mapping: Mapping, validation: MappingValidation }`. Persist only when `validation.ok` |
| `getProjectMapping` | `projectId` | `Mapping \| null` |
| `saveProjectMapping` | `projectId, mapping: Mapping` | `{ mapping, validation }` |
| `defaultMapping` | `scope: 'workspace' \| 'project', spaceKey: string \| null` | `Mapping` (unsaved defaults, `id: null`) |
| `validateMapping` | `mapping: Mapping` | `MappingValidation` |

Project link

| Method | Args | Result |
|---|---|---|
| `previewProjectLink` | `projectId` | `ProjectLinkPreview` |
| `linkProject` | `projectId, opts: LinkProjectOptions` | `ProjectLink` |
| `unlinkProject` | `projectId` | `null` |
| `getProjectLink` | `projectId` | `ProjectLink \| null` |

Phase / task / subtask controls (`type` is `RlObjectType`: `PROJECT`, `PHASE`, `TASK`, `SUBTASK`)

| Method | Args | Result |
|---|---|---|
| `getObjectLink` | `type, id` | `ObjectLinkState` |
| `prepareCreate` | `type, id` | `CreateDialogPrefill` |
| `createWorkItem` | `type, id, form: CreateWorkItemForm` | `ObjectLinkState` |
| `linkWorkItem` | `type, id, key` | `ObjectLinkState` |
| `unlinkObject` | `type, id` | `null` |
| `listProjectObjectLinks` | `projectId` | `Record<string,string>`, e.g. `{ "TASK:318": "SCRUM-58" }` |

Logs

| Method | Args | Result |
|---|---|---|
| `listLogs` | `q: { filter: 'all' \| 'errors', cursor?: string \| null, limit?: number }` | `LogPage` |
| `retryLog` | `logId` | `SyncLog` |

`onRocketlaneEvent` is not an RPC; it is `POST /events` below.

## Events (Rocketlane to provider)

`POST {url}/events` with a `DomainEvent` as the body (`eventId`, `eventType`, `resourceType`, `resourceId`,
`projectId`, `before`, `after`, `changedFields`, `actor`, `occurredAt`). `before`/`after` are full public-API
Task / Project / Phase objects. Respond with any 2xx (202 recommended) promptly and process asynchronously.

Delivery is fire-and-forget: Rocketlane does not retry, never blocks a user action on it, and only logs
failures. Events whose `actor.source` is `integration` are changes your own callback made; skip them (echo
prevention). Use `eventId` as the idempotency key; the same event can be delivered again if replayed from the dev panel.

To read more data than an event carries, call the Rocketlane public API (`/api/1.0`, `api-key` header).

## Callback (provider to Rocketlane)

`POST {rocketlane}/integrations/external/callback`, bearer secret as above. Body:

```json
{ "ops": [ { "op": "updateTask", "args": { "taskId": 318, "patch": { "taskName": "New name" } } } ] }
```

Ops run in order, as the integration user, with change source `integration` (so webhooks fire and your own
`/events` echo is flagged). Response `{ "results": [ <public-API object per op> ] }`. A failing op aborts the
rest (earlier ops stay applied) and returns the error envelope. 401 on a wrong secret, 400 on an unknown op.
Optional header `X-Actor-Email` selects which Rocketlane user the change is attributed to (default: first user).

| op | args |
|---|---|
| `createTask` | public-API create-task body, e.g. `{ taskName, project: { projectId }, phase?: { phaseId }, dueDate?, status?: { value }, assignees?: { members: [{ emailId }] } }` |
| `updateTask` | `{ taskId, patch }` where `patch` is the public-API update-task body (`taskName`, `dueDate`, `status: { value }`, ...) |
| `deleteTask` | `{ taskId }` |
| `moveTaskToPhase` | `{ taskId, phaseId }` |
| `addTaskAssignees` / `removeTaskAssignees` | `{ taskId, assignees: { members: [{ emailId }] } }` |
| `addTaskFollowers` / `removeTaskFollowers` | `{ taskId, followers: { members: [{ emailId }] } }` |
| `createPhase` | public-API create-phase body |
| `updatePhase` | `{ phaseId, patch }` |

## Idempotency and ordering

- Read calls and `validateMapping` are safe to repeat.
- `linkProject`, `createWorkItem`, `linkWorkItem`, `unlinkProject`, `unlinkObject`, `retryLog`, `saveWorkspaceMapping`
  and `saveProjectMapping` are user-triggered and not deduplicated by Rocketlane; the UI disables buttons while a call is
  in flight, but a timeout (502) can leave the effect applied. Make `linkProject` on an already linked project return
  the existing link or a 400, and `linkWorkItem` on an already linked object a 400.
- Callback ops are not deduplicated. Check current values before writing to stay idempotent.
- Events for one object arrive in order per emitter but no cross-object ordering is guaranteed.
- Rocketlane does not poll; if Jira-side changes should reach Rocketlane, the provider must push them through the callback.

## Configuration

| Env var | Meaning |
|---|---|
| `INTEGRATION_PROVIDER=external` | Selects this provider (the fake Jira admin routes and background runner are not started) |
| `EXTERNAL_PROVIDER_URL` | Base URL of the provider, without trailing slash |
| `EXTERNAL_PROVIDER_SECRET` | Shared bearer secret, both directions |
| `EXTERNAL_PROVIDER_TIMEOUT_MS` | Per-call timeout, default 15000 |
