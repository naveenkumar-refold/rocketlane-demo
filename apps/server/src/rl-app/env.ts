import { RlError } from '../lib/errors.js';
import { LiveRefoldClient } from '../refold/client.js';
import type { RefoldEnv, RefoldStore } from '../refold/env.js';
import { DEFAULT_PROJECT_NAME } from '../refold/settings-defaults.js';
import type { RefoldBackend, RefoldSettings } from '../refold/types.js';
import type { RliArgs, RliCore } from './types.js';
import { LOOKUPS_KEY, onceClient } from '../refold/request-cache.js';
import { JIRA_WEBHOOK_KEY } from '../refold/jira-webhook.js';

/** Installation field names (rocketlane-app/index.js declares them). */
export const PARAMS = {
  apiKey: 'refoldApiKey', baseUrl: 'refoldBaseUrl', project: 'refoldProject', linkedAccountId: 'refoldLinkedAccountId',
  /** Rocketlane's public API, for the project field "Jira Work Item ID". */ rocketlaneApiKey: 'rocketlaneApiKey', rocketlaneBaseUrl: 'rocketlaneApiBaseUrl',
  /** The Jira admin webhook (refold/jira-webhook.ts): its URL template, optional JQL, and the Jira admin who makes it. */
  jiraWebhookUrl: 'jiraWebhookUrl', jiraWebhookJql: 'jiraWebhookJql', jiraAdminEmail: 'jiraAdminEmail', jiraAdminApiToken: 'jiraAdminApiToken', jiraSiteUrl: 'jiraSiteUrl',
} as const;
export const DEFAULT_ROCKETLANE_API = 'https://api.rocketlane.com/api';
export const DEFAULT_REFOLD_BASE_URL = 'https://app.refold.ai';
export { DEFAULT_PROJECT_NAME };

/** kv keys this app writes. `jira.*` belong to the settings store. */
export const KV = { linkedAccountId: 'refold.linkedAccountId', setup: 'jira.setup' } as const;
export const STORE_PREFIX = 'jira.';
/** The settings store's own keys (without the prefix), so uninstall can clear them. */
export const STORE_KEYS = ['refold-jira-mapping-config', LOOKUPS_KEY, JIRA_WEBHOOK_KEY] as const;

export const NO_LINKED_ACCOUNT = 'This installation has no Refold linked account yet; reinstall the app or set Refold linked account ID';

const log = (r: RliCore, ...a: unknown[]) => { try { r.logger?.log(...a); } catch { /* logging never fails an action */ } };
export { log };

/** An installation parameter as trimmed text ('' when unset). Secure values may arrive as `{ key, value }`. */
export function param(r: RliCore, name: string): string {
  let v: unknown = r?.installationParams?.[name];
  if (v && typeof v === 'object' && 'value' in (v as Record<string, unknown>)) v = (v as Record<string, unknown>).value;
  if (v == null) return '';
  return (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '').trim();
}

/** The Rocketlane account id from the action/event context ('' when absent). Never logs anything but the id. */
export function rocketlaneAccountId(args: RliArgs | undefined): string {
  const c = args?.context;
  const v = c?.installation?.productAccountId ?? c?.account?.accountId ?? c?.account?.id;
  return v == null || v === '' ? '' : String(v);
}
export const derivedLinkedAccountId = (accountId: string) => `rl-${accountId}`;

// ---------------------------------------------------------------- kv
export async function kvGet<T>(r: RliCore, key: string): Promise<T | null> {
  if (!r?.kv) return null;
  try {
    const e = await r.kv.getAppValue(key);
    return e == null ? null : (((typeof e === 'object' && 'value' in e ? e.value : e) ?? null) as T | null);
  } catch (err) {
    log(r, `kv get ${key} failed: ${(err as Error).message}`);
    return null;
  }
}
/** Rocketlane's kv client puts the key in request URLs unencoded: keep keys to letters, digits, '.', '_' and '-'. */
export const KV_KEY = /^[A-Za-z0-9._-]{1,100}$/;
export async function kvSet(r: RliCore, key: string, value: unknown, setIf?: 'not_exist'): Promise<void> {
  if (!r?.kv) throw new RlError(500, 'SERVER_ERROR', 'Server Error: the app has no key/value store');
  if (!KV_KEY.test(key)) throw new RlError(500, 'SERVER_ERROR', `Server Error: invalid app storage key "${key}"`);
  try {
    await r.kv.setAppValue({ key, value, ...(setIf ? { setIf } : {}) });
  } catch (err) {
    // An HTTP error of the platform's storage API (axios): say so, with its status, instead of a bare 500.
    const e = err as { message?: string; response?: { status?: number } };
    const why = e.response?.status ? `HTTP ${e.response.status}` : e.message ?? String(err);
    log(r, `kv set ${key} failed: ${why}`);
    throw new RlError(502, 'UPSTREAM_ERROR', `Rocketlane's app storage could not save "${key}" (${why}).`);
  }
}
export async function kvDelete(r: RliCore, key: string): Promise<void> {
  if (!r?.kv) return;
  try { await r.kv.deleteAppValue(key); } catch (err) { log(r, `kv delete ${key} failed: ${(err as Error).message}`); }
}
/** The settings store over the app's kv: keys `jira.<name>`. */
export function kvStore(r: RliCore): RefoldStore {
  return { get: (key) => kvGet(r, STORE_PREFIX + key), set: (key, value) => kvSet(r, STORE_PREFIX + key, value) };
}

