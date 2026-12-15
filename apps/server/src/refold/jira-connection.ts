import { eq } from 'drizzle-orm';
import { nextId, schema, type DB } from '../db/client.js';
import { LiveRefoldClient } from './client.js';
import { RefoldError } from './errors.js';
import { cached, clearJiraCaches, JIRA_SLUG } from './jira-actions.js';
import { MockRefold } from './mock.js';
import { loadSettingsDb } from './settings.js';
import type { RefoldBackend, RefoldSettings } from './types.js';

/** The Refold Jira connection (the connection of the linked account), and how it is reflected in `jira_connections`. */
export interface RefoldJiraConnection {
  connectionId: string | null;
  site: string;
  identifier: string;
  profileName: string | null;
  status: 'connected' | 'token_error';
  connectedAt: number;
}

export function refoldClient(s: RefoldSettings, db: DB): RefoldBackend | null {
  if (s.mode === 'mock') return new MockRefold({ db });
  if (!s.apiKey) return null;
  return new LiveRefoldClient({ baseUrl: s.baseUrl, apiKey: s.apiKey });
}

const siteOf = (name: string | undefined) => (name ? (name.includes('.') ? name : `${name}.atlassian.net`) : 'jira-mock.atlassian.net');

/**
 * The linked account's Jira connection, or null when it has none. Mock: `<site_name>.atlassian.net` as captured at connect.
 * Live: the site comes from the get_instance_info action (cached 10 min); Refold's application list is cached 10 s.
 * Throws RefoldError when Refold can't be asked.
 */
export async function refoldJiraConnection(db: DB, settings?: RefoldSettings): Promise<RefoldJiraConnection | null> {
  const s = settings ?? (await loadSettingsDb(db));
  const client = refoldClient(s, db);
  if (!client) return null;
  const load = async () => {
    const app = await client.getApplication(s.linkedAccountId, JIRA_SLUG);
    const accounts = app.connected_accounts ?? [];
    // The project config's chosen Jira connection wins when it is set (and still exists).
    let chosen: string | null = null;
    try {
      const { lookupProject, getConfigOrNull } = await import('./project.js');
      const project = await lookupProject(s, client);
      chosen = (await getConfigOrNull(client, s.linkedAccountId, project._id, s.linkedAccountId))?.connections?.[JIRA_SLUG] ?? null;
    } catch { /* no project / not reachable: fall back to the first active connection */ }
    const a = (chosen ? accounts.find((c) => c.connection_id === chosen) : undefined) ?? accounts.find((c) => (c.status ?? 'active') === 'active') ?? accounts[0];
    if (!a) return null;
    let site: string;
    if (s.mode === 'mock') site = siteOf(a.site_name);
    else {
      const { RefoldJiraBackend } = await import('./jira-backend.js');
      site = await (await RefoldJiraBackend.create(db, s, client)).siteUrl();
    }
    const t = a.connectedAt ? Date.parse(a.connectedAt) : NaN;
    return {
      connectionId: a.connection_id ?? null, site, identifier: a.identifier ?? '', profileName: a.auth_profile_name ?? null,
      status: (a.status ?? 'active') === 'active' ? 'connected' : 'token_error', connectedAt: Number.isNaN(t) ? Date.now() : t,
    } as RefoldJiraConnection;
  };
  return s.mode === 'mock' ? load() : cached(`${s.baseUrl}|${s.linkedAccountId}|conn-state`, 10_000, load);
}

/**
 * Brings the (single) `jira_connections` row in line with Refold:
 *  - Refold has a Jira connection: the row becomes it (provider 'refold', site, identifier, status). Mappings and links stay (same row id).
 *  - Refold has none: a row that came from Refold becomes 'disconnected'. A row from the fake's own connect flow is left alone (mock mode).
 * Failures to reach Refold leave the row as it is.
 */
export async function syncJiraConnectionRow(db: DB): Promise<void> {
  let rc: RefoldJiraConnection | null;
  try { rc = await refoldJiraConnection(db); } catch (e) {
    if (e instanceof RefoldError) return;
    throw e;
  }
  const row = (await db.select().from(schema.jiraConnections))[0];
  if (rc) {
    const values = { provider: 'refold', site: rc.site, accountEmail: rc.identifier || 'jira@refold', status: rc.status };
    if (!row) {
      await db.insert(schema.jiraConnections).values({ id: await nextId(db), ...values, setup: null, lastSuccessAt: Date.now(), connectedAt: rc.connectedAt });
    } else if (row.provider !== 'refold' || row.site !== values.site || row.accountEmail !== values.accountEmail || row.status !== values.status) {
      await db.update(schema.jiraConnections).set({ ...values, ...(row.provider !== 'refold' || row.status === 'disconnected' ? { connectedAt: rc.connectedAt } : {}) })
        .where(eq(schema.jiraConnections.id, row.id));
    }
  } else if (row?.provider === 'refold' && row.status !== 'disconnected') {
    await db.update(schema.jiraConnections).set({ status: 'disconnected' }).where(eq(schema.jiraConnections.id, row.id));
  }
}

/** Called after a Jira connection changed in Refold (connect finished, deleted). */
export async function onJiraConnectionChanged(db: DB): Promise<void> {
  clearJiraCaches();
  await syncJiraConnectionRow(db).catch(() => undefined);
}
