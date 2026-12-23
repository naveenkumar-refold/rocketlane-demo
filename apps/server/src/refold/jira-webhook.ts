import { JiraActions } from './jira-actions.js';
import type { RefoldStore } from './env.js';
import type { RefoldBackend } from './types.js';

/**
 * The Jira webhook of a linked account: Jira's dynamic webhook API (POST /rest/api/3/webhook), called through the Refold Jira
 * connection with the `httprequest` action, so Jira tells Refold's sync workflow about every change.
 *
 * - URL: the installation's template, with the linked account id put in (see webhookUrl).
 * - Events: every event Jira allows for a dynamic webhook (JIRA_WEBHOOK_EVENTS).
 * - Scope (jqlFilter, required by Jira): the installation's JQL, or else every Jira space the connection sees
 *   (`project IN (...)`); when that set of spaces changes, the webhook is registered again and the old one deleted.
 * - Jira expires dynamic webhooks after 30 days: ensureJiraWebhook refreshes them (PUT /rest/api/3/webhook/refresh); the app's
 *   scheduled action runs it daily.
 * - One per linked account and URL: the record (kv `jira.jira-webhook`) holds the webhook ids; a webhook already in Jira with the
 *   same scope and events is adopted, so a reinstall doesn't add a second one.
 */
export const JIRA_WEBHOOK_KEY = 'jira-webhook';

/** Jira's "Supported events" for dynamic webhooks (developer.atlassian.com/cloud/jira/platform/webhooks). */
export const JIRA_WEBHOOK_EVENTS = [
  'jira:issue_created', 'jira:issue_updated', 'jira:issue_deleted',
  'comment_created', 'comment_updated', 'comment_deleted',
  'issue_property_set', 'issue_property_deleted',
  'sprint_created', 'sprint_updated', 'sprint_closed', 'sprint_deleted', 'sprint_started',
  'jira:version_released', 'jira:version_unreleased', 'jira:version_created', 'jira:version_moved', 'jira:version_updated', 'jira:version_merged', 'jira:version_deleted',
] as const;

/** Refresh when the webhook expires within this long (the daily run keeps it far from expiring). */
const REFRESH_WITHIN_MS = 25 * 24 * 3600_000;
/** After a failure, wait this long before trying again from a page load (the daily run always tries). */
export const RETRY_AFTER_MS = 60 * 60_000;

export interface JiraWebhookRecord {
  linkedAccountId: string;
  url: string;
  jql: string;
  ids: number[];
  registeredAt: string | null;
  refreshedAt: string | null;
  expiresAt: string | null;
  /** The last attempt's error, or null when it worked. */
  error: string | null;
  triedAt: string;
}

export interface JiraWebhookView {
  status: 'off' | 'not_connected' | 'active' | 'failed';
  url: string | null;
  jql: string | null;
  ids: number[];
  expiresAt: string | null;
  error: string | null;
}

const PLACEHOLDERS = [/\{linkedAccountId\}/g, /\{linked_account_id\}/g, /YOUR-LINKED-ACCOUNT-ID/g];

/** The webhook URL for a linked account: `{linkedAccountId}` (or YOUR-LINKED-ACCOUNT-ID) replaced by it; null when not set or not https. */
export function webhookUrl(template: string | null | undefined, linkedAccountId: string): string | null {
  const t = (template ?? '').trim();
  if (!t) return null;
  const url = PLACEHOLDERS.reduce((u, p) => u.replace(p, encodeURIComponent(linkedAccountId)), t);
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
}

export interface EnsureOptions {
  client: RefoldBackend;
  store: RefoldStore;
  linkedAccountId: string;
  /** The Jira connection to use (null: the account's default one). */
  connectionId: string | null;
  urlTemplate: string | null;
  /** The installation's JQL; empty: every Jira space the connection sees. */
  jql?: string | null;
  /** A page load: don't retry a recent failure, don't refresh (the daily run does). */
  light?: boolean;
  now?: () => number;
  log?: (m: string) => void;
}

const quote = (k: string) => (/^[A-Z][A-Z0-9_]*$/.test(k) ? k : `"${k.replace(/"/g, '\\"')}"`);
const sameEvents = (a: unknown) => Array.isArray(a) && a.length === JIRA_WEBHOOK_EVENTS.length && JIRA_WEBHOOK_EVENTS.every((e) => a.includes(e));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** The webhook's scope: the installation's JQL, else every space the connection sees. */
async function scopeJql(jira: JiraActions, jql: string | null | undefined): Promise<string> {
  if (jql && jql.trim()) return jql.trim();
  const r = await jira.listProjects();
  const keys = ((r.data as { values?: Array<{ key?: unknown }> })?.values ?? []).map((p) => String(p.key ?? '')).filter(Boolean).sort();
  if (!keys.length) throw new Error('The Jira connection sees no Jira spaces to send events from');
  return `project IN (${keys.map(quote).join(', ')})`;
}

/** Registers one webhook; its id, or Jira's reason for refusing it. */
async function register(jira: JiraActions, url: string, jql: string): Promise<number> {
  const r = await jira.run('httprequest', { method: 'POST', url_path: '/rest/api/3/webhook', body: { url, webhooks: [{ events: [...JIRA_WEBHOOK_EVENTS], jqlFilter: jql }] } });
  const d = r.data as { webhookRegistrationResult?: unknown } | unknown[];
  const results = (Array.isArray(d) ? d : (d as { webhookRegistrationResult?: unknown[] })?.webhookRegistrationResult ?? []) as Array<{ createdWebhookId?: unknown; errors?: unknown }>;
  const first = results[0];
  if (first && first.createdWebhookId != null) return Number(first.createdWebhookId);
  const why = Array.isArray(first?.errors) ? first!.errors.map(String).join('; ') : 'no webhook id in the answer';
  throw new Error(`Jira did not register the webhook: ${why}`);
}

