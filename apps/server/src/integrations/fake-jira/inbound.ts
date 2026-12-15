import { eq } from 'drizzle-orm';
import type { Level, RlObjectType } from '@rl/shared';
import { schema, type DB } from '../../db/client.js';
import { addTaskAssignees, createTask, removeTaskAssignees, updateTask } from '../../domain/tasks.js';
import { updatePhase } from '../../domain/phases.js';
import { updateProject } from '../../domain/projects.js';
import { loadLookups } from '../../domain/lookups.js';
import { connectionRow, getEnv, integrationCtx, locked, type Env } from './env.js';
import {
  allProjectLinks, canWriteRl, getItemLink, getItemLinksByKey, insertItemLink, levelOf, loadPCtx, log, subtaskMapped, touch, type ItemLinkRow, type PCtx,
} from './links.js';
import { changedRows, jiraValue, rlValue, toRlPatch, type Note, type RlPatch } from './fieldsync.js';
import { evalGroup } from './rules.js';
import { loadObj, objName } from './rlobj.js';
import { jiraBackend, type JiraBackend } from './backend.js';
import type { WorkItemRow } from './store.js';

/** Inbound sync: Jira-side changes (changelog rows with source 'jira') -> Rocketlane, through the domain services as the integration actor. */

const quoted = (s: string) => `“${s}”`;
const READONLY = ['key', 'created', 'resolved'];

async function readCtx(db: DB) {
  const jiraUsers = await (await jiraBackend(db)).listUsers();
  const rlUsers = await db.select({ email: schema.users.email }).from(schema.users);
  const rlEmails = new Set(rlUsers.map((u) => u.email.toLowerCase()));
  return {
    read: { emailOf: (acc: string | null) => (acc ? jiraUsers.find((u) => u.accountId === acc)?.email ?? null : null) },
    rlUserExists: (e: string) => rlEmails.has(e.toLowerCase()),
  };
}

async function setTaskAssignee(env: Env, id: number, email: string | null) {
  const ctx = await integrationCtx(env);
  const t = await loadObj('TASK', id);
  const cur: any[] = t?.assignees?.members ?? [];
  const keep = email ? cur.find((m) => m.emailId.toLowerCase() === email.toLowerCase()) : undefined;
  const drop = cur.filter((m) => m !== keep);
  if (drop.length) await removeTaskAssignees(ctx, id, { members: drop.map((m) => ({ userId: m.userId })) });
  if (email && !keep) await addTaskAssignees(ctx, id, { members: [{ emailId: email }] });
}

/** Write a translated patch into Rocketlane. */
export async function applyRlPatch(env: Env, rlType: RlObjectType, rlId: number, rp: RlPatch): Promise<void> {
  const ctx = await integrationCtx(env);
  const fields = rp.fieldInputs.length ? rp.fieldInputs : undefined;
  if (rlType === 'PROJECT') {
    const patch: any = { ...rp.patch, ...(rp.assigneeEmail ? { owner: { emailId: rp.assigneeEmail } } : {}), ...(fields ? { fields } : {}) };
    if (Object.keys(patch).length) await updateProject(ctx, rlId, patch);
  } else if (rlType === 'PHASE') {
    if (Object.keys(rp.patch).length) await updatePhase(ctx, rlId, rp.patch);
  } else {
    const patch: any = { ...rp.patch, ...(fields ? { fields } : {}) };
    if (Object.keys(patch).length) await updateTask(ctx, rlId, patch);
    if (rp.assigneeEmail !== undefined) await setTaskAssignee(env, rlId, rp.assigneeEmail);
  }
}

async function logNotes(pc: PCtx, notes: Note[]) {
  for (const n of notes) await log(pc, { event: n.event, result: n.result, guidance: n.guidance ?? null });
}

/** Bring Jira's read-only fields (Key, Created, Resolved) into the mapped Rocketlane fields. */
export async function applyReadonlyFields(pc: PCtx, link: ItemLinkRow, level: Level, rlType: RlObjectType, rlId: number): Promise<void> {
  const rows = (pc.mapping.fieldMaps[level] ?? []).filter((r) => READONLY.includes(r.jiraField));
  if (!rows.length) return;
  const item = await (await jiraBackend(pc.env.db)).getCachedWorkItem(link.jiraKey);
  if (!item) return;
  const lk = await loadLookups(pc.env.db);
  const rc = await readCtx(pc.env.db);
  const rp = toRlPatch({ lk, level, mapping: pc.mapping, item, rows, subject: quoted(link.jiraKey), read: rc.read, rlUserExists: rc.rlUserExists });
  try { await applyRlPatch(pc.env, rlType, rlId, rp); } catch { /* read-only mirrors are best effort */ }
}

