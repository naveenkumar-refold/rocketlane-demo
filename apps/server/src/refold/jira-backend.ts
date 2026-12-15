import { eq } from 'drizzle-orm';
import type { JiraField, JiraStatus, JiraWorkItemSummary, SpaceHierarchy, WorkType } from '@rl/shared';
import { schema, type DB } from '../db/client.js';
import { badRequest } from '../lib/errors.js';
import type { JiraBackend, JiraUser, SpaceInfo } from '../integrations/fake-jira/backend.js';
import { JiraRejected, NoTransitionPath, appendChangelog, type ChangeSource, type WorkItemInput, type WorkItemRow } from '../integrations/fake-jira/store.js';
import { LiveRefoldClient } from './client.js';
import { RefoldError } from './errors.js';
import { cached, JIRA_SLUG, JiraActionError, JiraActions } from './jira-actions.js';
import type { RefoldBackend, RefoldSettings } from './types.js';

/**
 * Jira through Refold actions (Refold live mode). The Jira REST payloads in `data` are mapped to the engine's shapes here.
 *
 * Local mirror: every work item this backend writes or reads is kept in `rj_work_items` (users in `rj_users`) so the inbound diff engine
 * can compare. Writes append a changelog row with source 'integration' (ignored by inbound, like the fake); the poller
 * (jira-poller.ts) appends source 'jira' rows for what changed in Jira. Metadata is cached for a minute (spaces, hierarchy, fields, statuses).
 */

const META_TTL = 60_000;
const SITE_TTL = 10 * 60_000;
const CONN_TTL = 30_000;
const DEFAULT_PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];
/** Not offered as mappable fields: the engine sets them itself or they have no meaning here. */
const HIDDEN_FIELDS = new Set(['project', 'issuetype', 'reporter', 'parent', 'attachment', 'issuelinks', 'timetracking', 'comment', 'worklog']);

type Json = any;

const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** Jira writes timestamps as 2026-12-10T10:00:00.000+0530. */
const parseTs = (s?: string | null): number | null => {
  if (!s) return null;
  const n = Date.parse(s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(n) ? null : n;
};
const toAdf = (t: string | null | undefined) => {
  const paras = String(t ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return paras.length ? { type: 'doc', version: 1, content: paras.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })) } : null;
};
const fromAdf = (d: Json): string | null => {
  if (d == null) return null;
  if (typeof d === 'string') return d;
  const walk = (n: Json): string => (n?.type === 'text' ? String(n.text ?? '') : Array.isArray(n?.content) ? n.content.map(walk).join(n.type === 'doc' ? '\n\n' : '') : n?.type === 'hardBreak' ? '\n' : '');
  return walk(d) || null;
};
const category = (key?: string): JiraStatus['category'] => (key === 'done' ? 'Done' : key === 'indeterminate' ? 'In Progress' : 'To Do');

function fieldType(f: Json): JiraField['type'] {
  const t = f.schema?.type, items = f.schema?.items, custom = String(f.schema?.custom ?? '');
  if (f.fieldId === 'description' || /textarea/.test(custom)) return 'text';
  switch (t) {
    case 'string': return /url/.test(custom) ? 'url' : 'string';
    case 'date': return 'date';
    case 'datetime': return 'datetime';
    case 'number': return 'number';
    case 'user': return 'user';
    case 'priority': return 'priority';
    case 'status': return 'status';
    case 'option': return /radio/.test(custom) ? 'radio' : 'option';
    case 'array': return f.fieldId === 'labels' || items === 'string' ? 'labels' : /checkbox/.test(custom) ? 'checkboxes' : 'multi-option';
    default: return 'string';
  }
}

export class RefoldJiraBackend implements JiraBackend {
  readonly kind = 'refold' as const;
  private actions: JiraActions;
  private scope: string;

  private constructor(private db: DB, private client: RefoldBackend, private accountId: string, connectionId: string | undefined, baseUrl: string) {
    this.actions = new JiraActions(client, accountId, connectionId);
    this.scope = `${baseUrl}|${accountId}|`;
  }