/** The app's webhooks Jira knows (GET /rest/api/3/webhook lists the calling app's own). */
async function listWebhooks(jira: JiraActions): Promise<Array<{ id: number; jqlFilter?: string; events?: unknown; expirationDate?: string }>> {
  const r = await jira.run('httprequest', { method: 'GET', url_path: '/rest/api/3/webhook', query_string: { maxResults: '100' } });
  const values = (r.data as { values?: unknown[] })?.values ?? [];
  return values.map((v) => v as { id: number; jqlFilter?: string; events?: unknown; expirationDate?: string }).filter((v) => v && v.id != null);
}

/**
 * Makes sure the linked account has its Jira webhook: registers it when missing (or when its URL or scope changed), else refreshes it
 * when it expires within REFRESH_WITHIN_MS. Never throws: the result says what happened, and the record keeps the last error.
 */
export async function ensureJiraWebhook(o: EnsureOptions): Promise<JiraWebhookView> {
  const now = o.now ?? Date.now;
  const iso = (t = now()) => new Date(t).toISOString();
  const url = webhookUrl(o.urlTemplate, o.linkedAccountId);
  if (!url) return { status: 'off', url: null, jql: null, ids: [], expiresAt: null, error: null };
  const prev = await o.store.get<JiraWebhookRecord>(JIRA_WEBHOOK_KEY).catch(() => null);
  const mine = prev && prev.linkedAccountId === o.linkedAccountId && prev.url === url ? prev : null;
  // Registered for this account with another URL (the template changed): replaced, never adopted (Jira's list doesn't show URLs).
  const stale = prev && prev.linkedAccountId === o.linkedAccountId && prev.url !== url && Array.isArray(prev.ids) ? prev.ids : [];
  if (o.light && mine) {
    const recentFailure = mine.error && now() - Date.parse(mine.triedAt) < RETRY_AFTER_MS;
    if (recentFailure || (!mine.error && mine.ids.length)) return view(mine);
  }

  const jira = new JiraActions(o.client, o.linkedAccountId, o.connectionId ?? undefined);
  const save = async (rec: JiraWebhookRecord) => { await o.store.set(JIRA_WEBHOOK_KEY, rec).catch(() => undefined); return view(rec); };
  let jql = mine?.jql ?? '';
  try {
    jql = await scopeJql(jira, o.jql);
    const expiring = !mine?.expiresAt || Date.parse(mine.expiresAt) - now() < REFRESH_WITHIN_MS;
    if (mine && !mine.error && mine.ids.length && mine.jql === jql) {
      if (o.light || !expiring) return view(mine);
      // Still the same webhook: extend it by another 30 days.
      const r = await jira.run('httprequest', { method: 'PUT', url_path: '/rest/api/3/webhook/refresh', body: { webhookIds: mine.ids } });
      const exp = (r.data as { expirationDate?: unknown })?.expirationDate;
      o.log?.(`Jira webhook ${mine.ids.join(', ')} refreshed`);
      return save({ ...mine, refreshedAt: iso(), expiresAt: exp != null ? toIso(exp) : iso(now() + 30 * 24 * 3600_000), triedAt: iso() });
    }

    // Adopt a webhook Jira already has for this scope and these events (a reinstall, or a record lost), else register one.
    const existing = (await listWebhooks(jira)).find((w) => w.jqlFilter === jql && sameEvents(w.events) && !stale.includes(Number(w.id)));
    const id = existing ? Number(existing.id) : await register(jira, url, jql);
    // The old one (another scope or URL) is no longer needed.
    const old = [...(mine?.ids ?? []), ...stale].filter((x) => x !== id);
    if (old.length) {
      await jira.run('httprequest', { method: 'DELETE', url_path: '/rest/api/3/webhook', body: { webhookIds: old } })
        .catch((e) => o.log?.(`Could not delete the old Jira webhook ${old.join(', ')}: ${errText(e)}`));
    }
    o.log?.(`Jira webhook ${id} ${existing ? 'found in Jira' : 'registered'} for ${o.linkedAccountId}: ${jql}`);
    return save({
      linkedAccountId: o.linkedAccountId, url, jql, ids: [id], registeredAt: iso(), refreshedAt: null,
      expiresAt: existing?.expirationDate ? toIso(existing.expirationDate) : iso(now() + 30 * 24 * 3600_000), error: null, triedAt: iso(),
    });
  } catch (e) {
    o.log?.(`Jira webhook for ${o.linkedAccountId} failed: ${errText(e)}`);
    return save({
      linkedAccountId: o.linkedAccountId, url, jql, ids: mine?.ids ?? [], registeredAt: mine?.registeredAt ?? null, refreshedAt: mine?.refreshedAt ?? null,
      expiresAt: mine?.expiresAt ?? null, error: errText(e), triedAt: iso(),
    });
  }
}

const toIso = (x: unknown) => { const t = typeof x === 'number' ? x : Date.parse(String(x)); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const view = (r: JiraWebhookRecord): JiraWebhookView => ({
  status: r.error ? 'failed' : 'active', url: r.url, jql: r.jql || null, ids: r.ids, expiresAt: r.expiresAt, error: r.error,
});
