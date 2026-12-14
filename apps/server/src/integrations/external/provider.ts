import { randomUUID } from 'node:crypto';
import type { DomainEvent, IntegrationProvider } from '@rl/shared';
import { PROVIDER_METHODS } from '@rl/shared';
import { RlError, type ErrorCode } from '../../lib/errors.js';

export interface ExternalProviderOptions {
  baseUrl: string;
  secret: string;
  timeoutMs?: number;
  /** Logs event-forwarding failures (fire-and-forget). */
  onError?: (msg: string, err: unknown) => void;
}


/**
 * IntegrationProvider that forwards every call to an external HTTP service.
 * Contract: docs/external-provider-contract.md.
 */
export class ExternalProvider implements IntegrationProvider {
  readonly kind = 'external' as const;
  private readonly base: string;
  private readonly timeoutMs: number;

  constructor(private readonly opts: ExternalProviderOptions) {
    this.base = opts.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  private headers(): Record<string, string> {
    return { 'content-type': 'application/json', authorization: `Bearer ${this.opts.secret}`, 'x-request-id': randomUUID() };
  }

  /** POST {base}/rpc/{method} with { args }; returns `result` or throws an RlError. */
  async call<T = unknown>(method: string, args: unknown[]): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.base}/rpc/${method}`, {
        method: 'POST', headers: this.headers(), body: JSON.stringify({ args }), signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e: any) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new RlError(502, 'UPSTREAM_TIMEOUT', `Upstream timeout: the external provider did not answer ${method} within ${this.timeoutMs / 1000}s`);
      throw new RlError(502, 'UPSTREAM_UNAVAILABLE', `Upstream unavailable: could not reach the external provider (${e?.cause?.code ?? e?.message ?? 'connection failed'})`);
    }
    const text = await res.text();
    let body: any = null;
    try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok) {
      const err = body?.errors?.[0];
      if (err) throw new RlError(res.status, String(err.errorCode ?? 'SERVER_ERROR') as ErrorCode, String(err.errorMessage ?? 'Upstream error'), err.field);
      throw new RlError(res.status >= 500 ? 502 : res.status, 'UPSTREAM_ERROR', `Upstream error: external provider answered ${res.status} to ${method}`);
    }
    if (!body || typeof body !== 'object' || !('result' in body)) throw new RlError(502, 'UPSTREAM_ERROR', `Upstream error: external provider returned a malformed response to ${method}`);
    return body.result as T;
  }

  async onRocketlaneEvent(evt: DomainEvent): Promise<void> {
    // Fire-and-forget: the event bus must never wait on, or fail because of, the external service.
    void fetch(`${this.base}/events`, {
      method: 'POST', headers: this.headers(), body: JSON.stringify(evt), signal: AbortSignal.timeout(this.timeoutMs),
    }).then(async (r) => { if (!r.ok) this.opts.onError?.(`external provider rejected event ${evt.eventId}: ${r.status}`, await r.text().catch(() => '')); })
      .catch((e) => this.opts.onError?.(`could not forward event ${evt.eventId} to the external provider`, e));
  }
}

// Every other method is a plain forward.
for (const m of PROVIDER_METHODS) {
  if (m === 'onRocketlaneEvent') continue;
  (ExternalProvider.prototype as any)[m] = function (this: ExternalProvider, ...args: unknown[]) { return this.call(m, args); };
}
export interface ExternalProvider extends Omit<IntegrationProvider, 'kind' | 'onRocketlaneEvent'> {}
