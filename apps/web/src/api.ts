/** Fetch helper for the internal /app API. Throws with the Rocketlane error envelope message (and its `field`, when it names one). */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(path, {
    credentials: 'include',
    ...rest,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body?.errors?.[0]?.errorMessage ?? `HTTP ${res.status}`), { field: body?.errors?.[0]?.field as string | undefined });
  return body as T;
}