  /** Throws RefoldError(REFOLD_NOT_CONFIGURED) when live mode has no API key. */
  static async create(db: DB, s: RefoldSettings, client?: RefoldBackend): Promise<RefoldJiraBackend> {
    if (!s.apiKey) throw new RefoldError(401, 'REFOLD_NOT_CONFIGURED', 'Live mode needs a Refold Org API key.');
    const c = client ?? new LiveRefoldClient({ baseUrl: s.baseUrl, apiKey: s.apiKey });
    const connectionId = await cached(`${s.baseUrl}|${s.linkedAccountId}|conn`, CONN_TTL, async () => {
      try {
        const app = await c.getApplication(s.linkedAccountId, JIRA_SLUG);
        return (app.connected_accounts.find((a) => (a.status ?? 'active') === 'active') ?? app.connected_accounts[0])?.connection_id;
      } catch { return undefined; }
    });
    return new RefoldJiraBackend(db, c, s.linkedAccountId, connectionId, s.baseUrl);
  }

  // ---------------------------------------------------------------- site and spaces
  /** Host of the Jira site, from get_instance_info (serverInfo.baseUrl). */
  async siteUrl(): Promise<string> {
    return cached(`${this.scope}site`, SITE_TTL, async () => {
      try {
        const r = await this.actions.instanceInfo();
        return String(r.data?.baseUrl ?? '').replace(/^https?:\/\//, '').replace(/\/+$/, '') || 'unknown.atlassian.net';
      } catch { return 'unknown.atlassian.net'; }
    });
  }

  private async projects(): Promise<Array<SpaceInfo & { id: string }>> {
    return cached(`${this.scope}projects`, META_TTL, async () => {
      const r = await this.actions.listProjects();
      const site = await this.siteUrl();
      const values: Json[] = Array.isArray(r.data?.values) ? r.data.values : Array.isArray(r.data) ? r.data : [];
      return values.map((p) => ({
        id: String(p.id), key: String(p.key), name: String(p.name ?? p.key),
        kind: (p.style === 'next-gen' || p.simplified ? 'team-managed' : 'company-managed') as SpaceInfo['kind'], tier: 'Standard', siteUrl: site,
      }));
    });
  }
  async listSpaces(): Promise<SpaceInfo[]> { return (await this.projects()).map(({ id: _id, ...s }) => s); }
  async getSpace(key: string): Promise<SpaceInfo | undefined> { return (await this.listSpaces()).find((s) => s.key === key); }
  async requireSpace(key: string): Promise<SpaceInfo> {
    const s = await this.getSpace(key);
    if (!s) throw new JiraRejected('NOT_FOUND', `Space ${key} doesn't exist`);
    return s;
  }
  private async projectId(key: string): Promise<string> {
    const p = (await this.projects()).find((x) => x.key === key);
    if (!p) throw new JiraRejected('NOT_FOUND', `Space ${key} doesn't exist`);
    return p.id;
  }

  // ---------------------------------------------------------------- hierarchy, fields, statuses
  private async hierarchy(spaceKey: string): Promise<Array<{ level: number; types: Array<{ id: string; name: string }> }>> {
    return cached(`${this.scope}hier|${spaceKey}`, META_TTL, async () => {
      const r = await this.actions.getHierarchy(await this.projectId(spaceKey));
      const h: Json[] = Array.isArray(r.data?.hierarchy) ? r.data.hierarchy : [];
      return h.map((e) => ({ level: Number(e.level), types: (e.issueTypes ?? []).map((t: Json) => ({ id: String(t.id), name: String(t.name) })) }));
    });
  }
  async listWorkTypes(spaceKey: string): Promise<WorkType[]> {
    return (await this.hierarchy(spaceKey)).flatMap((e) => e.types.map((t) => ({ name: t.name, level: e.level })));
  }
  async getHierarchy(spaceKey: string): Promise<SpaceHierarchy> {
    const space = await this.requireSpace(spaceKey);
    const levels: Record<string, string[]> = {};
    for (const e of [...(await this.hierarchy(spaceKey))].sort((a, b) => b.level - a.level)) levels[String(e.level)] = e.types.map((t) => t.name);
    return { spaceKey, kind: space.kind, levels };
  }

  /** Fields of a work type on create, plus the read-only ones the engine maps (status, key, created, resolved). `startFieldId` = Jira's "Start date" custom field. */
  private async meta(spaceKey: string, workType: string): Promise<{ fields: JiraField[]; startFieldId?: string; parentRequired: boolean }> {
    return cached(`${this.scope}fields|${spaceKey}|${workType}`, META_TTL, async () => {
      const t = (await this.hierarchy(spaceKey)).flatMap((e) => e.types).find((x) => x.name === workType);
      if (!t) throw new JiraRejected('WORK_TYPE_MISSING', `${workType} isn't a work type in ${spaceKey} any more`, workType);
      const r = await this.actions.createMeta(spaceKey, t.id);
      const raw: Json[] = Array.isArray(r.data?.fields) ? r.data.fields : Array.isArray(r.data?.values) ? r.data.values : [];
      const out: JiraField[] = [];
      let startFieldId: string | undefined;
      let parentRequired = false;
      for (const f of raw) {
        const id = String(f.fieldId ?? f.key);
        if (id === 'parent') parentRequired = Boolean(f.required);
        if (HIDDEN_FIELDS.has(id)) continue;
        const isStart = /^start date$/i.test(String(f.name ?? ''));
        if (isStart) startFieldId = id;
        const options: string[] | undefined = Array.isArray(f.allowedValues) && f.allowedValues.length ? f.allowedValues.map((v: Json) => String(v.name ?? v.value ?? v.id)) : undefined;
        out.push({
          id: isStart ? 'startdate' : id, name: String(f.name ?? id), type: isStart ? 'date' : fieldType(f),
          requiredOnCreate: Boolean(f.required) && !f.hasDefaultValue, readOnly: false, ...(options ? { options } : {}),
        });
      }
      const have = new Set(out.map((f) => f.id));
      const extra: Array<[string, string, JiraField['type'], boolean]> = [['status', 'Status', 'status', false], ['key', 'Key', 'readonly', true], ['created', 'Created', 'readonly', true], ['resolved', 'Resolved', 'readonly', true]];
      for (const [id, name, type, readOnly] of extra) if (!have.has(id)) out.push({ id, name, type, requiredOnCreate: false, readOnly });
      return { fields: out, startFieldId, parentRequired };
    });
  }
  async listFields(spaceKey: string, workType: string): Promise<JiraField[]> { return (await this.meta(spaceKey, workType)).fields; }

  async listStatuses(spaceKey: string): Promise<JiraStatus[]> {
    return cached(`${this.scope}statuses|${spaceKey}`, META_TTL, async () => {
      const r = await this.actions.projectStatuses(spaceKey);
      const seen = new Map<string, JiraStatus>();
      for (const it of (Array.isArray(r.data) ? r.data : []) as Json[]) {
        for (const s of it.statuses ?? []) if (!seen.has(s.name)) seen.set(s.name, { name: String(s.name), category: category(s.statusCategory?.key) });
      }
      return [...seen.values()];
    });
  }

  private async priorityList(): Promise<Array<{ id: string; name: string }>> {
    return cached(`${this.scope}priorities`, 10 * 60_000, async () => {
      try {
        const r = await this.actions.priorities();
        return (Array.isArray(r.data) ? r.data : []).filter((p: Json) => p?.name).map((p: Json) => ({ id: String(p.id ?? ''), name: String(p.name) }));
      } catch (e) {
        if (e instanceof JiraActionError) return [];
        throw e;
      }
    });
  }
  async listPriorities(): Promise<string[]> {
    const l = await this.priorityList();
    return l.length ? l.map((p) => p.name) : DEFAULT_PRIORITIES;
  }
  /** Jira priority id for a name (create_issue takes priority_id; update_issue takes {id}). */
  private async priorityId(name: string): Promise<string> {
    const hit = (await this.priorityList()).find((p) => p.name === name);
    if (!hit?.id) throw new JiraRejected('REQUIRED_FIELD', `Priority "${name}" doesn't exist in Jira`, 'priority');
    return hit.id;
  }

  // ---------------------------------------------------------------- users
  async listUsers(): Promise<JiraUser[]> { return this.db.select().from(schema.rjUsers); }
  private async rememberUser(u: Json) {
    if (!u?.accountId) return;
    const row = { accountId: String(u.accountId), email: String(u.emailAddress ?? ''), displayName: String(u.displayName ?? u.accountId) };
    const cur = await this.db.query.rjUsers.findFirst({ where: eq(schema.rjUsers.accountId, row.accountId) });
    if (!cur) await this.db.insert(schema.rjUsers).values(row);
    else if (cur.email !== row.email && row.email) await this.db.update(schema.rjUsers).set(row).where(eq(schema.rjUsers.accountId, row.accountId));
  }
  /** Email -> Jira accountId through find_users. Unknown email: undefined (left unassigned, like the fake). */
  private async accountIdFor(email: string): Promise<string | undefined> {
    const known = (await this.listUsers()).find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (known) return known.accountId;
    const r = await this.actions.findUsers(email);
    const hit = (Array.isArray(r.data) ? r.data : []).find((u: Json) => String(u.emailAddress ?? '').toLowerCase() === email.toLowerCase()) ?? (Array.isArray(r.data) && r.data.length === 1 ? r.data[0] : undefined);
    if (!hit) return undefined;
    await this.rememberUser({ ...hit, emailAddress: hit.emailAddress ?? email });
    return String(hit.accountId);
  }
  private async resolveAssignee(p: WorkItemInput): Promise<string | null | undefined> {
    if (p.assigneeAccountId !== undefined) return p.assigneeAccountId;
    if (p.assigneeEmail === undefined) return undefined;
    if (p.assigneeEmail === null) return null;
    return (await this.accountIdFor(p.assigneeEmail)) ?? null;
  }

  // ---------------------------------------------------------------- work items and the mirror
  private async rowFromIssue(issue: Json): Promise<WorkItemRow> {
    const f = issue.fields ?? {};
    const key = String(issue.key);
    const spaceKey = String(f.project?.key ?? key.slice(0, key.lastIndexOf('-')));
    const type = String(f.issuetype?.name ?? 'Task');
    let startId: string | undefined;
    try { startId = (await this.meta(spaceKey, type)).startFieldId; } catch { /* metadata is optional here */ }
    await this.rememberUser(f.assignee);
    const custom: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f)) if (k.startsWith('customfield_') && k !== startId && v !== null && v !== undefined) custom[k] = v;
    const created = parseTs(f.created) ?? Date.now();
    return {
      key, spaceKey, type, summary: String(f.summary ?? ''), description: fromAdf(f.description), status: String(f.status?.name ?? ''),
      assigneeAccountId: f.assignee?.accountId ?? null, priority: f.priority?.name ?? null, labels: Array.isArray(f.labels) ? f.labels : [],
      dueDate: f.duedate ?? null, startDate: startId ? (f[startId] ?? null) : null, parentKey: f.parent?.key ?? null, fields: custom,
      created, updated: parseTs(f.updated) ?? created, resolved: parseTs(f.resolutiondate),
    };
  }

  /**
   * Writes the row into the mirror. Returns the changelog entries it produced.
   * `source` null = baseline: a first sighting is stored without a changelog row (an item only looked up, not polled).
   */
  async upsertMirror(next: WorkItemRow, source: ChangeSource | null): Promise<Record<string, { from: unknown; to: unknown }>> {
    const cur = await this.getCachedWorkItem(next.key);
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (!cur) {
      await this.db.insert(schema.rjWorkItems).values(next);
      if (source) { changes.created = { from: null, to: next.type }; await appendChangelog(this.db, next.key, changes, source, next.updated); }
      return changes;
    }
    const diff = (label: string, a: unknown, b: unknown) => { if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) changes[label] = { from: a ?? null, to: b ?? null }; };
    diff('summary', cur.summary, next.summary); diff('description', cur.description, next.description); diff('assignee', cur.assigneeAccountId, next.assigneeAccountId);
    diff('priority', cur.priority, next.priority); diff('labels', cur.labels, next.labels); diff('duedate', cur.dueDate, next.dueDate);
    diff('startdate', cur.startDate, next.startDate); diff('parent', cur.parentKey, next.parentKey); diff('status', cur.status, next.status);
    const a = (cur.fields ?? {}) as Record<string, unknown>, b = (next.fields ?? {}) as Record<string, unknown>;
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(k, a[k], b[k]);
    const { key: _k, ...set } = next;
    await this.db.update(schema.rjWorkItems).set(set).where(eq(schema.rjWorkItems.key, next.key));
    if (source && Object.keys(changes).length) await appendChangelog(this.db, next.key, changes, source, next.updated);
    return changes;
  }

  async getCachedWorkItem(key: string): Promise<WorkItemRow | undefined> {
    return this.db.query.rjWorkItems.findFirst({ where: eq(schema.rjWorkItems.key, key) });
  }

  /** get_issue, then the mirror is refreshed: a change made in Jira since the last poll becomes an inbound change (source 'jira'). */
  async getWorkItem(key: string): Promise<WorkItemRow | undefined> {
    let issue: Json;
    try { issue = (await this.actions.getIssue(key)).data; } catch (e) {
      if (e instanceof JiraActionError && e.status === 404) return undefined;
      throw e;
    }
    const known = await this.getCachedWorkItem(key);
    await this.upsertMirror(await this.rowFromIssue(issue), known ? 'jira' : null);
    return this.getCachedWorkItem(key);
  }

  async toSummary(row: WorkItemRow): Promise<JiraWorkItemSummary> {
    const user = row.assigneeAccountId ? await this.db.query.rjUsers.findFirst({ where: eq(schema.rjUsers.accountId, row.assigneeAccountId) }) : undefined;
    const parent = row.parentKey ? await this.getCachedWorkItem(row.parentKey) : undefined;
    return {
      key: row.key, summary: row.summary, type: row.type, status: row.status, assigneeEmail: user?.email || null, assigneeName: user?.displayName ?? null,
      parentKey: row.parentKey, parentSummary: parent?.summary ?? null, spaceKey: row.spaceKey, url: `https://${await this.siteUrl()}/browse/${row.key}`,
    };
  }

  async searchWorkItems(spaceKey: string, text: string, types?: string[], limit = 50): Promise<JiraWorkItemSummary[]> {
    await this.requireSpace(spaceKey);
    const needle = text.trim();
    const parts = [`project = ${q(spaceKey)}`];
    if (types?.length) parts.push(`issuetype in (${types.map(q).join(', ')})`);
    if (needle) parts.push(`(summary ~ ${q(needle)} OR key = ${q(needle.toUpperCase())})`);
    const r = await this.actions.search({ jql: `${parts.join(' AND ')} ORDER BY key ASC`, fields: ['summary', 'issuetype', 'status', 'assignee', 'parent', 'project'], maxResults: limit });
    const site = await this.siteUrl();
    const issues: Json[] = r.data?.issues ?? [];
    const hits = issues.map((i): JiraWorkItemSummary => ({
      key: i.key, summary: String(i.fields?.summary ?? ''), type: String(i.fields?.issuetype?.name ?? ''), status: String(i.fields?.status?.name ?? ''),
      assigneeEmail: i.fields?.assignee?.emailAddress || null, assigneeName: i.fields?.assignee?.displayName ?? null,
      parentKey: i.fields?.parent?.key ?? null, parentSummary: i.fields?.parent?.fields?.summary ?? null, spaceKey, url: `https://${site}/browse/${i.key}`,
    }));
    const exact = needle.toLowerCase();
    return hits.sort((a, b) => Number(b.key.toLowerCase() === exact) - Number(a.key.toLowerCase() === exact)).slice(0, limit);
  }

  // ---------------------------------------------------------------- writes
  async createWorkItem(spaceKey: string, type: string, input: WorkItemInput, source: ChangeSource = 'integration'): Promise<WorkItemRow> {
    await this.requireSpace(spaceKey);
    if (!(await this.listWorkTypes(spaceKey)).some((t) => t.name === type)) throw new JiraRejected('WORK_TYPE_MISSING', `${type} isn't a work type in ${spaceKey} any more`, type);
    const meta = await this.meta(spaceKey, type);
    const assignee = await this.resolveAssignee(input);
    const supplied: Record<string, unknown> = {
      summary: input.summary, description: input.description, assignee, duedate: input.dueDate, startdate: input.startDate, priority: input.priority,
      labels: input.labels, parent: input.parentKey, ...(input.fields ?? {}),
    };
    for (const f of meta.fields) {
      if (!f.requiredOnCreate) continue;
      const v = supplied[f.id];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) throw new JiraRejected('REQUIRED_FIELD', `"${f.name}" is a required field`, f.name);
    }
    const typeId = (await this.hierarchy(spaceKey)).flatMap((e) => e.types).find((x) => x.name === type)!.id;
    const body: Record<string, unknown> = { project_id: await this.projectId(spaceKey), issuetype_id: typeId, summary: input.summary ?? '' };
    const extra: Record<string, unknown> = {};   // additionalFields: everything create_issue has no parameter for
    if (input.description) body.description = toAdf(input.description);
    if (assignee) body.assignee_id = assignee;
    if (input.priority) body.priority_id = await this.priorityId(input.priority);
    if (input.labels?.length) body.labels = input.labels;
    if (input.parentKey) body.parent_key = input.parentKey;
    if (input.dueDate) extra.duedate = input.dueDate;
    if (input.startDate && meta.startFieldId) extra[meta.startFieldId] = input.startDate;
    for (const [k, v] of Object.entries(input.fields ?? {})) extra[k] = v;
    if (Object.keys(extra).length) body.additionalFields = extra;
    let key: string;
    try { key = String((await this.actions.createIssue(body)).data?.key); } catch (e) { throw this.rejected(e); }
    const row = await this.rowFromIssue((await this.actions.getIssue(key)).data);
    await this.upsertMirror(row, source);
    if (input.status && input.status !== row.status) {
      try { return await this.transitionWorkItem(key, input.status, source); } catch (e) { if (!(e instanceof NoTransitionPath)) throw e; }
    }
    return (await this.getCachedWorkItem(key))!;
  }

  async updateWorkItem(key: string, patch: Omit<WorkItemInput, 'status'>, source: ChangeSource = 'integration'): Promise<WorkItemRow> {
    const cur = (await this.getCachedWorkItem(key)) ?? (await this.getWorkItem(key));
    if (!cur) throw new JiraRejected('NOT_FOUND', `${key} doesn't exist`);
    const meta = await this.meta(cur.spaceKey, cur.type).catch(() => undefined);
    const fields: Record<string, unknown> = {};
    const body: Record<string, unknown> = {};
    const differs = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
    if (patch.summary !== undefined && differs(cur.summary, patch.summary)) body.summary = patch.summary;
    if (patch.labels !== undefined && differs(cur.labels, patch.labels)) body.labels = patch.labels;
    if (patch.description !== undefined && differs(cur.description, patch.description)) fields.description = toAdf(patch.description);
    const assignee = await this.resolveAssignee(patch);
    if (assignee !== undefined && differs(cur.assigneeAccountId, assignee)) fields.assignee = assignee ? { accountId: assignee } : null;
    if (patch.priority !== undefined && differs(cur.priority, patch.priority)) fields.priority = patch.priority ? { id: await this.priorityId(patch.priority) } : null;
    if (patch.dueDate !== undefined && differs(cur.dueDate, patch.dueDate)) fields.duedate = patch.dueDate;
    if (patch.startDate !== undefined && differs(cur.startDate, patch.startDate) && meta?.startFieldId) fields[meta.startFieldId] = patch.startDate;
    if (patch.parentKey !== undefined && differs(cur.parentKey, patch.parentKey)) fields.parent = patch.parentKey ? { key: patch.parentKey } : null;
    for (const [k, v] of Object.entries(patch.fields ?? {})) if (differs((cur.fields as any)?.[k], v)) fields[k] = v;
    if (Object.keys(fields).length) body.fields = fields;
    if (!Object.keys(body).length) return cur;
    try { await this.actions.updateIssue(key, body); } catch (e) { throw this.rejected(e); }
    await this.upsertMirror(await this.rowFromIssue((await this.actions.getIssue(key)).data), source);
    return (await this.getCachedWorkItem(key))!;
  }

  async transitionWorkItem(key: string, toStatus: string, source: ChangeSource = 'integration'): Promise<WorkItemRow> {
    const cur = (await this.getCachedWorkItem(key)) ?? (await this.getWorkItem(key));
    if (!cur) throw new JiraRejected('NOT_FOUND', `${key} doesn't exist`);
    if (cur.status === toStatus) return cur;
    const r = await this.actions.transitions(key);
    const t = ((r.data?.transitions ?? []) as Json[]).find((x) => x.to?.name === toStatus);
    if (!t) throw new NoTransitionPath(key, cur.status, toStatus);
    try { await this.actions.transition(key, String(t.id)); } catch (e) { throw this.rejected(e); }
    await this.upsertMirror(await this.rowFromIssue((await this.actions.getIssue(key)).data), source);
    return (await this.getCachedWorkItem(key))!;
  }

  /** Jira's 400 (field errors) and 404 become the typed rejections the engine already handles; anything else propagates. */
  private rejected(e: unknown): unknown {
    if (!(e instanceof JiraActionError)) return e;
    if (e.status === 404) return new JiraRejected('NOT_FOUND', e.message);
    if (e.status === 400) {
      const first = e.data?.errors ? Object.entries(e.data.errors)[0] : undefined;
      return first ? new JiraRejected('REQUIRED_FIELD', `${first[0]}: ${first[1]}`, first[0]) : badRequest(e.message);
    }
    return e;
  }

  // ---------------------------------------------------------------- polling (called by jira-poller.ts)
  /**
   * Work items of a space that changed since `sinceMs`, appended to the changelog as source 'jira'. `sinceMs` null: baseline — the
   * space's work items are stored silently (first poll), so existing Jira data is not replayed into Rocketlane.
   * The JQL uses a relative window (`updated >= -Nm`) so it doesn't depend on the Jira user's time zone; the diff against the mirror drops repeats.
   */
  async pollSpace(spaceKey: string, sinceMs: number | null, now = Date.now()): Promise<{ seen: number; changed: number }> {
    const minutes = sinceMs === null ? null : Math.max(5, Math.ceil((now - sinceMs) / 60_000) + 5);
    const jql = `project = ${q(spaceKey)}${minutes === null ? '' : ` AND updated >= -${minutes}m`} ORDER BY updated ASC`;
    let token: string | undefined, seen = 0, changed = 0;
    for (let page = 0; page < 20; page++) {
      const r = await this.actions.search({ jql, maxResults: 100, nextPageToken: token });
      for (const issue of (r.data?.issues ?? []) as Json[]) {
        seen++;
        // Baseline pass: unseen items are stored silently; items already in the mirror (touched by us) still diff as Jira changes.
        const row = await this.rowFromIssue(issue);
        const source: ChangeSource | null = minutes !== null || (await this.getCachedWorkItem(row.key)) ? 'jira' : null;
        const changes = await this.upsertMirror(row, source);
        if (Object.keys(changes).length) changed++;
      }
      token = r.data?.nextPageToken ?? (r.pagination as any)?.nextPageToken;
      if (r.data?.isLast || !token) break;
    }
    return { seen, changed };
  }
}
