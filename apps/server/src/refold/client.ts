import { createHash } from 'node:crypto';
import { RefoldError, mapRefoldStatus } from './errors.js';
import { normaliseProjectConfig, normaliseWorkflowDef } from './project-model.js';
import type { ActionDef, ActionParamDef, ActionResult, ConfigOpts, ExecuteOptions, ExecutionDoc, ExecutionItem, ProjectConfig, ProjectWorkflowDef, PutProjectConfigRequest, RefoldProject, ApplicationItem, ConnectField, ConnectForm, ConnectInput, ConnectProfile, ConnectResult, DeleteOptions, LinkedAccount, RefoldBackend, WorkflowRun } from './types.js';

const DEFAULT_TIMEOUT_MS = 10_000;
const TOKEN_SAFETY_MS = 60_000;

interface CachedToken { token: string; expiresAt: number }
/** Session tokens by (base URL, linked account, key hash), in memory. Refold caches them for 7 days. */
const tokenCache = new Map<string, CachedToken>();
export const clearSessionTokenCache = () => tokenCache.clear();

interface AuthSchemaEntry { grant_type?: string; connection_fields?: Array<{ name: string; label?: string; type?: string; required?: boolean; disabled?: boolean; options?: Array<{ name?: string; value?: string }> }> }
interface AuthSchema { name?: string; icon?: string; supported_auth_types?: string[]; auth_types?: Record<string, AuthSchemaEntry | AuthSchemaEntry[]> }
type RawField = { name: string; label?: string; type?: string; required?: boolean; disabled?: boolean; placeholder?: string; options?: Array<{ name?: string; value?: string }> };
interface SdkApplication { name?: string; icon?: string; auth_type?: string; auth_type_options?: Record<string, RawField[]> }

/** Refold types some secrets as plain text (e.g. HiBob's service_token); mask them anyway. */
const SECRET_NAME = /token|secret|password|api_?key/i;

function toField(f: RawField, placeholder?: string): ConnectField {
  return {
    name: f.name, label: f.label || f.name, type: f.type === 'password' || SECRET_NAME.test(f.name) ? 'password' : f.type === 'select' ? 'select' : 'text', required: Boolean(f.required),
    ...(placeholder ? { placeholder } : {}),
    ...(f.type === 'select' ? { options: (f.options ?? []).map((o) => ({ value: String(o.value ?? o.name), label: String(o.name ?? o.value) })) } : {}),
  };
}

interface AuthProfileDoc { _id: string; name?: string; linked_account_id?: string | null; is_default?: boolean; auth_type?: string }

export interface LiveOptions { baseUrl: string; apiKey: string; timeoutMs?: number; now?: () => number }

/**
 * Live Refold client (reference/refold-public-api.yaml). Org API key goes in `x-api-key`;
 * the connect calls use a linked-account session token as Bearer. The key is never logged.
 */
