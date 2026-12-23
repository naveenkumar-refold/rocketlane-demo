import type { RefoldEnv } from '../refold/env.js';
import { RefoldError } from '../refold/errors.js';
import { deriveJiraConnection } from '../refold/jira-connection-state.js';
import { ensureJiraWebhook, type JiraWebhookView } from '../refold/jira-webhook.js';
import { log, param, PARAMS } from './env.js';
import type { RliCore } from './types.js';

/**
 * The linked account's Jira webhook (see refold/jira-webhook.ts), from the installation's "Jira webhook URL" and "Jira webhook JQL".
 * Runs when the app is installed, when the Jira page loads (light: only registers a missing webhook, at most once an hour after a
 * failure) and daily (the scheduled action: registers, re-scopes or refreshes). It needs a connected Jira, so on a first install it
 * is created on the first page load after Jira is connected. Never throws.
 */
export async function ensureWebhookFor(r: RliCore, env: RefoldEnv, o: { light?: boolean; connectionId?: string | null } = {}): Promise<JiraWebhookView> {
  const off: JiraWebhookView = { status: 'off', url: null, jql: null, ids: [], expiresAt: null, error: null };
  const urlTemplate = param(r, PARAMS.jiraWebhookUrl);
  if (!urlTemplate) return off;
  const client = env.client();
  const notConnected = { ...off, status: 'not_connected' as const };
  if (!client) return notConnected;
  try {
    let connectionId = o.connectionId;
    if (connectionId === undefined) {
      const c = await deriveJiraConnection(env.settings, client, async () => '');
      if (!c || c.status !== 'connected') return notConnected;
      connectionId = c.connectionId;
    }
    return await ensureJiraWebhook({
      client, store: env.store, linkedAccountId: env.settings.linkedAccountId, connectionId, urlTemplate,
      jql: param(r, PARAMS.jiraWebhookJql) || null, light: o.light, log: (m) => log(r, m),
    });
  } catch (e) {
    const msg = e instanceof RefoldError || e instanceof Error ? e.message : String(e);
    log(r, `Jira webhook: ${msg}`);
    return { ...off, status: 'failed', error: msg };
  }
}