// ---------------------------------------------------------------- linked account
export type LinkedAccountSource = 'param' | 'kv' | 'derived';
/** Param, else kv `refold.linkedAccountId`, else `rl-<Rocketlane account id>`; null when none can be found. */
export async function resolveLinkedAccount(r: RliCore, args: RliArgs | undefined): Promise<{ id: string; source: LinkedAccountSource } | null> {
  const p = param(r, PARAMS.linkedAccountId);
  if (p) return { id: p, source: 'param' };
  const stored = await kvGet<unknown>(r, KV.linkedAccountId);
  if (typeof stored === 'string' && stored.trim()) return { id: stored.trim(), source: 'kv' };
  const acct = rocketlaneAccountId(args);
  log(r, `Rocketlane account id from context: ${acct || '(none)'}`);
  return acct ? { id: derivedLinkedAccountId(acct), source: 'derived' } : null;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** The Refold settings of an installation. `mode` and `client` are for the local dev route only (mock backend). */
export function settingsFrom(r: RliCore, linkedAccountId: string, mode: RefoldSettings['mode'] = 'live'): RefoldSettings {
  const apiKey = param(r, PARAMS.apiKey);
  const project = param(r, PARAMS.project) || DEFAULT_PROJECT_NAME;
  return {
    mode,
    baseUrl: (param(r, PARAMS.baseUrl) || DEFAULT_REFOLD_BASE_URL).replace(/\/+$/, ''),
    apiKey,
    environment: apiKey.startsWith('pk') ? 'production' : 'test',
    linkedAccountId,
    linkedAccountName: linkedAccountId,
    projectId: OBJECT_ID.test(project) ? project : '',
    projectName: OBJECT_ID.test(project) ? DEFAULT_PROJECT_NAME : project,
  };
}

export interface EnvOptions {
  /** Default 'live'. */
  mode?: RefoldSettings['mode'];
  /** Replaces the live client (the dev route's mock backend). */
  client?: () => RefoldBackend | null;
}

export const liveClient = (s: RefoldSettings): RefoldBackend | null => (s.apiKey ? new LiveRefoldClient({ baseUrl: s.baseUrl, apiKey: s.apiKey }) : null);

/**
 * Creates (or updates: PUT is an upsert) the Refold linked account `rl-<Rocketlane account id>` with udf rocketlane_account_id, then
 * stores its id in kv `refold.linkedAccountId` (only if not there yet). Used by onAppInstall, and by the server action when nothing is
 * stored yet, e.g. because the install event never reached the app or failed. Throws the Refold error.
 */
export async function ensureLinkedAccount(r: RliCore, client: RefoldBackend, rocketlaneAccount: string, name?: string): Promise<string> {
  const id = derivedLinkedAccountId(rocketlaneAccount);
  await client.upsertLinkedAccount(id, name || `Rocketlane account ${rocketlaneAccount}`, { udf: { rocketlane_account_id: rocketlaneAccount } });
  await kvSet(r, KV.linkedAccountId, id, 'not_exist');
  log(r, `Refold linked account ${id} ready`);
  return id;
}

/**
 * The RefoldEnv of an installation. Throws 400 when no linked account can be found. With no linked account stored yet, it first
 * makes sure `rl-<account id>` exists in Refold (see ensureLinkedAccount); if that fails the request goes on and Refold's own error
 * (e.g. "could not find the resource: Linked Account") reaches the screen.
 */
export async function envFrom(r: RliCore, args: RliArgs | undefined, o: EnvOptions = {}): Promise<RefoldEnv> {
  const store = kvStore(r);
  // The kept Refold lookups are read while the linked account is resolved, not after.
  const prefetched = store.get<unknown>(LOOKUPS_KEY).catch(() => null);
  const la = await resolveLinkedAccount(r, args);
  if (!la) throw new RlError(400, 'BAD_REQUEST', NO_LINKED_ACCOUNT);
  const settings = settingsFrom(r, la.id, o.mode);
  const client = onceClient(o.client ?? (() => liveClient(settings)), () => ({ store, prefetched, scope: `${settings.baseUrl}|${settings.linkedAccountId}` }));
  if (la.source === 'derived') {
    const backend = client();
    if (backend) {
      try { await ensureLinkedAccount(r, backend, rocketlaneAccountId(args)); }
      catch (e) { log(r, `Could not create the Refold linked account ${la.id}: ${(e as Error)?.message ?? String(e)}`); }
    }
  }
  return { settings, client, store };
}
