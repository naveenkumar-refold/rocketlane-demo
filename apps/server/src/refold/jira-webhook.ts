import type { RefoldStore } from './env.js';

/**
 * The linked account's Jira webhook: a Jira **admin webhook** (Jira settings → System → Webhooks), made with Jira's webhook REST API
 * (POST / GET / PUT /rest/webhooks/1.0/webhook). Refold's OAuth Jira connection can't call that API (Jira answers 401 "scope does
 * not match"): it needs a Jira administrator's own credentials, so these calls go straight to the Jira site with the installation's
 * Jira admin email + API token (basic auth). Everything else stays on the Refold connection.
 *
 * - URL: the installation's template, with the linked account id put in (see webhookUrl).
 * - Events: every admin webhook event of Jira Cloud (JIRA_WEBHOOK_EVENTS).
 * - Scope: the installation's JQL; none = every issue in every space.
 * - Admin webhooks don't expire. One per linked account: a webhook Jira already has with the same URL is adopted (also one made by
 *   hand in Jira's settings), so nothing is doubled; a changed URL, JQL or event list updates that webhook in place (PUT).
 * - The record (kv `jira.jira-webhook`) remembers the webhook id; the API token is never stored there, returned or logged.
 */
export const JIRA_WEBHOOK_KEY = 'jira-webhook';
export const WEBHOOK_API = '/rest/webhooks/1.0/webhook';

/**
 * Jira Cloud's admin webhook events (developer.atlassian.com/cloud/jira/platform/webhooks), without the Connect-only ones. Jira Cloud
 * refuses option_attachments_changed; any other event a site refuses is dropped at runtime (see withEvents) and recorded.
 */
export const JIRA_WEBHOOK_EVENTS = [
  'jira:issue_created', 'jira:issue_updated', 'jira:issue_deleted',
  'comment_created', 'comment_updated', 'comment_deleted',
  'worklog_created', 'worklog_updated', 'worklog_deleted',
  'attachment_created', 'attachment_deleted',
  'issuelink_created', 'issuelink_deleted',
  'issue_property_set', 'issue_property_deleted',
  'project_created', 'project_updated', 'project_deleted', 'project_soft_deleted', 'project_restored_deleted', 'project_archived', 'project_restored_archived',
  'jira:version_released', 'jira:version_unreleased', 'jira:version_created', 'jira:version_moved', 'jira:version_updated', 'jira:version_deleted',
  'user_created', 'user_updated', 'user_deleted',
  'option_voting_changed', 'option_watching_changed', 'option_unassigned_issues_changed', 'option_subtasks_changed',
  'option_issuelinks_changed', 'option_timetracking_changed',
  'sprint_created', 'sprint_updated', 'sprint_deleted', 'sprint_started', 'sprint_closed',
  'board_created', 'board_updated', 'board_deleted', 'board_configuration_changed',
  'issuetype_created', 'issuetype_updated', 'issuetype_deleted',
  'filter_created', 'filter_updated', 'filter_deleted',
] as const;

/** After a failure, a page load waits this long before trying again (install always tries). */
export const RETRY_AFTER_MS = 60 * 60_000;

/** Bumped when a fix may make a recorded failure go away: an older record's failure is retried at once. */
export const RECORD_V = 3;

export interface JiraWebhookRecord {
  v?: number;
  linkedAccountId: string;
  url: string;
  jql: string;
  /** Jira's id of the webhook (the last segment of its `self`). */
  id: number | null;
  registeredAt: string | null;
  /** Events this Jira site refused ("Invalid event name"): left out. */
  skipped?: string[];
  /** The last attempt's error, or null when it worked. */
  error: string | null;
  triedAt: string;
}

export interface JiraWebhookView {
  /** off: no webhook URL set; not_connected: Jira isn't connected yet; needs_admin: no Jira admin email / API token set. */
  status: 'off' | 'not_connected' | 'needs_admin' | 'active' | 'failed';
  url: string | null;
  jql: string | null;
  id: number | null;
  error: string | null;
  /** Events this Jira site refused, so the webhook goes without them. */
  skipped?: string[];
}

const PLACEHOLDERS = [/\{linkedAccountId\}/g, /\{linked_account_id\}/g, /YOUR-LINKED-ACCOUNT-ID/g];

