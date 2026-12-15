import { createHash } from 'node:crypto';
import { RefoldError, mapRefoldStatus } from './errors.js';
import type { ApplicationItem, ConnectField, ConnectForm, ConnectInput, ConnectProfile, ConnectResult, DeleteOptions, LinkedAccount, RefoldBackend } from './types.js';

const DEFAULT_TIMEOUT_MS = 10_000;
const TOKEN_SAFETY_MS = 60_000;

interface CachedToken { token: string; expiresAt: number }
/** Session tokens by (base URL, linked account, key hash), in memory. Refold caches them for 7 days. */
const tokenCache = new Map<string, CachedToken>();
export const clearSessionTokenCache = () => tokenCache.clear();

interface AuthSchemaEntry { grant_type?: string; connection_fields?: Array<{ name: string; label?: string; type?: string; required?: boolean; disabled?: boolean; options?: Array<{ name?: string; value?: string }> }> }
interface AuthSchema { name?: string; icon?: string; supported_auth_types?: string[]; auth_types?: Record<string, AuthSchemaEntry | AuthSchemaEntry[]> }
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

  private async request<T>(method: string, path: string, opts: { headers?: Record<string, string>; query?: Record<string, string | undefined>; body?: unknown } = {}): Promise<T> {
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v != null) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: { accept: 'application/json', ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), ...opts.headers },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      const name = (e as Error).name;
      if (name === 'TimeoutError' || name === 'AbortError') throw new RefoldError(504, 'REFOLD_UNAVAILABLE', `Refold did not answer within ${Math.round(this.timeoutMs / 1000)} s`);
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
  upsertLinkedAccount(accountId: string, name: string) {
    return this.request<LinkedAccount>('PUT', '/api/v2/public/linked-account', { headers: this.orgKey(), body: { account_id: accountId, name } });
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
   * and, for placeholders only, GET /api/v2/f-sdk/application/{slug} (best effort).
   */
  async getConnectForm(accountId: string, slug: string, authType?: string): Promise<ConnectForm> {
    const schema = await this.request<AuthSchema>('GET', `/api/v2/public/auth-schema/${encodeURIComponent(slug)}`, { headers: this.orgKey() });
    const supported = schema.supported_auth_types ?? Object.keys(schema.auth_types ?? {});
    const chosen = authType ?? (supported.includes('oauth2') ? 'oauth2' : supported[0]);
    if (!chosen || !supported.includes(chosen)) throw new RefoldError(400, 'REFOLD_BAD_REQUEST', `${schema.name ?? slug} does not support the auth type "${authType ?? ''}"`);
    const entry = (() => { const e = schema.auth_types?.[chosen]; return Array.isArray(e) ? e[0] : e; })();
    const grantType = chosen === 'oauth2' ? entry?.grant_type : undefined;
    const placeholders = await this.placeholders(accountId, slug, chosen);
    const fields: ConnectField[] = (entry?.connection_fields ?? []).filter((f) => !f.disabled).map((f) => ({
      name: f.name, label: f.label || f.name, type: f.type === 'password' ? 'password' : f.type === 'select' ? 'select' : 'text', required: Boolean(f.required),
      ...(placeholders[f.name] ? { placeholder: placeholders[f.name] } : {}),
      ...(f.type === 'select' ? { options: (f.options ?? []).map((o) => ({ value: String(o.value ?? o.name), label: String(o.name ?? o.value) })) } : {}),
    }));
    return {
      slug, name: schema.name ?? slug, ...(schema.icon ? { icon: schema.icon } : {}), authType: chosen, ...(grantType ? { grantType } : {}),
      flow: chosen === 'oauth2' && grantType !== 'client_credentials' ? 'oauth' : 'credentials',
      fields, profiles: await this.profiles(accountId, slug, chosen),
    };
  }

  /** Placeholders from the SDK's application endpoint. Purely cosmetic: any failure is ignored. */
  private async placeholders(accountId: string, slug: string, authType: string): Promise<Record<string, string>> {
    try {
      const r = await this.withSession(accountId, (token) => this.request<{ auth_type_options?: Record<string, Array<{ name: string; placeholder?: string }>> }>(
        'GET', `/api/v2/f-sdk/application/${encodeURIComponent(slug)}`, { headers: { authorization: `Bearer ${token}` } }));
      const out: Record<string, string> = {};
      for (const o of r.auth_type_options?.[authType] ?? []) if (o.placeholder) out[o.name] = o.placeholder;
      return out;
    } catch { return {}; }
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
}
