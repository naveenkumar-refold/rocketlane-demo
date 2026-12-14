import { createHash } from 'node:crypto';
import { RefoldError, mapRefoldStatus } from './errors.js';
import type { ApplicationItem, DeleteOptions, LinkedAccount, RefoldBackend } from './types.js';

const DEFAULT_TIMEOUT_MS = 10_000;
const TOKEN_SAFETY_MS = 60_000;

interface CachedToken { token: string; expiresAt: number }
/** Session tokens by (base URL, linked account, key hash), in memory. Refold caches them for 7 days. */
const tokenCache = new Map<string, CachedToken>();
export const clearSessionTokenCache = () => tokenCache.clear();

export interface LiveOptions { baseUrl: string; apiKey: string; timeoutMs?: number; now?: () => number }

/**
 * Live Refold client (reference/refold-public-api.yaml). Org API key goes in `x-api-key`;
 * the hosted-connect call uses a linked-account session token as Bearer. The key is never logged.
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

  /** GET /api/v2/public/application with the `linked_account_id` header (Org API key). */
  async listApplications(accountId: string) {
    const r = await this.request<ApplicationItem[] | ApplicationItem>('GET', '/api/v2/public/application', { headers: { ...this.orgKey(), linked_account_id: accountId } });
    return (Array.isArray(r) ? r : [r]).map((a) => ({ ...a, connected: Boolean(a.connected), connected_accounts: a.connected_accounts ?? [] }));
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

  /** POST /api/v2/public/connect-url (Bearer session token). One retry with a fresh token if the cached one is rejected. */
  async createConnectUrl(accountId: string, properties: Record<string, unknown>) {
    const call = async (token: string) => this.request<{ hosted_url: string }>('POST', '/api/v2/public/connect-url', {
      headers: { authorization: `Bearer ${token}` }, query: { linked_account_id: accountId }, body: properties,
    });
    const token = await this.sessionToken(accountId);
    try {
      return await call(token);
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
