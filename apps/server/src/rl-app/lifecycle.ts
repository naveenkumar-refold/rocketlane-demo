import { RefoldError } from '../refold/errors.js';
import {
  derivedLinkedAccountId, KV, kvDelete, kvGet, kvSet, liveClient, log, param, PARAMS, rocketlaneAccountId, settingsFrom, STORE_KEYS, STORE_PREFIX,
} from './env.js';
import type { RliArgs, RliCore } from './types.js';

export interface InstallResult { linkedAccountId: string | null; source: 'param' | 'kv' | 'created' | 'none'; error?: string }

/**
 * onAppInstall: without a `refoldLinkedAccountId` parameter, upserts the Refold linked account `rl-<Rocketlane account id>` (udf
 * rocketlane_account_id) and stores its id in kv `refold.linkedAccountId` (set only if not there yet). Already stored: nothing to do.
 * Never throws: problems are logged and reported in the result (the install itself must not fail on them).
 */
export async function onAppInstall(r: RliCore, args?: RliArgs): Promise<InstallResult> {
  try {
    const p = param(r, PARAMS.linkedAccountId);
    if (p) { log(r, 'onAppInstall: using the Refold linked account ID parameter'); return { linkedAccountId: p, source: 'param' }; }
    const stored = await kvGet<unknown>(r, KV.linkedAccountId);
    if (typeof stored === 'string' && stored) { log(r, `onAppInstall: linked account ${stored} already stored`); return { linkedAccountId: stored, source: 'kv' }; }

    const acct = rocketlaneAccountId(args);
    log(r, `onAppInstall: Rocketlane account id from context: ${acct || '(none)'}`);
    if (!acct) return { linkedAccountId: null, source: 'none', error: 'No Rocketlane account id in the install context' };
    const id = derivedLinkedAccountId(acct);
    const s = settingsFrom(r, id);
    const client = liveClient(s);
    if (!client) return { linkedAccountId: null, source: 'none', error: 'No Refold API key' };
    const name = String(args?.context?.account?.name ?? args?.context?.account?.accountName ?? `Rocketlane account ${acct}`);
    await client.upsertLinkedAccount(id, name, { udf: { rocketlane_account_id: acct } });
    await kvSet(r, KV.linkedAccountId, id, 'not_exist');
    log(r, `onAppInstall: Refold linked account ${id} ready`);
    return { linkedAccountId: id, source: 'created' };
  } catch (e) {
    const msg = e instanceof RefoldError ? e.message : (e as Error)?.message ?? String(e);
    log(r, `onAppInstall: could not set up the Refold linked account: ${msg}`);
    return { linkedAccountId: null, source: 'none', error: msg };
  }
}

/** The app's kv keys. */
export const APP_KV_KEYS = [KV.linkedAccountId, KV.setup, ...STORE_KEYS.map((k) => STORE_PREFIX + k)];

/**
 * onAppUninstall: clears the app's kv keys. The Refold linked account, its Jira connection and its project config are kept (whether
 * uninstall should remove them is a product decision for later). Never throws.
 */
export async function onAppUninstall(r: RliCore, _args?: RliArgs): Promise<{ cleared: string[] }> {
  for (const k of APP_KV_KEYS) await kvDelete(r, k);
  log(r, `onAppUninstall: cleared ${APP_KV_KEYS.length} kv keys; the Refold linked account and its configs are kept`);
  return { cleared: [...APP_KV_KEYS] };
}
