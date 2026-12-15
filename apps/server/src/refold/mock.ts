import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { schema } from '../db/client.js';
import { RefoldError } from './errors.js';
import type { ApplicationItem, ConnectedAccount, DeleteOptions, LinkedAccount, RefoldBackend } from './types.js';

const MOCK_KEY = 'refold-mock';
const CODE_TTL_MS = 5 * 60_000;
const TOKEN_TTL_S = 7 * 24 * 3600;

interface CatalogApp { slug: string; name: string; auth_type: string; multi?: boolean; color: string; initial?: boolean }
/** Deterministic catalog. `initial` apps start out connected. */
export const MOCK_CATALOG: CatalogApp[] = [
  { slug: 'jira', name: 'Jira', auth_type: 'oauth2', color: '#2684ff' },
  { slug: 'salesforce', name: 'Salesforce', auth_type: 'oauth2', color: '#00a1e0' },
  { slug: 'hubspot', name: 'HubSpot', auth_type: 'oauth2', multi: true, color: '#ff7a59', initial: true },
  { slug: 'slack', name: 'Slack', auth_type: 'oauth2', color: '#611f69', initial: true },
  { slug: 'netsuite', name: 'NetSuite', auth_type: 'token_based', color: '#1a4a8a' },
  { slug: 'zendesk', name: 'Zendesk', auth_type: 'api_key', color: '#03363d' },
  { slug: 'google-drive', name: 'Google Drive', auth_type: 'oauth2', color: '#188038' },
  { slug: 'microsoft-teams', name: 'Microsoft Teams', auth_type: 'oauth2', color: '#5059c9' },
];
const bySlug = (slug: string) => MOCK_CATALOG.find((a) => a.slug === slug);

interface PageSession { slug: string; returnPath: string; accountId: string; expiresAt: number }
interface MockState {
  accounts: Record<string, { name: string; createdAt: string; updatedAt: string; connections: Record<string, ConnectedAccount[]> }>;
  tokens: Record<string, { accountId: string; expiresAt: number }>;
  /** Single-use codes (spent when the hosted page is opened). */
  codes: Record<string, { accountId: string; slug: string; returnPath: string; expiresAt: number; used: boolean }>;
  /** Hosted page sessions created by opening a code; Authorize consumes one. */
  sessions: Record<string, PageSession>;
  seq: number;
}
const emptyState = (): MockState => ({ accounts: {}, tokens: {}, codes: {}, sessions: {}, seq: 0 });
const rand = (n = 24) => randomBytes(n).toString('base64url');
const iso = (ms = Date.now()) => new Date(ms).toISOString();

/** Return URLs are reduced to a local path so the mock page can never redirect off-site. */
export function localReturnPath(raw: unknown): string {
  try {
    const u = new URL(String(raw ?? ''), 'http://local.invalid');
    u.searchParams.delete('connected');
    return u.pathname + u.search;
  } catch { return '/settings/integrations'; }
}

export class MockStore {
  constructor(private app: FastifyInstance) {}
  async load(): Promise<MockState> {
    const row = await this.app.db.query.settings.findFirst({ where: eq(schema.settings.key, MOCK_KEY) });
    return { ...emptyState(), ...((row?.value as Partial<MockState> | undefined) ?? {}) };
  }
  async save(s: MockState) {
    await this.app.db.insert(schema.settings).values({ key: MOCK_KEY, value: s }).onConflictDoUpdate({ target: schema.settings.key, set: { value: s } });
  }
}

function account(state: MockState, id: string, name?: string) {
  let a = state.accounts[id];
  if (!a) {
    const connections: Record<string, ConnectedAccount[]> = {};
    for (const app of MOCK_CATALOG.filter((c) => c.initial)) connections[app.slug] = [connected(app, 1, '2026-11-02T10:00:00.000Z', state)];
    a = state.accounts[id] = { name: name ?? id, createdAt: '2026-11-02T10:00:00.000Z', updatedAt: '2026-11-02T10:00:00.000Z', connections };
  }
  return a;
}
function connected(app: CatalogApp, n: number, at: string, state: MockState): ConnectedAccount {
  state.seq += 1;
  return {
    ...(app.multi ? { connection_id: `conn_${app.slug}_${state.seq}` } : {}),
    identifier: `${app.slug}-account-${n}@rocketlane.example`,
    auth_type: app.auth_type, connectedAt: at, status: 'active',
  };
}
const view = (id: string, a: MockState['accounts'][string]): LinkedAccount => ({
  _id: `mock_${id}`, account_id: id, name: a.name, environment: 'test', createdAt: a.createdAt, updatedAt: a.updatedAt,
  integrations: Object.entries(a.connections).flatMap(([slug, l]) => l.map((c) => ({ slug, ...c }))),
});

