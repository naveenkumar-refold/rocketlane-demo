import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../db/client.js';
import type { HasDb } from './settings.js';
import { RefoldError } from './errors.js';
import type { ActionDef, ActionParamDef, ActionResult, ConfigOpts, ExecutionItem, PutConfigRequest, RefoldConfig, ApplicationItem, ConnectField, ConnectForm, ConnectInput, ConnectProfile, ConnectResult, ConnectedAccount, DeleteOptions, LinkedAccount, RefoldBackend } from './types.js';

const MOCK_KEY = 'refold-mock';
const CODE_TTL_MS = 5 * 60_000;

interface CatalogApp {
  slug: string; name: string; auth_type: string; multi?: boolean; color: string; initial?: boolean;
  fields?: ConnectField[]; profiles?: ConnectProfile[];
}
const SITE: ConnectField = { name: 'site_name', label: 'Site Name', type: 'text', required: true, placeholder: 'Please enter the site name' };
/** Deterministic catalog. `initial` apps start out connected (HubSpot's second connection starts out expired). */
export const MOCK_CATALOG: CatalogApp[] = [
  { slug: 'jira', name: 'Jira', auth_type: 'oauth2', multi: true, color: '#2684ff', fields: [SITE], profiles: [{ id: 'prof_jira_shared', name: 'Jira shared profile', isDefault: true }] },
  { slug: 'salesforce', name: 'Salesforce', auth_type: 'oauth2', color: '#00a1e0',
    profiles: [{ id: 'prof_sf_prod', name: 'Salesforce production', isDefault: true }, { id: 'prof_sf_sandbox', name: 'Salesforce sandbox', isDefault: false }] },
  { slug: 'hubspot', name: 'HubSpot', auth_type: 'oauth2', multi: true, color: '#ff7a59', initial: true },
  { slug: 'slack', name: 'Slack', auth_type: 'oauth2', color: '#611f69', initial: true },
  { slug: 'netsuite', name: 'NetSuite', auth_type: 'oauth2', color: '#1a4a8a' },
  { slug: 'hibob', name: 'HiBob', auth_type: 'keybased', color: '#e8344e',
    fields: [{ name: 'service_user_id', label: 'Service User ID', type: 'text', required: true }, { name: 'token', label: 'Token', type: 'password', required: true }] },
  { slug: 'google-drive', name: 'Google Drive', auth_type: 'oauth2', color: '#188038' },
  { slug: 'microsoft-teams', name: 'Microsoft Teams', auth_type: 'oauth2', color: '#5059c9' },
];
const bySlug = (slug: string) => MOCK_CATALOG.find((a) => a.slug === slug);
const notFoundApp = (slug: string) => new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the application "${slug}"`);

/** Config documents of the mock: keyed `account|slug|configId`. */
interface MockConfigDoc { slug: string; config_id: string; connection_id?: string; fields: Record<string, unknown>; workflows: Record<string, { enabled: boolean; fields: Record<string, unknown> }> }
/**
 * What the mock Jira config template declares (what the real Jira template must declare for pushes to show "synced";
 * see docs/refold-jira-mapping.md). Field ids and workflow ids are the contract of refold/jira-config.ts.
 */
export const MOCK_JIRA_TEMPLATE = {
  fields: ['setup_mode', 'jira_space', 'structure_mapping', 'field_mappings', 'value_mappings', 'rocketlane_project_id'],
  workflows: [{ id: 'rocketlane_to_jira', fields: ['rules'] }, { id: 'jira_to_rocketlane', fields: ['rules'] }],
};
export const MOCK_JIRA_ACTIONS: ActionDef[] = ['httprequest', 'list_projects', 'get_project', 'get_project_issue_type_hierarchy', 'list_all_issue_types', 'search_fields', 'get_create_field_metadata',
  'list_statuses', 'get_project_statuses', 'get_issue', 'search_issues_jql', 'bulk_fetch_issues', 'create_issue', 'update_issue', 'delete_issue', 'get_available_transitions',
  'transition_issue', 'assign_issue', 'find_users', 'get_user', 'get_current_user', 'get_instance_info', 'get_all_resolutions'].map((id) => ({ name: id.replace(/_/g, ' '), action_id: id, operationId: id }));

interface OAuthCode { accountId: string; slug: string; site?: string; authProfileId?: string; connectionId?: string; expiresAt: number; used: boolean }
interface MockState {
  accounts: Record<string, { name: string; createdAt: string; updatedAt: string; connections: Record<string, ConnectedAccount[]> }>;
  /** Single-use codes behind `/__refold/oauth/:code`; opening one turns it into a consent session. */
  oauthCodes: Record<string, OAuthCode>;
  oauthSessions: Record<string, OAuthCode>;
  configs: Record<string, MockConfigDoc>;
  seq: number;
}
const emptyState = (): MockState => ({ accounts: {}, oauthCodes: {}, oauthSessions: {}, configs: {}, seq: 0 });
const rand = (n = 24) => randomBytes(n).toString('base64url');
const iso = (ms = Date.now()) => new Date(ms).toISOString();

export class MockStore {
  constructor(private app: HasDb) {}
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
    for (const app of MOCK_CATALOG.filter((c) => c.initial)) {
      connections[app.slug] = [connected(app, 1, '2026-11-02T10:00:00.000Z', state)];
      if (app.slug === 'hubspot') connections[app.slug]!.push({ ...connected(app, 2, '2026-11-03T10:00:00.000Z', state), status: 'expired' });
    }
    a = state.accounts[id] = { name: name ?? id, createdAt: '2026-11-02T10:00:00.000Z', updatedAt: '2026-11-02T10:00:00.000Z', connections };
  }
  return a;
}
function connected(app: CatalogApp, n: number, at: string, state: MockState, identifier?: string, profile?: ConnectProfile): ConnectedAccount {
  state.seq += 1;
  return {
    connection_id: `conn_${app.slug}_${state.seq}`,
    ...(profile ? { auth_profile_id: profile.id, auth_profile_name: profile.name } : {}),
    identifier: identifier ?? `${app.slug}-account-${n}@rocketlane.example`,
    auth_type: app.auth_type, connectedAt: at, status: 'active',
  };
}
const view = (id: string, a: MockState['accounts'][string]): LinkedAccount => ({
  _id: `mock_${id}`, account_id: id, name: a.name, environment: 'test', createdAt: a.createdAt, updatedAt: a.updatedAt,
  integrations: Object.entries(a.connections).flatMap(([slug, l]) => l.map((c) => ({ slug, ...c }))),
});
const item = (c: CatalogApp, a: MockState['accounts'][string]): ApplicationItem => ({
  slug: c.slug, name: c.name, auth_type: c.auth_type,
  connected: (a.connections[c.slug]?.length ?? 0) > 0,
  ...(c.multi ? { has_multi_auth_enabled: true } : {}),
  connected_accounts: a.connections[c.slug] ?? [],
});

/** Adds a connection, or refreshes the one named by `connectionId` (Reconnect). */
function upsertConnection(state: MockState, accountId: string, cat: CatalogApp, o: { connectionId?: string; authProfileId?: string; identifier?: string; site?: string }) {
  const a = account(state, accountId);
  const list = a.connections[cat.slug] ?? [];
  const profile = cat.profiles?.find((p) => p.id === o.authProfileId);
  if (o.connectionId) {
    const cur = list.find((c) => c.connection_id === o.connectionId);
    if (!cur) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find connection "${o.connectionId}"`);
    cur.connectedAt = iso(); cur.status = 'active';
    if (o.identifier) cur.identifier = o.identifier;
    if (o.site) cur.site_name = o.site;
  } else {
    const fresh = { ...connected(cat, list.length + 1, iso(), state, o.identifier, profile), ...(o.site ? { site_name: o.site } : {}) };
    a.connections[cat.slug] = cat.multi ? [...list, fresh] : [fresh];
  }
  a.updatedAt = iso();
}

