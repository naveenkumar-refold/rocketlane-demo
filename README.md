# Rocketlane mock platform

A working mock of Rocketlane: a web app that looks and behaves like Rocketlane, a backend serving
Rocketlane's public REST API (`/api/1.0`, all 79 operations), webhooks, and the Advanced Jira
integration screens on a swappable `IntegrationProvider` (fake Jira by default). It's a test bed
for integrations. See `PLAN.md` for the architecture and delivery plan.

## Prerequisites

- Node 22+ (developed on 26)
- The reference inputs in `reference/` (gitignored; not in this public repo). The server needs
  `reference/rocketlane-openapi.json` at boot, or set `OPENAPI_PATH`.

## Run

```bash
npm install
npm run dev          # API + UI: server on :4000, UI on http://localhost:5173
npm test             # server tests (Vitest)
npm run db:reset     # wipe and reseed the local SQLite DB (apps/server/data/rocketlane.db)
```

Call the API with the seeded key:

```bash
curl -H 'api-key: rl-mock-dev-key' http://localhost:4000/api/1.0/projects
```

Admin endpoints (`/__admin/*`) need the header `x-admin-token: dev-admin-token`.

## Configuration

| Env var | Default | |
|---|---|---|
| `PORT` | `4000` | |
| `DATABASE_URL` | `file:apps/server/data/rocketlane.db` | Any libSQL URL; `:memory:` for tests; a hosted libSQL (Turso) URL for Vercel later |
| `OPENAPI_PATH` | `reference/rocketlane-openapi.json` | |
| `PUBLIC_BASE_URL` | `http://localhost:4000/api` | Used to build `pagination.nextPage` |
| `ADMIN_TOKEN` | `dev-admin-token` | |
| `INTEGRATION_PROVIDER` | `fake` | `fake` or `external` |
| `EXTERNAL_PROVIDER_URL` | — | Base URL for `ExternalProvider` |

## Layout

```
apps/server     Fastify + libSQL/Drizzle: public API, /app (UI API), /__admin, webhooks, integrations
apps/web        React + Vite SPA
packages/shared Types shared by server and web: domain events, condition trees, IntegrationProvider
```