/** In-process Refold: same interface as the live client, no network. State lives in the settings table. */
export class MockRefold implements RefoldBackend {
  private store: MockStore;
  constructor(private app: FastifyInstance, private origin: string) { this.store = new MockStore(app); }

  async upsertLinkedAccount(id: string, name: string) {
    const s = await this.store.load();
    const isNew = !s.accounts[id];
    const a = account(s, id, name);
    a.name = name; if (!isNew) a.updatedAt = iso();
    await this.store.save(s);
    return { ...view(id, a), new_account: isNew };
  }

  async getLinkedAccount(id: string) {
    const s = await this.store.load();
    const a = account(s, id);
    await this.store.save(s);
    return view(id, a);
  }

  async listApplications(id: string): Promise<ApplicationItem[]> {
    const s = await this.store.load();
    const a = account(s, id);
    await this.store.save(s);
    return MOCK_CATALOG.map((c) => ({
      slug: c.slug, name: c.name, auth_type: c.auth_type,
      connected: (a.connections[c.slug]?.length ?? 0) > 0,
      ...(c.multi ? { has_multi_auth_enabled: true } : {}),
      connected_accounts: a.connections[c.slug] ?? [],
    }));
  }

  async createConnectUrl(id: string, props: Record<string, unknown>) {
    const slug = String(props.slug ?? '');
    if (!bySlug(slug)) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the application "${slug}"`);
    const s = await this.store.load();
    account(s, id);
    // Session token as the real flow would use it (cached for 7 days).
    const now = Date.now();
    let tok = Object.entries(s.tokens).find(([, t]) => t.accountId === id && t.expiresAt - 60_000 > now)?.[0];
    if (!tok) { tok = `mock-session-${rand()}`; s.tokens[tok] = { accountId: id, expiresAt: now + TOKEN_TTL_S * 1000 }; }
    for (const [k, c] of Object.entries(s.codes)) if (c.expiresAt < now - CODE_TTL_MS) delete s.codes[k];
    const code = rand(32);
    s.codes[code] = { accountId: id, slug, returnPath: localReturnPath(props.return_url), expiresAt: now + CODE_TTL_MS, used: false };
    await this.store.save(s);
    return { hosted_url: `${this.origin}/__refold/connect/${code}` };
  }

  async deleteIntegration(id: string, slug: string, opts: DeleteOptions = {}) {
    if (!bySlug(slug)) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the application "${slug}"`);
    const s = await this.store.load();
    const a = account(s, id);
    const list = a.connections[slug] ?? [];
    if (list.length > 1 && !opts.connectionId) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', 'Refold rejected the request: connection_id is required when several connections exist');
    if (opts.connectionId) {
      const next = list.filter((c) => c.connection_id !== opts.connectionId);
      if (next.length === list.length) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find connection "${opts.connectionId}"`);
      if (next.length) a.connections[slug] = next; else delete a.connections[slug];
    } else delete a.connections[slug];
    a.updatedAt = iso();
    await this.store.save(s);
    return view(id, a);
  }
}

// ---------------------------------------------------------------- hosted page (what rocketlane.refold.ai/connect/:code would serve)

export type OpenResult =
  | { ok: true; sessionId: string; slug: string; accountId: string; returnPath: string; apps: Array<{ slug: string; name: string; color: string; connected: boolean }> }
  | { ok: false };

export async function openHostedCode(app: FastifyInstance, code: string): Promise<OpenResult> {
  const store = new MockStore(app);
  const s = await store.load();
  const c = s.codes[code];
  if (!c || c.used || c.expiresAt < Date.now()) return { ok: false };
  c.used = true;
  const sessionId = rand(24);
  s.sessions[sessionId] = { slug: c.slug, returnPath: c.returnPath, accountId: c.accountId, expiresAt: Date.now() + CODE_TTL_MS };
  const a = account(s, c.accountId);
  await store.save(s);
  return { ok: true, sessionId, slug: c.slug, accountId: c.accountId, returnPath: c.returnPath,
    apps: MOCK_CATALOG.map((x) => ({ slug: x.slug, name: x.name, color: x.color, connected: (a.connections[x.slug]?.length ?? 0) > 0 })) };
}

/** Marks the chosen app connected (adds a connection for multi-auth apps) and returns the return path. */
export async function authorizeHostedSession(app: FastifyInstance, sessionId: string): Promise<{ slug: string; returnPath: string } | null> {
  const store = new MockStore(app);
  const s = await store.load();
  const sess = s.sessions[sessionId];
  if (!sess || sess.expiresAt < Date.now()) return null;
  delete s.sessions[sessionId];
  const cat = bySlug(sess.slug)!;
  const a = account(s, sess.accountId);
  const list = a.connections[sess.slug] ?? [];
  a.connections[sess.slug] = cat.multi ? [...list, connected(cat, list.length + 1, iso(), s)] : [connected(cat, 1, iso(), s)];
  a.updatedAt = iso();
  await store.save(s);
  return { slug: sess.slug, returnPath: sess.returnPath };
}

export async function sessionReturnPath(app: FastifyInstance, sessionId: string): Promise<string | null> {
  const s = await new MockStore(app).load();
  return s.sessions[sessionId]?.returnPath ?? null;
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const PAGE_CSS = `*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f7f9;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f2430}
.card{width:480px;max-width:92vw;background:#fff;border:1px solid #eceef2;border-radius:12px;box-shadow:0 2px 12px rgba(20,24,40,.06);padding:28px}
.brand{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#6b7280;font-weight:600}.tile{width:56px;height:56px;border-radius:14px;color:#fff;font-weight:700;font-size:20px;display:flex;align-items:center;justify-content:center}
h1{font-size:20px;margin:16px 0 4px}p{margin:0 0 16px;color:#6b7280}.row{display:flex;gap:10px;margin-top:20px}
button,.btn{font:inherit;font-weight:600;border-radius:8px;padding:9px 16px;cursor:pointer;text-decoration:none;border:1px solid #d9dce3;background:#fff;color:#1f2430}
button.primary{background:#5b5bd6;border-color:#5b5bd6;color:#fff}.apps{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.chip{font-size:12px;padding:3px 9px;border-radius:999px;background:#f3f4f6;color:#4b5563}.chip.on{background:#e6f6ec;color:#15803d}.note{font-size:12px;color:#9ca3af;margin-top:20px}`;

export function hostedPage(o: Extract<OpenResult, { ok: true }>): string {
  const cur = o.apps.find((a) => a.slug === o.slug);
  const name = cur?.name ?? o.slug;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Connect ${esc(name)}</title><style>${PAGE_CSS}</style></head><body><main class="card" data-testid="mock-hosted-page">
<div class="brand">Mock Refold Connect</div>
<div class="tile" style="background:${esc(cur?.color ?? '#5b5bd6')};margin-top:16px">${esc(name.slice(0, 2).toUpperCase())}</div>
<h1>Connect ${esc(name)}</h1><p>Rocketlane (<code>${esc(o.accountId)}</code>) is asking to connect to ${esc(name)}.</p>
<div class="apps">${o.apps.map((a) => `<span class="chip${a.connected ? ' on' : ''}">${esc(a.name)}${a.connected ? ' (connected)' : ''}</span>`).join('')}</div>
<form method="post" action="/__refold/authorize/${esc(o.sessionId)}" class="row"><button class="primary" type="submit">Authorize</button><a class="btn" href="/__refold/cancel/${esc(o.sessionId)}">Cancel</a></form>
<div class="note">This is a local mock of the Refold hosted Connect page. No real service is contacted.</div></main></body></html>`;
}

export const expiredPage = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Link expired</title><style>${PAGE_CSS}</style></head><body><main class="card" data-testid="mock-hosted-expired"><div class="brand">Mock Refold Connect</div><h1>This link is no longer valid</h1><p>Connect links are single-use and expire after 5 minutes. Go back to Rocketlane and start the connection again.</p><a class="btn" href="/settings/integrations">Back to Integrations</a></main></body></html>`;