/** Apply Jira changes to the linked Rocketlane object. */
async function applyToLink(env: Env, link: ItemLinkRow, changedKeys: string[], item: WorkItemRow) {
  const pc = await loadPCtx(env, link.projectId);
  if (!pc || !canWriteRl(pc.mapping)) return;
  const rlType = link.rlType as RlObjectType;
  const level = levelOf(rlType);
  // Epics linked by hand belong to Jira; only an Epic the project created mirrors back.
  if (rlType === 'PROJECT' && link.source !== 'project_link') return;
  const rows = (pc.mapping.fieldMaps[level] ?? []).filter((r) => changedKeys.includes(r.jiraField) || READONLY.includes(r.jiraField));
  if (!rows.length) return;
  const before = await loadObj(rlType, link.rlId);
  if (!before) return;
  const name = objName(rlType, before);
  const lk = await loadLookups(env.db);
  const rc = await readCtx(env.db);
  const rp = toRlPatch({ lk, level, mapping: pc.mapping, item, rows, subject: quoted(name), read: rc.read, rlUserExists: rc.rlUserExists });
  await logNotes(pc, rp.notes);
  try {
    await applyRlPatch(env, rlType, link.rlId, rp);
  } catch (e: any) {
    await log(pc, { event: `Couldn’t update ${quoted(name)} from ${link.jiraKey}: ${String(e?.message ?? e).replace(/^Bad Request: /, '')}`, result: 'failed', guidance: 'Fix the value in Jira or Rocketlane. It syncs again on the next change' });
    return;
  }
  const after = await loadObj(rlType, link.rlId);
  const diff = changedRows(lk, level, rows, before, after);
  if (diff.length) await log(pc, { event: `Updated ${rlType === 'PHASE' ? 'phase' : rlType === 'PROJECT' ? 'project' : 'task'} ${quoted(name)} from ${link.jiraKey}: ${diff.map((r) => r.rlLabel).join(', ')}`, result: 'ok' });
  await touch(env, { link });
}

// ---------------------------------------------------------------- inbound rule
async function jiraGetter(db: DB, item: WorkItemRow, rc: Awaited<ReturnType<typeof readCtx>>) {
  const fields = await (await jiraBackend(db)).listFields(item.spaceKey, item.type);
  return (field: string): unknown => {
    switch (field) {
      case 'labels': return jiraValue(item, 'labels', rc.read);
      case 'status': return item.status;
      case 'priority': return item.priority;
      case 'type': case 'workType': return item.type;
      case 'summary': return item.summary;
      case 'assignee': return jiraValue(item, 'assignee', rc.read);
      case 'key': return item.key;
      case 'duedate': case 'dueDate': return item.dueDate;
    }
    const f = fields.find((x) => x.id === field || x.name.toLowerCase() === field.toLowerCase());
    return f ? jiraValue(item, f.id, rc.read) : null;
  };
}

async function ancestors(db: DB, item: WorkItemRow): Promise<string[]> {
  const jira = await jiraBackend(db);
  const out: string[] = [];
  let k = item.parentKey;
  while (k && out.length < 6) { out.push(k); k = (await jira.getCachedWorkItem(k))?.parentKey ?? null; }
  return out;
}