/** The webhook URL for a linked account: `{linkedAccountId}` (or YOUR-LINKED-ACCOUNT-ID) replaced by it; null when not set or not https. */
export function webhookUrl(template: string | null | undefined, linkedAccountId: string): string | null {
  const t = (template ?? '').trim();
  if (!t) return null;
  const url = PLACEHOLDERS.reduce((u, p) => u.replace(p, encodeURIComponent(linkedAccountId)), t);
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
}

/** A Jira admin's credentials and the site they work on. */
export interface JiraAdmin { siteUrl: string; email: string; apiToken: string; fetch?: typeof fetch }

interface AdminHook { self?: string; name?: string; url?: string; events?: unknown; filters?: Record<string, unknown>; enabled?: boolean }

const idOf = (h: AdminHook): number | null => { const m = /\/(\d+)\/?$/.exec(String(h.self ?? '')); return m ? Number(m[1]) : null; };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Calls the Jira site's webhook API as the admin. Errors say what Jira answered, never the credentials. */
async function adminCall<T>(a: JiraAdmin, method: string, path: string, body?: unknown): Promise<T> {
  const f = a.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(a.siteUrl.replace(/\/+$/, '') + path, {
      method,
      headers: { accept: 'application/json', authorization: `Basic ${Buffer.from(`${a.email}:${a.apiToken}`).toString('base64')}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new Error(`Jira could not be reached at ${a.siteUrl}: ${errText(e)}`);
  }
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (res.status === 401) throw new Error('Jira refused the Jira admin email and API token (check both in the app\'s settings)');
  if (res.status === 403) throw new Error('The Jira admin user needs the Jira Administrators permission to manage webhooks');
  if (!res.ok) {
    const d = data as { errorMessages?: unknown; errors?: unknown; message?: unknown } | null;
    const msgs = Array.isArray((d as { messages?: unknown })?.messages) ? ((d as { messages: unknown[] }).messages).map((m) => (m && typeof m === 'object' ? String((m as { key?: unknown; message?: unknown }).message ?? (m as { key?: unknown }).key ?? '') : String(m))) : [];
    const known = [...msgs, ...(Array.isArray(d?.errorMessages) ? d!.errorMessages.map(String) : []), ...(d?.errors && typeof d.errors === 'object' ? Object.values(d.errors).map(String) : []), typeof d?.message === 'string' ? d.message : '']
      .filter(Boolean).join('; ');
    // Otherwise Jira's answer as it came (it never holds the credentials), so the reason is on the screen.
    const why = known || (typeof data === 'string' ? data : data ? JSON.stringify(data) : '').replace(/\s+/g, ' ').trim();
    throw new Error(`Jira answered ${res.status} to ${method} ${path}${why ? `: ${why.slice(0, 300)}` : ' with no reason'}`);
  }
  return data as T;
}

const sameEvents = (a: unknown, events: readonly string[]) => Array.isArray(a) && a.length === events.length && events.every((e) => a.includes(e));
const INVALID_EVENT = /Invalid event name '([^']+)'/;

/**
 * Sends the webhook with `events`; when Jira names an event it doesn't know ("Invalid event name 'x'", one per answer), sends it again
 * without that one, up to 10 times. Returns Jira's answer and the events left out.
 */
async function withEvents(events: string[], send: (events: string[]) => Promise<AdminHook>): Promise<{ hook: AdminHook; skipped: string[] }> {
  const skipped: string[] = [];
  let left = [...events];
  for (let i = 0; ; i++) {
    try { return { hook: await send(left), skipped }; } catch (e) {
      const bad = INVALID_EVENT.exec(e instanceof Error ? e.message : '')?.[1];
      if (!bad || !left.includes(bad) || i >= 10 || left.length <= 1) throw e;
      skipped.push(bad);
      left = left.filter((x) => x !== bad);
    }
  }
}
const jqlOf = (h: AdminHook) => String(h.filters?.['issue-related-events-section'] ?? '').trim();

export interface EnsureOptions {
  store: RefoldStore;
  linkedAccountId: string;
  urlTemplate: string | null;
  /** The installation's JQL; empty: every issue in every space. */
  jql?: string | null;
  admin: JiraAdmin;
  /** A page load: nothing to do when the record says it's there (or failed within RETRY_AFTER_MS). */
  light?: boolean;
  now?: () => number;
  log?: (m: string) => void;
}

/**
 * Makes sure the linked account's admin webhook exists: adopts one Jira has with the same URL (or the one recorded), updates it when
 * its URL, JQL or events differ, else creates it. Never throws: the result says what happened, and the record keeps the last error.
 */
export async function ensureJiraWebhook(o: EnsureOptions): Promise<JiraWebhookView> {
  const now = o.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();
  const url = webhookUrl(o.urlTemplate, o.linkedAccountId);
  if (!url) return { status: 'off', url: null, jql: null, id: null, error: null };
  const jql = (o.jql ?? '').trim();
  const prev = await o.store.get<JiraWebhookRecord>(JIRA_WEBHOOK_KEY).catch(() => null);
  const mine = prev && prev.linkedAccountId === o.linkedAccountId ? prev : null;
  if (o.light && mine && mine.url === url && mine.jql === jql) {
    if (!mine.error && mine.id != null) return view(mine);
    if (mine.error && mine.v === RECORD_V && now() - Date.parse(mine.triedAt) < RETRY_AFTER_MS) return view(mine);
  }

  const save = async (rec: JiraWebhookRecord) => { await o.store.set(JIRA_WEBHOOK_KEY, rec).catch(() => undefined); return view(rec); };
  // Events this site refused before are left out from the start.
  const known = (mine?.skipped ?? []);
  const events = JIRA_WEBHOOK_EVENTS.filter((e) => !known.includes(e));
  const body = (ev: string[]) => ({
    name: `Rocketlane sync (${o.linkedAccountId})`,
    description: 'Created by the Rocketlane Jira app: sends Jira changes to the Refold sync workflow.',
    url, events: ev, excludeBody: false,
    ...(jql ? { filters: { 'issue-related-events-section': jql } } : {}),
  });
  let skipped = [...known];
  try {
    const hooks = await adminCall<AdminHook[]>(o.admin, 'GET', WEBHOOK_API);
    const list = Array.isArray(hooks) ? hooks : [];
    // The recorded one, else one with this URL (made by hand, or by an earlier install).
    const found = list.find((h) => mine?.id != null && idOf(h) === mine.id) ?? list.find((h) => h.url === url);
    let hook: AdminHook;
    let what: string;
    if (found && idOf(found) != null) {
      const upToDate = found.url === url && jqlOf(found) === jql && sameEvents(found.events, events);
      // Only the documented fields (name, description, url, events, filters, excludeBody): Jira refuses others with 400.
      if (upToDate) hook = found;
      else {
        const r = await withEvents(events, (ev) => adminCall<AdminHook>(o.admin, 'PUT', `${WEBHOOK_API}/${idOf(found)}`, body(ev)));
        hook = r.hook; skipped = [...known, ...r.skipped];
      }
      what = upToDate ? 'found in Jira' : 'updated';
    } else {
      const r = await withEvents(events, (ev) => adminCall<AdminHook>(o.admin, 'POST', WEBHOOK_API, body(ev)));
      hook = r.hook; skipped = [...known, ...r.skipped];
      what = 'created';
    }
    if (skipped.length > known.length) o.log?.(`Jira refused the events ${skipped.slice(known.length).join(', ')}: the webhook goes without them`);
    const id = idOf(hook) ?? (found ? idOf(found) : null);
    if (id == null) throw new Error('Jira did not say which webhook it saved');
    o.log?.(`Jira webhook ${id} ${what} for ${o.linkedAccountId}`);
    return save({ v: RECORD_V, linkedAccountId: o.linkedAccountId, url, jql, id, registeredAt: mine?.id === id && mine.registeredAt ? mine.registeredAt : iso(), skipped, error: null, triedAt: iso() });
  } catch (e) {
    o.log?.(`Jira webhook for ${o.linkedAccountId} failed: ${errText(e)}`);
    return save({ v: RECORD_V, linkedAccountId: o.linkedAccountId, url, jql, id: mine?.id ?? null, registeredAt: mine?.registeredAt ?? null, skipped: mine?.skipped ?? [], error: errText(e), triedAt: iso() });
  }
}

const view = (r: JiraWebhookRecord): JiraWebhookView => ({ status: r.error ? 'failed' : 'active', url: r.url, jql: r.jql || null, id: r.id, error: r.error, ...(r.skipped?.length ? { skipped: r.skipped } : {}) });
