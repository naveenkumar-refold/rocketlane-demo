export interface ApiRequest { method: string; path: string; body?: unknown }
export interface ApiResponse { status: number; body: unknown }
/** Sends one /app request somewhere other than `fetch` (e.g. a Rocketlane app server action) and answers the way HTTP would. */
export type ApiTransport = (req: ApiRequest) => Promise<ApiResponse>;

let transport: ApiTransport | null = null;
/** Route every `api()` call through `t` instead of `fetch`; `null` restores the default. */
export function setApiTransport(t: ApiTransport | null) { transport = t; }

type ErrorBody = { errors?: Array<{ errorCode?: string; errorMessage?: string; field?: string }> } | null | undefined;
const failure = (status: number, body: unknown) => {
  const e = (body as ErrorBody)?.errors?.[0];
  return Object.assign(new Error(e?.errorMessage ?? `HTTP ${status}`), { field: e?.field as string | undefined });
};

/** Fetch helper for the internal /app API. Throws with the Rocketlane error envelope message (and its `field`, when it names one). */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  if (transport) {
    const res = await transport({ method: (rest.method ?? 'GET').toUpperCase(), path, ...(json !== undefined ? { body: json } : {}) });
    if (res.status === 204) return undefined as T;
    const body = res.body ?? {};
    if (res.status < 200 || res.status > 299) throw failure(res.status, body);
    return body as T;
  }
  const res = await fetch(path, {
    credentials: 'include',
    ...rest,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw failure(res.status, body);
  return body as T;
}
