import { RlError, type ErrorCode } from '../lib/errors.js';

export type RefoldErrorCode =
  | 'REFOLD_UNAUTHORIZED' | 'REFOLD_NOT_FOUND' | 'REFOLD_RATE_LIMITED' | 'REFOLD_UNAVAILABLE'
  | 'REFOLD_BAD_REQUEST' | 'REFOLD_ERROR' | 'REFOLD_NOT_CONFIGURED' | 'PROJECT_NOT_FOUND';

/** A Refold failure in the app's error envelope. `retryAfter` is in seconds (429 only). */
export class RefoldError extends RlError {
  constructor(statusCode: number, public refoldCode: RefoldErrorCode, message: string, public retryAfter?: number) {
    super(statusCode, refoldCode as unknown as ErrorCode, message);
  }
  override toBody(): ReturnType<RlError['toBody']> {
    return { errors: [{ errorCode: this.refoldCode, errorMessage: this.message, ...(this.retryAfter != null ? { retryAfter: this.retryAfter } : {}) }] } as unknown as ReturnType<RlError['toBody']>;
  }
}

/** Map a non-2xx Refold response to a RefoldError. `body` is the parsed JSON (or text). */
export function mapRefoldStatus(status: number, body: unknown, retryAfterHeader?: string | null): RefoldError {
  const b = (typeof body === 'object' && body ? body : {}) as Record<string, unknown>;
  // Refold puts the reason in `message`; `error` is often a generic class such as SERVER_ERROR.
  const detail = String(b.message ?? b.error_code ?? b.error ?? (typeof body === 'string' ? body : '') ?? '').slice(0, 300);
  if (status === 401 || (status === 400 && /api key|credential/i.test(detail))) {
    return new RefoldError(401, 'REFOLD_UNAUTHORIZED', `Refold rejected the credentials${detail ? `: ${detail}` : ''}`);
  }
  if (status === 403) return new RefoldError(403, 'REFOLD_UNAUTHORIZED', `Refold denied access${detail ? `: ${detail}` : ''}`);
  if (status === 404) return new RefoldError(404, 'REFOLD_NOT_FOUND', `Refold could not find the resource${detail ? `: ${detail}` : ''}`);
  if (status === 429) {
    const n = Number(retryAfterHeader);
    const retryAfter = Number.isFinite(n) && n > 0 ? Math.ceil(n) : 30;
    return new RefoldError(429, 'REFOLD_RATE_LIMITED', `Refold rate limit reached. Try again in ${retryAfter} s.`, retryAfter);
  }
  if (status === 400 || status === 409 || status === 422) return new RefoldError(400, 'REFOLD_BAD_REQUEST', `Refold rejected the request${detail ? `: ${detail}` : ''}`);
  // Refold answers 500 for configuration problems (e.g. no OAuth client credentials): its message is what the user needs.
  if (status === 500 && typeof b.message === 'string' && b.message) return new RefoldError(502, 'REFOLD_ERROR', `Refold could not complete the request: ${detail}`);
  if (status >= 500) return new RefoldError(503, 'REFOLD_UNAVAILABLE', `Refold is unavailable (HTTP ${status})`);
  return new RefoldError(502, 'REFOLD_ERROR', `Unexpected Refold response (HTTP ${status})${detail ? `: ${detail}` : ''}`);
}