/** In-process Refold: same interface as the live client, no network. State lives in the settings table. */
export class MockRefold implements RefoldBackend {
  private store: MockStore;
  constructor(private app: HasDb) { this.store = new MockStore(app); }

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
    return MOCK_CATALOG.map((c) => item(c, a));
  }

  async getApplication(id: string, slug: string): Promise<ApplicationItem> {
    const cat = bySlug(slug);
    if (!cat) throw notFoundApp(slug);
    const s = await this.store.load();
    const a = account(s, id);
    await this.store.save(s);
    return item(cat, a);
  }

  async getConnectForm(_id: string, slug: string, authType?: string): Promise<ConnectForm> {
    const cat = bySlug(slug);
    if (!cat) throw notFoundApp(slug);
    if (authType && authType !== cat.auth_type) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `${cat.name} does not support the auth type "${authType}"`);
    return {
      slug, name: cat.name, authType: cat.auth_type, ...(cat.auth_type === 'oauth2' ? { grantType: 'authorization_code' } : {}),
      flow: cat.auth_type === 'oauth2' ? 'oauth' : 'credentials', fields: cat.fields ?? [], profiles: cat.profiles ?? [],
    };
  }

  async connect(id: string, form: ConnectForm, input: ConnectInput): Promise<ConnectResult> {
    const cat = bySlug(form.slug);
    if (!cat) throw notFoundApp(form.slug);
    const s = await this.store.load();
    const a = account(s, id);
    if (input.connectionId && !a.connections[cat.slug]?.some((c) => c.connection_id === input.connectionId)) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find connection "${input.connectionId}"`);
    if (form.flow === 'credentials') {
      upsertConnection(s, id, cat, { connectionId: input.connectionId, authProfileId: input.authProfileId });
      await this.store.save(s);
      return { connected: true };
    }
    const now = Date.now();
    for (const [k, c] of Object.entries(s.oauthCodes)) if (c.expiresAt < now - CODE_TTL_MS) delete s.oauthCodes[k];
    for (const [k, c] of Object.entries(s.oauthSessions)) if (c.expiresAt < now - CODE_TTL_MS) delete s.oauthSessions[k];
    const code = rand(32);
    s.oauthCodes[code] = { accountId: id, slug: cat.slug, site: input.fields.site_name, authProfileId: input.authProfileId, connectionId: input.connectionId, expiresAt: now + CODE_TTL_MS, used: false };
    await this.store.save(s);
    return { authUrl: `/__refold/oauth/${code}` };
  }

  async deleteIntegration(id: string, slug: string, opts: DeleteOptions = {}) {
    if (!bySlug(slug)) throw notFoundApp(slug);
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

  // ---------------------------------------------------------------- actions (mock mode uses the fake Jira, so nothing is executed)
  async listActions(_id: string, slug: string): Promise<ActionDef[]> {
    if (!bySlug(slug)) throw notFoundApp(slug);
    return slug === 'jira' ? MOCK_JIRA_ACTIONS : [];
  }
  async getActionSchema(_id: string, slug: string, actionId: string): Promise<ActionParamDef[]> {
    if (slug !== 'jira' || !MOCK_JIRA_ACTIONS.some((a) => a.action_id === actionId)) throw notFoundApp(slug);
    return [];
  }
  async executeAction(): Promise<ActionResult> {
    throw new RefoldError(400, 'REFOLD_BAD_REQUEST', 'Actions are not executed in mock mode: Jira is served by the fake Jira');
  }

  // ---------------------------------------------------------------- user-config
  private cfgKey = (id: string, slug: string, configId: string) => `${id}|${slug}|${configId}`;
  private view(d: MockConfigDoc): RefoldConfig {
    return {
      slug: d.slug, config_id: d.config_id, ...(d.connection_id ? { connection_id: d.connection_id } : {}),
      fields: MOCK_JIRA_TEMPLATE.fields.map((f) => ({ id: f, name: f, value: d.fields[f] ?? null })),
      workflows: MOCK_JIRA_TEMPLATE.workflows.map((w) => ({
        id: w.id, name: w.id, enabled: d.workflows[w.id]?.enabled ?? false,
        fields: w.fields.map((f) => ({ id: f, name: f, value: d.workflows[w.id]?.fields[f] ?? null })),
      })),
    };
  }
  private requireJira(slug: string) { if (slug !== 'jira') throw new RefoldError(400, 'REFOLD_BAD_REQUEST', 'Refold rejected the request: only the jira config template exists in the mock'); }

  async getOrCreateConfig(id: string, slug: string, configId: string, opts: ConfigOpts = {}): Promise<RefoldConfig> {
    this.requireJira(slug);
    const s = await this.store.load();
    const k = this.cfgKey(id, slug, configId);
    s.configs[k] ??= { slug, config_id: configId, ...(opts.connectionId ? { connection_id: opts.connectionId } : {}), fields: {}, workflows: {} };
    await this.store.save(s);
    return this.view(s.configs[k]!);
  }
  async putConfig(id: string, req: PutConfigRequest, _opts: ConfigOpts = {}): Promise<RefoldConfig> {
    this.requireJira(req.slug);
    const s = await this.store.load();
    const d = s.configs[this.cfgKey(id, req.slug, req.configId)];
    if (!d) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the config "${req.configId}"`);
    // Like Refold: only fields the template declares are kept.
    d.fields = Object.fromEntries(Object.entries(req.fields).filter(([f]) => MOCK_JIRA_TEMPLATE.fields.includes(f)));
    d.workflows = {};
    for (const w of req.workflows) {
      const t = MOCK_JIRA_TEMPLATE.workflows.find((x) => x.id === w.id);
      if (t) d.workflows[w.id] = { enabled: w.enabled, fields: Object.fromEntries(Object.entries(w.fields ?? {}).filter(([f]) => t.fields.includes(f))) };
    }
    await this.store.save(s);
    return this.view(d);
  }
  async getConfig(id: string, slug: string, configId: string, _opts: ConfigOpts = {}): Promise<RefoldConfig> {
    this.requireJira(slug);
    const s = await this.store.load();
    const d = s.configs[this.cfgKey(id, slug, configId)];
    if (!d) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the config "${configId}"`);
    return this.view(d);
  }
  async listExecutions(): Promise<ExecutionItem[]> { return []; }
}

// ---------------------------------------------------------------- consent page (stands in for the provider's authorization screen)

export type OpenResult = { ok: true; sessionId: string; name: string; site?: string; reconnect: boolean } | { ok: false };

/** Opening the page spends the code (single use) and starts a consent session. */
export async function openOAuthCode(app: HasDb, code: string): Promise<OpenResult> {
  const store = new MockStore(app);
  const s = await store.load();
  const c = s.oauthCodes[code];
  if (!c || c.used || c.expiresAt < Date.now()) return { ok: false };
  c.used = true;
  const sessionId = rand(24);
  s.oauthSessions[sessionId] = { ...c, expiresAt: Date.now() + CODE_TTL_MS };
  await store.save(s);
  return { ok: true, sessionId, name: bySlug(c.slug)?.name ?? c.slug, site: c.site, reconnect: Boolean(c.connectionId) };
}

/** Authorize: the connection becomes active. Deny: nothing changes. Returns false for an unknown or expired session. */
export async function finishOAuthSession(app: HasDb, sessionId: string, approve: boolean): Promise<boolean> {
  const store = new MockStore(app);
  const s = await store.load();
  const sess = s.oauthSessions[sessionId];
  if (!sess || sess.expiresAt < Date.now()) return false;
  delete s.oauthSessions[sessionId];
  if (approve) {
    const cat = bySlug(sess.slug)!;
    upsertConnection(s, sess.accountId, cat, { connectionId: sess.connectionId, authProfileId: sess.authProfileId, identifier: `mock-user@${sess.site || `${sess.slug}.example`}`, site: sess.site });
  }
  await store.save(s);
  if (approve && sess.slug === 'jira') await (await import('./jira-connection.js')).onJiraConnectionChanged(app.db);   // the fake Jira follows the Refold connection
  return true;
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const PAGE_CSS = `*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f7f9;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f2430}
.card{width:420px;max-width:92vw;background:#fff;border:1px solid #eceef2;border-radius:12px;box-shadow:0 2px 12px rgba(20,24,40,.06);padding:28px}
.brand{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#6b7280;font-weight:600}
h1{font-size:20px;margin:16px 0 4px}p{margin:0 0 8px;color:#6b7280}.row{display:flex;gap:10px;margin-top:20px}
button{font:inherit;font-weight:600;border-radius:8px;padding:9px 16px;cursor:pointer;border:1px solid #d9dce3;background:#fff;color:#1f2430}
button.primary{background:#5b5bd6;border-color:#5b5bd6;color:#fff}.note{font-size:12px;color:#9ca3af;margin-top:20px}`;
const shell = (title: string, inner: string, testid: string, script = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body><main class="card" data-testid="${testid}"><div class="brand">Mock OAuth consent</div>${inner}<div class="note">A local stand-in for a provider's authorization screen. No real service is contacted.</div></main>${script}</body></html>`;

export function consentPage(o: Extract<OpenResult, { ok: true }>): string {
  return shell(`Authorize ${o.name}`, `<h1>Authorize ${esc(o.name)}</h1><p>Rocketlane is asking for access to ${esc(o.name)}${o.site ? ` on <b>${esc(o.site)}</b>` : ''}.</p>${o.reconnect ? '<p>This renews an existing connection.</p>' : ''}
<form method="post" class="row"><button class="primary" type="submit" formaction="/__refold/oauth/${esc(o.sessionId)}/authorize">Authorize</button><button type="submit" formaction="/__refold/oauth/${esc(o.sessionId)}/deny">Deny</button></form>`, 'mock-oauth-consent');
}
export const connectedPage = () => shell('Connected', '<h1>Connected</h1><p>Connected — you can close this window.</p>', 'mock-oauth-done', '<script>window.close()</script>');
export const deniedPage = () => shell('Denied', '<h1>Authorization denied</h1><p>Nothing was connected. You can close this window.</p>', 'mock-oauth-denied');
export const expiredPage = () => shell('Link expired', '<h1>This link is no longer valid</h1><p>Authorization links are single-use and expire after 5 minutes. Go back to Rocketlane and start again.</p>', 'mock-oauth-expired');
