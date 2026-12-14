# Hosting on Vercel later

Nothing here has been deployed. These are the notes for when it is.

## Shape

| Piece | Where | Notes |
|---|---|---|
| Web (`apps/web`) | Vercel static project | Build `npm run build -w apps/web`, output `apps/web/dist`. Add a rewrite of `/(.*)` to `/index.html` for the SPA, and rewrites for `/api/*`, `/app/*`, `/__admin/*`, `/integrations/*` to the API host (or serve both from one origin to keep cookies simple; the UI session cookie is same-origin). |
| API (`apps/server`) | A separate Node host (recommended), or a Vercel Node function | See below. |
| Database | libSQL / Turso | `DATABASE_URL=libsql://<db>.turso.io`, `DATABASE_AUTH_TOKEN=<token>`. Migrations run at boot (`drizzle/`); seeding runs when the DB is empty (`SEED_ON_EMPTY=false` disables it). |

The simplest option that works today is the Docker image (`Dockerfile`) on any container host (Fly, Railway, Render, Cloud Run) with the SPA served by the same process, and Vercel is not needed at all.

## API as a Vercel function

`buildApp()` returns a Fastify instance. To run it as a function, add `api/index.ts`:

```ts
import { buildApp } from '../apps/server/src/app.js';
const app = buildApp();   // cache the promise across invocations
export default async (req, res) => { const a = await app; await a.ready(); a.server.emit('request', req, res); };
```

and route every API path to it with `vercel.json` rewrites. Set `includeFiles` so `apps/server/drizzle/**` and the OpenAPI spec are bundled.

## The OpenAPI spec

`reference/rocketlane-openapi.json` is gitignored (not in the public repo) but the server needs it at boot (route validation, response shapes). Options:

1. Keep it out of git and inject at build time: store it as a private blob / secret, download it in the Vercel build command into `reference/`, and point `OPENAPI_PATH` at it.
2. Commit it to a private fork of the repo and deploy from that.
3. Docker: copy it into the build context before `docker build`; the image expects it at `/app/reference/rocketlane-openapi.json` (override with `OPENAPI_PATH`).

## Background work on serverless

The Fake Jira sync engine runs a timer loop (`startRunner`, every 2 s) for queued jobs and inbound Jira changes. Serverless functions freeze between requests, so timers do not run reliably. Choices:

- Prefer a long-running host for the API (the loop just works).
- On serverless, set `INTEGRATION_PROVIDER=external` and let the external provider do the syncing (the mock then only forwards events and exposes `/integrations/external/callback`), or
- keep the fake provider but trigger `POST /__admin/jira/sync-now` from a Vercel Cron every minute (coarser latency), and set `JIRA_SYNC_AUTORUN=false`.

Also note the in-process event bus delivers webhooks and provider events after the response is sent; on serverless, an invocation may be frozen before delivery finishes. A long-running host avoids this too.

## Environment variables

`DATABASE_URL`, `DATABASE_AUTH_TOKEN`, `OPENAPI_PATH`, `PUBLIC_BASE_URL` (the public `/api` URL, used for `pagination.nextPage`), `ADMIN_TOKEN` (change it), `INTEGRATION_PROVIDER`, `EXTERNAL_PROVIDER_URL`, `EXTERNAL_PROVIDER_SECRET`, `EXTERNAL_PROVIDER_TIMEOUT_MS`, `WEB_DIST_PATH`, `SEED_ON_EMPTY`, `LOG_LEVEL`.
