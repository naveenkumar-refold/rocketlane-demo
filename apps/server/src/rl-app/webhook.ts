import type { RefoldEnv } from '../refold/env.js';
import { deriveJiraConnection, liveSiteOf, mockSiteOf } from '../refold/jira-connection-state.js';
import { ensureJiraWebhook, type JiraWebhookView } from '../refold/jira-webhook.js';
import { log, param, PARAMS } from './env.js';
import type { RliCore } from './types.js';

/**
 * The linked account's Jira admin webhook (see refold/jira-webhook.ts), to the built-in webhook URL (the linked account id put in)
 * and the installation's optional "Jira webhook JQL", made with the installation's Jira admin email + API token on the Jira site (the connection's site, or "Jira site URL").
 * Runs when the app is installed and when the Jira page loads (light: only when it isn't recorded yet, or failed over an hour ago);
 * a first install usually has no Jira connection yet, so the first page load after connecting makes it. Never throws.
 */
/** Built in by `npm run build:rl-app` (rocketlane-app/.env, git-ignored); absent when run from source (tests, the dev route). */
declare const __JIRA_WEBHOOK_URL__: string | undefined;
const BUILT_IN_URL = typeof __JIRA_WEBHOOK_URL__ === 'string' ? __JIRA_WEBHOOK_URL__ : '';

export async function ensureWebhookFor(r: RliCore, env: RefoldEnv, o: { light?: boolean; site?: string | null } = {}): Promise<JiraWebhookView> {
  const base: JiraWebhookView = { status: 'off', url: null, jql: null, id: null, error: null };
  // Built in; the jiraWebhookUrl parameter (not shown at install) only overrides it, for tests.
  const urlTemplate = param(r, PARAMS.jiraWebhookUrl) || BUILT_IN_URL;
  if (!urlTemplate) return base;
  const email = param(r, PARAMS.jiraAdminEmail), apiToken = param(r, PARAMS.jiraAdminApiToken);
  if (!email || !apiToken) return { ...base, status: 'needs_admin' };
  try {
    let siteUrl = param(r, PARAMS.jiraSiteUrl);
    if (!siteUrl) {
      let host = o.site ?? null;
      if (host === null) {
        const client = env.client();
        const s = env.settings;
        const c = client ? await deriveJiraConnection(s, client, async (a) => (s.mode === 'mock' ? mockSiteOf(a.site_name) : liveSiteOf(client, s, a.connection_id))) : null;
        if (!c || c.status !== 'connected') return { ...base, status: 'not_connected' };
        host = c.site;
      }
      if (!host || host === 'unknown.atlassian.net') return { ...base, status: 'failed', error: 'The Jira site could not be found from the connection: set "Jira site URL" in the app\'s settings' };
      siteUrl = /^https?:\/\//.test(host) ? host : `https://${host}`;
    }
    return await ensureJiraWebhook({
      store: env.store, linkedAccountId: env.settings.linkedAccountId, urlTemplate, jql: param(r, PARAMS.jiraWebhookJql) || null,
      admin: { siteUrl, email, apiToken }, light: o.light, log: (m) => log(r, m),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log(r, `Jira webhook: ${msg}`);
    return { ...base, status: 'failed', error: msg };
  }
}
