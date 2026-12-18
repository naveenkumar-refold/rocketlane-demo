import { cached, JIRA_SLUG, JiraActions } from './jira-actions.js';
import { getConfigOrNull, lookupProject } from './project.js';
import type { ConnectedAccount, RefoldBackend, RefoldSettings } from './types.js';

/** The Refold Jira connection (the connection of the linked account). No database here: shared by the Fastify app and the Rocketlane app. */
export interface RefoldJiraConnection {
  connectionId: string | null;
  site: string;
  identifier: string;
  profileName: string | null;
  status: 'connected' | 'token_error';
  connectedAt: number;
}

/** Mock: `<site_name>.atlassian.net` as captured at connect. */
export const mockSiteOf = (name: string | undefined) => (name ? (name.includes('.') ? name : `${name}.atlassian.net`) : 'jira-mock.atlassian.net');

/** Live: the host of the Jira site, from the get_instance_info action (cached 10 min). */
export async function liveSiteOf(client: RefoldBackend, s: RefoldSettings, connectionId: string | undefined): Promise<string> {
  return cached(`${s.baseUrl}|${s.linkedAccountId}|site|${connectionId ?? ''}`, 10 * 60_000, async () => {
    try {
      const r = await new JiraActions(client, s.linkedAccountId, connectionId).instanceInfo();
      return String(r.data?.baseUrl ?? '').replace(/^https?:\/\//, '').replace(/\/+$/, '') || 'unknown.atlassian.net';
    } catch { return 'unknown.atlassian.net'; }
  });
}

/**
 * The linked account's Jira connection, or null when it has none: the project config's chosen Jira connection when it is set (and
 * still exists), else the first active one, else the first. `siteOf` names the site of the chosen connection.
 * Throws RefoldError when Refold can't be asked.
 */
export async function deriveJiraConnection(s: RefoldSettings, client: RefoldBackend, siteOf: (a: ConnectedAccount) => Promise<string>): Promise<RefoldJiraConnection | null> {
  const app = await client.getApplication(s.linkedAccountId, JIRA_SLUG);
  const accounts = app.connected_accounts ?? [];
  let chosen: string | null = null;
  try {
    const project = await lookupProject(s, client);
    chosen = (await getConfigOrNull(client, s.linkedAccountId, project._id, s.linkedAccountId))?.connections?.[JIRA_SLUG] ?? null;
  } catch { /* no project / not reachable: fall back to the first active connection */ }
  const a = (chosen ? accounts.find((c) => c.connection_id === chosen) : undefined) ?? accounts.find((c) => (c.status ?? 'active') === 'active') ?? accounts[0];
  if (!a) return null;
  const site = await siteOf(a);
  const t = a.connectedAt ? Date.parse(a.connectedAt) : NaN;
  return {
    connectionId: a.connection_id ?? null, site, identifier: a.identifier ?? '', profileName: a.auth_profile_name ?? null,
    status: (a.status ?? 'active') === 'active' ? 'connected' : 'token_error', connectedAt: Number.isNaN(t) ? Date.now() : t,
  };
}
