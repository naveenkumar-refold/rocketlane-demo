import { RefoldError } from '../refold/errors.js';
import {
  derivedLinkedAccountId, ensureLinkedAccount, envFrom, KV, kvDelete, kvGet, liveClient, log, param, PARAMS, rocketlaneAccountId, settingsFrom, STORE_KEYS, STORE_PREFIX,
} from './env.js';
import type { RliArgs, RliCore } from './types.js';
import type { JiraWebhookView } from '../refold/jira-webhook.js';
import { ensureWebhookFor } from './webhook.js';

export interface InstallResult { linkedAccountId: string | null; source: 'param' | 'kv' | 'created' | 'none'; error?: string; webhook?: JiraWebhookView['status'] }

/** At install the account's Jira is usually not connected yet: then the webhook is made on the first page load after connecting. */
async function installWebhook(r: RliCore, args?: RliArgs): Promise<JiraWebhookView['status']> {
  try { return (await ensureWebhookFor(r, await envFrom(r, args))).status; } catch (e) { log(r, `onAppInstall: Jira webhook: ${(e as Error)?.message ?? String(e)}`); return 'failed'; }
}

/** The scheduled action (daily): registers a missing webhook, re-scopes it when the Jira spaces changed, refreshes it before it expires. */
export async function refreshJiraWebhook(r: RliCore, args?: RliArgs): Promise<JiraWebhookView> {
  try { return await ensureWebhookFor(r, await envFrom(r, args)); } catch (e) {
    const msg = (e as Error)?.message ?? String(e);
    log(r, `Jira webhook (scheduled): ${msg}`);
    return { status: 'failed', url: null, jql: null, ids: [], expiresAt: null, error: msg };
  }
}

/**
 * onAppInstall: without a `refoldLinkedAccountId` parameter, upserts the Refold linked account `rl-<Rocketlane account id>` (udf
 * rocketlane_account_id) and stores its id in kv `refold.linkedAccountId` (set only if not there yet). Already stored: nothing to do.
 * Never throws: problems are logged and reported in the result (the install itself must not fail on them).
 */
export async function onAppInstall(r: RliCore, args?: RliArgs): Promise<InstallResult> {
  try {
    const p = param(r, PARAMS.linkedAccountId);
    if (p) { log(r, 'onAppInstall: using the Refold linked account ID parameter'); return { linkedAccountId: p, source: 'param', webhook: await installWebhook(r, args) }; }
    const stored = await kvGet<unknown>(r, KV.linkedAccountId);
    if (typeof stored === 'string' && stored) { log(r, `onAppInstall: linked account ${stored} already stored`); return { linkedAccountId: stored, source: 'kv', webhook: await installWebhook(r, args) }; }

    const acct = rocketlaneAccountId(args);
    log(r, `onAppInstall: Rocketlane account id from context: ${acct || '(none)'}`);
    if (!acct) return { linkedAccountId: null, source: 'none', error: 'No Rocketlane account id in the install context' };
    const id = derivedLinkedAccountId(acct);
    const s = settingsFrom(r, id);
    const client = liveClient(s);
    if (!client) return { linkedAccountId: null, source: 'none', error: 'No Refold API key' };
    const name = String(args?.context?.account?.name ?? args?.context?.account?.accountName ?? `Rocketlane account ${acct}`);
    await ensureLinkedAccount(r, client, acct, name);
    return { linkedAccountId: id, source: 'created', webhook: await installWebhook(r, args) };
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
