import type { RefoldStore } from './env.js';
import type { RefoldBackend } from './types.js';

/**
 * The Refold client of one request (one jiraApi call, one Fastify request), so that the steps of a screen don't repeat Refold's calls.
 *
 * - Reads are shared within the request: the second identical read (same method, same arguments) waits for the first instead of
 *   calling Refold again. Any write (config saved, connection changed, ...) forgets them, so later reads see the change.
 * - Lookups that rarely change, the Refold project (found by name or id) and its workflow list, are also kept in `lookups` (the
 *   Rocketlane app's storage) for LOOKUP_TTL_MS, so the next requests skip them altogether. Config values are never kept: they are
 *   read fresh on every request.
 * - Workflow runs and executions pass through unchanged.
 */
export const LOOKUPS_KEY = 'refold-lookups';
export const LOOKUP_TTL_MS = 10 * 60_000;

/** Read once per request, shared by the request's reads. */
const SHARED = new Set<keyof RefoldBackend>([
  'getLinkedAccount', 'listApplications', 'getApplication', 'getConnectForm', 'listActions', 'getActionSchema',
  'listProjects', 'getProject', 'listProjectWorkflows', 'listProjectConfigIds', 'getProjectConfig', 'listExecutions',
]);
/** Also kept between requests (in `lookups`). */
const KEPT = new Set<keyof RefoldBackend>(['listProjects', 'getProject', 'listProjectWorkflows']);
/** Neither shared nor a write. */
const PASS = new Set<keyof RefoldBackend>(['executeWorkflow', 'getExecution', 'executeAction']);

interface Kept { v: 1; scope: string; entries: Record<string, { at: number; value: unknown }> }

export interface LookupCache {
  store: RefoldStore;
  /** The record as read at the start of the request (read early, in parallel with other work), or null to read it on first use. */
  prefetched?: Promise<unknown> | null;
  /** Who the record belongs to (Refold base URL and linked account): a record of another one is ignored. */
  scope: string;
  now?: () => number;
}

export interface RequestClient extends RefoldBackend {
  /** Forget the kept lookups (e.g. a workflow or field the screen needs was missing: the Refold project may have changed). */
  forgetLookups(): Promise<void>;
}

export function requestClient(client: RefoldBackend, lookups?: LookupCache): RequestClient {
  const shared = new Map<string, Promise<unknown>>();
  const now = lookups?.now ?? Date.now;
  let kept: Promise<Kept> | null = null;
  const loadKept = () => (kept ??= Promise.resolve(lookups!.prefetched ?? lookups!.store.get<Kept>(LOOKUPS_KEY))
    .catch(() => null)
    .then((k) => (isKept(k) && k.scope === lookups!.scope ? k : { v: 1, scope: lookups!.scope, entries: {} } as Kept)));

  async function viaLookups(key: string, load: () => Promise<unknown>): Promise<unknown> {
    const k = await loadKept();
    const hit = k.entries[key];
    if (hit && now() - hit.at < LOOKUP_TTL_MS && now() >= hit.at) return hit.value;
    const value = await load();
    k.entries = { ...Object.fromEntries(Object.entries(k.entries).filter(([, e]) => now() - e.at < LOOKUP_TTL_MS)), [key]: { at: now(), value } };
    // Best effort: a lookup that can't be kept is just read again next time.
    await lookups!.store.set(LOOKUPS_KEY, k).catch(() => undefined);
    return value;
  }

  const proxy = new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === 'forgetLookups') {
        return async () => {
          shared.clear();
          if (!lookups) return;
          kept = Promise.resolve({ v: 1, scope: lookups.scope, entries: {} });
          await lookups.store.set(LOOKUPS_KEY, null).catch(() => undefined);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      const name = prop as keyof RefoldBackend;
      const call = (args: unknown[]) => (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
      if (SHARED.has(name)) {
        return (...args: unknown[]) => {
          const key = `${String(name)}|${JSON.stringify(args)}`;
          let p = shared.get(key);
          if (!p) {
            p = lookups && KEPT.has(name) ? viaLookups(key, () => call(args)) : call(args);
            shared.set(key, p);
            // A failed read is tried again by the next caller.
            p.catch(() => { if (shared.get(key) === p) shared.delete(key); });
            // The projects listed are also the answer to getProject for each of them in this request.
            if (name === 'listProjects') {
              void p.then((list) => {
                for (const doc of Array.isArray(list) ? list : []) {
                  const id = (doc as { _id?: unknown })?._id;
                  const k = `getProject|${JSON.stringify([args[0], id])}`;
                  if (typeof id === 'string' && !shared.has(k)) shared.set(k, Promise.resolve(doc));
                }
              }, () => undefined);
            }
          }
          return p;
        };
      }
      if (PASS.has(name)) return (...args: unknown[]) => call(args);
      // A write: what was read before may have changed.
      return (...args: unknown[]) => { shared.clear(); return call(args); };
    },
  });
  return proxy as RequestClient;
}

const isKept = (x: unknown): x is Kept => !!x && typeof x === 'object' && (x as Kept).v === 1 && typeof (x as Kept).scope === 'string' && !!(x as Kept).entries && typeof (x as Kept).entries === 'object';

/** The request's client, made once: `env.client()` returns the same one for the whole request. */
export function onceClient(make: () => RefoldBackend | null, lookups?: () => LookupCache | undefined): () => RequestClient | null {
  let made: RequestClient | null | undefined;
  return () => {
    if (made === undefined) { const c = make(); made = c ? requestClient(c, lookups?.()) : null; }
    return made;
  };
}

/** Forget the kept lookups of an env's client, if it has any. */
export async function forgetLookups(client: RefoldBackend | null): Promise<void> {
  const c = client as Partial<RequestClient> | null;
  if (c && typeof c.forgetLookups === 'function') await c.forgetLookups();
}