async function tryInboundCreate(env: Env, item: WorkItemRow): Promise<void> {
  const db = env.db;
  const conn = await connectionRow(db);
  const plinks = (await allProjectLinks(db)).filter((l) => l.spaceKey === item.spaceKey);
  if (!plinks.length) return;
  const rc = await readCtx(db);
  const types = await (await jiraBackend(db)).listWorkTypes(item.spaceKey);
  const lvl = types.find((t) => t.name === item.type)?.level;
  if (lvl === undefined || lvl > 0) return;           // Epics and above never come back as tasks

  // Pick the project: its own space (setup 2) or the Epic the item sits under (setup 1).
  let pc: PCtx | null = null;
  const cands: PCtx[] = [];
  for (const l of plinks) { const c = await loadPCtx(env, l.projectId); if (c) cands.push(c); }
  const inRule = (c: PCtx) => c.mapping.rules?.in?.enabled && canWriteRl(c.mapping)
    && (c.mapping.rules.in.mode === 'all' || evalGroup(c.mapping.rules.in.root, (f) => (getter as any)(f)));
  const getter = await jiraGetter(db, item, rc);
  const matching = cands.filter((c) => inRule(c));
  if (!matching.length) return;
  if (conn?.setup === 'single') {
    const anc = await ancestors(db, item);
    for (const c of matching) {
      const epic = (await getItemLink(db, 'PROJECT', c.projectId))?.jiraKey;
      if (epic && anc.includes(epic)) { pc = c; break; }
    }
    if (!pc) {
      await log({ env, projectId: null }, { event: `Skipped ${item.key} ${quoted(item.summary)}: it isn’t under the Epic of a linked project`, result: 'skipped', guidance: 'Move the work item under a linked project’s Epic in Jira.' });
      return;
    }
  } else pc = matching[0]!;

  const m = pc.mapping;
  const level: Level = lvl === 0 ? 'task' : 'subtask';
  let parentTask: number | null = null;
  if (level === 'subtask') {
    if (!subtaskMapped(m)) return;
    const pl = item.parentKey ? (await getItemLinksByKey(db, item.parentKey, ['TASK']))[0] : undefined;
    if (!pl) return;
    parentTask = pl.rlId;
  }
  const lk = await loadLookups(db);
  const rows = (m.fieldMaps[level] ?? []);
  const rp = toRlPatch({ lk, level, mapping: m, item, rows, subject: quoted(item.summary), read: rc.read, rlUserExists: rc.rlUserExists });
  await logNotes(pc, rp.notes);
  const phases = await db.select().from(schema.phases).where(eq(schema.phases.projectId, pc.projectId));
  const target = m.rules.in.targetPhase;
  const phase = target ? phases.find((p) => p.name.toLowerCase() === target.toLowerCase()) : undefined;
  const ctx = await integrationCtx(env);
  try {
    const input: any = { ...rp.patch, taskName: item.summary, project: { projectId: pc.projectId } };
    if (rp.fieldInputs.length) input.fields = rp.fieldInputs.filter((f) => f.fieldValue !== null);
    if (rp.assigneeEmail) input.assignees = { members: [{ emailId: rp.assigneeEmail }] };
    if (parentTask) input.parent = { taskId: parentTask };
    else if (phase) input.phase = { phaseId: phase.id };
    const task = await createTask(ctx, input);
    const link = await insertItemLink(db, { rlType: level === 'subtask' ? 'SUBTASK' : 'TASK', rlId: task.taskId, projectId: pc.projectId, jiraKey: item.key, jiraType: item.type, spaceKey: item.spaceKey, source: 'inbound' });
    await log(pc, { event: `Created ${level === 'subtask' ? 'subtask' : 'task'} ${quoted(item.summary)} from ${item.key}`, result: 'ok' });
    await applyReadonlyFields(pc, link, level, link.rlType as RlObjectType, task.taskId);
    await touch(env, { link });
  } catch (e: any) {
    await log(pc, { event: `Couldn’t create a task from ${item.key}: ${String(e?.message ?? e).replace(/^Bad Request: /, '')}`, result: 'failed', guidance: 'Fix the work item in Jira; it is picked up on its next change' });
  }
}

// ---------------------------------------------------------------- the loop
async function processChanges(env: Env): Promise<number> {
  const db = env.db;
  const pending = (await db.select().from(schema.fjChangelog).where(eq(schema.fjChangelog.processed, false))).sort((a, b) => a.id - b.id);
  if (!pending.length) return 0;
  const conn = await connectionRow(db);
  const connected = conn?.status === 'connected';
  const jira = await jiraBackend(db);
  let n = 0;
  for (const row of pending) {
    await db.update(schema.fjChangelog).set({ processed: true }).where(eq(schema.fjChangelog.id, row.id));
    if (row.source !== 'jira') continue;                       // our own writes never come back
    const links = await getItemLinksByKey(db, row.key, ['TASK', 'SUBTASK', 'PHASE', 'PROJECT']);
    const item = await jira.getCachedWorkItem(row.key);
    if (!item) continue;
    if (!connected) {
      if (links.length) {
        await log({ env, projectId: links[0]!.projectId }, { event: `Skipped Jira change to ${row.key} ${quoted(item.summary)}: Jira isn’t connected`, result: 'skipped', guidance: 'Reconnect Jira' });
      }
      continue;
    }
    n++;
    const keys = Object.keys(row.changes as Record<string, unknown>);
    try {
      const own = links.filter((l) => l.rlType !== 'PROJECT' || l.source === 'project_link');
      for (const l of own) await applyToLink(env, l, keys, item);
      if (!links.length) await tryInboundCreate(env, item);
    } catch (e: any) {
      await log({ env, projectId: links[0]?.projectId ?? null }, { event: `Couldn’t process the Jira change to ${row.key}: ${e?.message ?? e}`, result: 'failed', guidance: 'Change the work item again to retry' });
    }
  }
  return n;
}

/** Process unprocessed Jira-side changes. Safe to call at any time (tests, the job runner, the sync-now endpoint). */
export function processJiraChanges(env: Env = getEnv()): Promise<number> {
  return locked(() => processChanges(env));
}