export class LiveRefoldClient implements RefoldBackend {
  private base: string;
  private timeoutMs: number;
  private now: () => number;
  constructor(private o: LiveOptions) {
    this.base = o.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = o.timeoutMs ?? (Number(process.env.REFOLD_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);
    this.now = o.now ?? Date.now;
  }

  private async request<T>(method: string, path: string, opts: { headers?: Record<string, string>; query?: Record<string, string | undefined>; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v != null) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: { accept: 'application/json', ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), ...opts.headers },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const name = (e as Error).name;
      if (name === 'TimeoutError' || name === 'AbortError') throw new RefoldError(504, 'REFOLD_UNAVAILABLE', `Refold did not answer within ${Math.round(timeoutMs / 1000)} s`);
      throw new RefoldError(503, 'REFOLD_UNAVAILABLE', `Could not reach Refold at ${this.base}`);
    }
    const text = await res.text().catch(() => '');
    let parsed: unknown = text;
    try { parsed = text ? JSON.parse(text) : {}; } catch { /* keep text */ }
    if (!res.ok) throw mapRefoldStatus(res.status, parsed, res.headers.get('retry-after'));
    return parsed as T;
  }

  private orgKey(): Record<string, string> {
    if (!this.o.apiKey) throw new RefoldError(401, 'REFOLD_UNAUTHORIZED', 'No Refold API key is configured');
    return { 'x-api-key': this.o.apiKey };
  }

  /** PUT /api/v2/public/linked-account (Org API key). */
  upsertLinkedAccount(accountId: string, name: string, opts: { udf?: Record<string, string> } = {}) {
    return this.request<LinkedAccount>('PUT', '/api/v2/public/linked-account', { headers: this.orgKey(), body: { account_id: accountId, name, ...(opts.udf ? { udf: opts.udf } : {}) } });
  }

  /** GET /api/v2/public/linked-account/{linked_account_id} (Org API key). */
  getLinkedAccount(accountId: string) {
    return this.request<LinkedAccount>('GET', `/api/v2/public/linked-account/${encodeURIComponent(accountId)}`, { headers: this.orgKey() });
  }

  private normalise(a: ApplicationItem): ApplicationItem {
    return { ...a, connected: Boolean(a.connected), connected_accounts: a.connected_accounts ?? [] };
  }

  /** GET /api/v2/public/application with the `linked_account_id` header (Org API key). */
  async listApplications(accountId: string) {
    const r = await this.request<ApplicationItem[] | ApplicationItem>('GET', '/api/v2/public/application', { headers: { ...this.orgKey(), linked_account_id: accountId } });
    return (Array.isArray(r) ? r : [r]).map((a) => this.normalise(a));
  }

  /** The same endpoint with `?slug=`, which answers with a single object. */
  async getApplication(accountId: string, slug: string) {
    const r = await this.request<ApplicationItem | ApplicationItem[]>('GET', '/api/v2/public/application', { headers: { ...this.orgKey(), linked_account_id: accountId }, query: { slug } });
    const one = Array.isArray(r) ? r.find((a) => a.slug === slug) : r;
    if (!one) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the application "${slug}"`);
    return this.normalise(one);
  }

  /**
   * Rebuilds Refold's Connect form: GET /api/v2/public/auth-schema/{slug} (fields), GET /api/v2/public/auth-profile (profiles)
   * and GET /api/v2/f-sdk/application/{slug} for placeholders. Some apps (e.g. HiBob) have no auth schema (404): like
   * Refold's portal, the form then comes from that application's `auth_type_options`.
   */
  async getConnectForm(accountId: string, slug: string, authType?: string): Promise<ConnectForm> {
    const [schema, sdkApp] = await Promise.all([
      this.request<AuthSchema>('GET', `/api/v2/public/auth-schema/${encodeURIComponent(slug)}`, { headers: this.orgKey() }).catch((e) => {
        if (e instanceof RefoldError && e.refoldCode === 'REFOLD_NOT_FOUND') return null;
        throw e;
      }),
      this.sdkApplication(accountId, slug),
    ]);
    if (!schema) return this.formFromSdkApp(accountId, slug, sdkApp, authType);
    const supported = schema.supported_auth_types ?? Object.keys(schema.auth_types ?? {});
    const chosen = authType ?? (supported.includes('oauth2') ? 'oauth2' : supported[0]);
    if (!chosen || !supported.includes(chosen)) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `${schema.name ?? slug} does not support the auth type "${authType ?? ''}"`);
    const entry = (() => { const e = schema.auth_types?.[chosen]; return Array.isArray(e) ? e[0] : e; })();
    const grantType = chosen === 'oauth2' ? entry?.grant_type : undefined;
    const placeholders: Record<string, string> = {};
    for (const o of sdkApp?.auth_type_options?.[chosen] ?? []) if (o.placeholder) placeholders[o.name] = o.placeholder;
    const fields = (entry?.connection_fields ?? []).filter((f) => !f.disabled).map((f) => toField(f, placeholders[f.name]));
    return {
      slug, name: schema.name ?? slug, ...(schema.icon ? { icon: schema.icon } : {}), authType: chosen, ...(grantType ? { grantType } : {}),
      flow: chosen === 'oauth2' && grantType !== 'client_credentials' ? 'oauth' : 'credentials',
      fields, profiles: await this.profiles(accountId, slug, chosen),
    };
  }

  private async formFromSdkApp(accountId: string, slug: string, app: SdkApplication | null, authType?: string): Promise<ConnectForm> {
    if (!app) throw new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold has no connect form for ${slug}`);
    const options = app.auth_type_options ?? {};
    const chosen = authType ?? app.auth_type ?? Object.keys(options)[0];
    if (!chosen || (authType && !(authType in options) && authType !== app.auth_type)) {
      throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `${app.name ?? slug} does not support the auth type "${authType ?? ''}"`);
    }
    const fields = (options[chosen] ?? []).filter((f) => !f.disabled).map((f) => toField(f, f.placeholder));
    return {
      slug, name: app.name ?? slug, ...(app.icon ? { icon: app.icon } : {}), authType: chosen,
      flow: chosen === 'oauth2' ? 'oauth' : 'credentials', fields, profiles: await this.profiles(accountId, slug, chosen),
    };
  }

  /** GET /api/v2/f-sdk/application/{slug} (session token), the endpoint Refold's own portal reads. Best effort: null on failure. */
  private async sdkApplication(accountId: string, slug: string): Promise<SdkApplication | null> {
    try {
      return await this.withSession(accountId, (token) => this.request<SdkApplication>(
        'GET', `/api/v2/f-sdk/application/${encodeURIComponent(slug)}`, { headers: { authorization: `Bearer ${token}` } }));
    } catch { return null; }
  }

  /** Auth Profiles this linked account may use: shared ones (no linked account) and its own. Credentials are dropped here. */
  private async profiles(accountId: string, slug: string, authType: string): Promise<ConnectProfile[]> {
    let docs: AuthProfileDoc[] = [];
    try {
      const r = await this.request<{ docs?: AuthProfileDoc[] }>('GET', '/api/v2/public/auth-profile', { headers: this.orgKey(), query: { application_slug: slug, product: 'embedded', limit: '100' } });
      docs = r.docs ?? [];
    } catch (e) {
      if (!(e instanceof RefoldError && e.refoldCode === 'REFOLD_NOT_FOUND')) throw e;
    }
    return docs
      .filter((d) => (d.linked_account_id == null || d.linked_account_id === accountId) && (!d.auth_type || d.auth_type === authType))
      .map((d) => ({ id: d._id, name: d.name ?? d._id, isDefault: Boolean(d.is_default) }));
  }

  /**
   * OAuth: POST /api/v1/{slug}/integrate asks for the authorization URL. Credentials: POST /api/v2/app/{slug}/save stores the values.
   * Both are the endpoints Refold's own SDK uses (the public spec has no equivalent) and take the session token.
   */
  async connect(accountId: string, form: ConnectForm, input: ConnectInput): Promise<ConnectResult> {
    const slug = encodeURIComponent(form.slug);
    if (form.flow === 'oauth') {
      const body: Record<string, unknown> = {
        ...(Object.keys(input.fields).length ? { pre_requisite_fields: input.fields } : {}),
        ...(input.authProfileId ? { auth_profile_id: input.authProfileId } : {}),
        ...(input.connectionId ? { connection_id: input.connectionId } : {}),
      };
      const r = await this.withSession(accountId, (token) => this.request<{ auth_url?: string; connected?: boolean }>('POST', `/api/v1/${slug}/integrate`, { headers: { authorization: `Bearer ${token}` }, body }));
      if (typeof r.auth_url === 'string' && r.auth_url) return { authUrl: r.auth_url };
      if (typeof r.connected === 'boolean') return { connected: r.connected };
      throw new RefoldError(502, 'REFOLD_ERROR', 'Refold did not return an authorization URL');
    }
    const body = {
      ...input.fields,
      ...(form.authType !== 'keybased' ? { auth_type: form.authType } : {}),
      ...(input.authProfileId ? { auth_profile_id: input.authProfileId } : {}),
      ...(input.connectionId ? { connection_id: input.connectionId } : {}),
    };
    const r = await this.withSession(accountId, (token) => this.request<{ success?: boolean }>('POST', `/api/v2/app/${slug}/save`, { headers: { authorization: `Bearer ${token}` }, body }));
    return { connected: r.success !== false };
  }

  /** POST /api/v2/public/session-token (Org API key); reused until 60 s before it expires. */
  private async sessionToken(accountId: string, forceRefresh = false): Promise<string> {
    const key = createHash('sha256').update(`${this.base}\n${accountId}\n${this.o.apiKey}`).digest('hex');
    const hit = tokenCache.get(key);
    if (!forceRefresh && hit && hit.expiresAt - TOKEN_SAFETY_MS > this.now()) return hit.token;
    const r = await this.request<{ token: string; expires_in: number }>('POST', '/api/v2/public/session-token', {
      headers: this.orgKey(), query: forceRefresh ? { force_refresh: 'true' } : undefined, body: { linked_account_id: accountId },
    });
    tokenCache.set(key, { token: r.token, expiresAt: this.now() + (r.expires_in ?? 0) * 1000 });
    return r.token;
  }

  /** Runs a Bearer call with the cached session token; one retry with a fresh token if Refold rejects it. */
  private async withSession<T>(accountId: string, call: (token: string) => Promise<T>): Promise<T> {
    try {
      return await call(await this.sessionToken(accountId));
    } catch (e) {
      if (e instanceof RefoldError && e.refoldCode === 'REFOLD_UNAUTHORIZED') return call(await this.sessionToken(accountId, true));
      throw e;
    }
  }

  /** DELETE /api/v2/public/linked-account/integration/{slug} (Org API key). */
  deleteIntegration(accountId: string, slug: string, opts: DeleteOptions = {}) {
    return this.request<LinkedAccount>('DELETE', `/api/v2/public/linked-account/integration/${encodeURIComponent(slug)}`, {
      headers: this.orgKey(), query: { linked_account_id: accountId, connection_id: opts.connectionId, auth_type: opts.authType },
    });
  }

  // ---------------------------------------------------------------- actions

  private acct(accountId: string, connectionId?: string): Record<string, string> {
    return { ...this.orgKey(), linked_account_id: accountId, ...(connectionId ? { connection_id: connectionId } : {}) };
  }

  /** GET /api/v2/integration-schema/{slug}/actions */
  async listActions(accountId: string, slug: string): Promise<ActionDef[]> {
    const r = await this.request<ActionDef[]>('GET', `/api/v2/integration-schema/${encodeURIComponent(slug)}/actions`, { headers: this.acct(accountId) });
    return Array.isArray(r) ? r : [];
  }

  /** GET /api/v2/integration-schema/{slug}/actions/{action_id}: the parameter definitions. */
  async getActionSchema(accountId: string, slug: string, actionId: string): Promise<ActionParamDef[]> {
    const r = await this.request<ActionParamDef[]>('GET', `/api/v2/integration-schema/${encodeURIComponent(slug)}/actions/${encodeURIComponent(actionId)}`, { headers: this.acct(accountId) });
    return Array.isArray(r) ? r : [];
  }

  /** POST .../actions/{action_id}/execute. HTTP 200 even when the connected app fails: see node_status / http_status. */
  async executeAction(accountId: string, slug: string, actionId: string, body: Record<string, unknown>, opts: ConfigOpts = {}): Promise<ActionResult> {
    const r = await this.request<Record<string, any>>('POST', `/api/v2/integration-schema/${encodeURIComponent(slug)}/actions/${encodeURIComponent(actionId)}/execute`, {
      headers: this.acct(accountId, opts.connectionId), body,
    });
    return { nodeStatus: String(r.node_status ?? 'Success'), httpStatus: typeof r.http_status === 'number' ? r.http_status : undefined, data: r.data, pagination: r.pagination, raw: r };
  }

  // ---------------------------------------------------------------- projects

  private acctHeaders(accountId: string): Record<string, string> { return { ...this.orgKey(), linked_account_id: accountId }; }
  private pid = (id: string) => encodeURIComponent(id);

  /** GET /api/v2/public/projects?search= (paged `docs`; up to 4 pages of 50). */
  async listProjects(accountId: string, q: { search?: string } = {}): Promise<RefoldProject[]> {
    const out: RefoldProject[] = [];
    for (let page = 1; page <= 4; page++) {
      const r = await this.request<{ docs?: RefoldProject[]; hasNextPage?: boolean }>('GET', '/api/v2/public/projects', { headers: this.acctHeaders(accountId), query: { page: String(page), limit: '50', search: q.search || undefined } });
      out.push(...(r.docs ?? []));
      if (!r.hasNextPage) break;
    }
    return out;
  }

  /** GET /api/v2/public/projects/{id} */
  getProject(accountId: string, projectId: string): Promise<RefoldProject> {
    return this.request<RefoldProject>('GET', `/api/v2/public/projects/${this.pid(projectId)}`, { headers: this.acctHeaders(accountId) });
  }

  /** GET /api/v2/public/projects/{id}/workflows */
  async listProjectWorkflows(accountId: string, projectId: string): Promise<ProjectWorkflowDef[]> {
    const r = await this.request<unknown>('GET', `/api/v2/public/projects/${this.pid(projectId)}/workflows`, { headers: this.acctHeaders(accountId) });
    return (Array.isArray(r) ? r : []).map(normaliseWorkflowDef);
  }

  /** GET /api/v2/workflow-service/public/projects/{id}/configs */
  async listProjectConfigIds(accountId: string, projectId: string): Promise<string[]> {
    const r = await this.request<unknown>('GET', `/api/v2/workflow-service/public/projects/${this.pid(projectId)}/configs`, { headers: this.acctHeaders(accountId) });
    return (Array.isArray(r) ? r : []).map((c) => String((c as { config_id?: unknown }).config_id ?? '')).filter(Boolean);
  }

  /** GET .../projects/{id}/config (the default config, = the linked account id) or .../config/{configId}. 404 when it doesn't exist yet. */
  async getProjectConfig(accountId: string, projectId: string, configId?: string): Promise<ProjectConfig> {
    const suffix = configId && configId !== accountId ? `/${this.pid(configId)}` : '';
    const r = await this.request<unknown>('GET', `/api/v2/workflow-service/public/projects/${this.pid(projectId)}/config${suffix}`, { headers: this.acctHeaders(accountId) });
    return normaliseProjectConfig(r, projectId, configId ?? accountId);
  }

  /** POST /api/v2/public/config: get-or-create. */
  async getOrCreateProjectConfig(accountId: string, projectId: string, opts: { configId?: string; connections?: Record<string, string | null> } = {}): Promise<ProjectConfig> {
    const body = { project_id: projectId, ...(opts.configId ? { config_id: opts.configId } : {}), ...(opts.connections ? { connections: opts.connections } : {}) };
    return normaliseProjectConfig(await this.request<unknown>('POST', '/api/v2/public/config', { headers: this.acctHeaders(accountId), body }), projectId, opts.configId ?? accountId);
  }

  /** PUT /api/v2/public/config: replaces the config's fields and workflows. */
  async putProjectConfig(accountId: string, req: PutProjectConfigRequest): Promise<ProjectConfig> {
    const body = { project_id: req.projectId, config_id: req.configId, fields: req.fields, workflows: req.workflows, ...(req.connections ? { connections: req.connections } : {}) };
    return normaliseProjectConfig(await this.request<unknown>('PUT', '/api/v2/public/config', { headers: this.acctHeaders(accountId), body }), req.projectId, req.configId);
  }

  /** PATCH .../projects/{id}/config/{configId}/workflows/{workflowId} */
  async setProjectWorkflowEnabled(accountId: string, projectId: string, configId: string, workflowId: string, enabled: boolean): Promise<void> {
    await this.request<unknown>('PATCH', `/api/v2/workflow-service/public/projects/${this.pid(projectId)}/config/${this.pid(configId)}/workflows/${this.pid(workflowId)}`, { headers: this.acctHeaders(accountId), body: { enabled } });
  }

  /** GET /api/v2/public/execution (paged `docs`). */
  async listExecutions(accountId: string, q: { slug?: string; limit?: number } = {}): Promise<ExecutionItem[]> {
    const r = await this.request<{ docs?: ExecutionItem[] }>('GET', '/api/v2/public/execution', { headers: this.acct(accountId), query: { slug: q.slug, limit: String(q.limit ?? 20) } });
    return r.docs ?? [];
  }

  /** POST /api/v2/public/workflow/{id}/execute with the `project_id` header (a project workflow). Runs in the background: see getExecution. */
  async executeWorkflow(accountId: string, projectId: string, workflowId: string, payload: Record<string, unknown>, opts: ExecuteOptions = {}): Promise<WorkflowRun> {
    // sync_execution: Refold answers when the run has finished, with its return_value (no polling). Without one, the caller polls.
    const headers = { ...this.acctHeaders(accountId), project_id: projectId, ...(opts.configId ? { config_id: opts.configId } : {}), ...(opts.syncMs ? { sync_execution: 'true' } : {}) };
    const r = await this.request<Record<string, any>>('POST', `/api/v2/public/workflow/${this.pid(workflowId)}/execute`, { headers, body: payload, ...(opts.syncMs ? { timeoutMs: opts.syncMs } : {}) });
    if (!r.execution_id) throw new RefoldError(502, 'REFOLD_UNAVAILABLE', 'Refold did not return an execution id');
    return { executionId: String(r.execution_id), ...('return_value' in r ? { returnValue: r.return_value } : {}), ...(r.errored ? { errored: true, error: r.execution_error } : {}) };
  }

  /** GET /api/v2/public/execution/{execution_id} */
  async getExecution(accountId: string, executionId: string): Promise<ExecutionDoc> {
    const r = await this.request<Record<string, any>>('GET', `/api/v2/public/execution/${this.pid(executionId)}`, { headers: this.acctHeaders(accountId) });
    return { status: String(r.status ?? ''), nodes: Array.isArray(r.nodes) ? r.nodes : [] };
  }
}
