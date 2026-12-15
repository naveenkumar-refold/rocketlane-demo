import { eq } from 'drizzle-orm';
import type { DomainEvent, Level, RlObjectType } from '@rl/shared';
import { schema, type DB } from '../../db/client.js';
import { loadLookups, type Lookups } from '../../domain/lookups.js';
import { connectionRow, getEnv, type Env } from './env.js';
import { registerRetryHandler, type RetryOutcome } from './logs.js';
import { evalGroup } from './rules.js';
import { jiraBackend } from './backend.js';
import { JiraRejected, NoTransitionPath, type WorkItemInput, type WorkItemRow } from './store.js';
import {
  canWriteJira, deleteItemLink, deleteLinksOfProject, getItemLink, getProjectLinkRow, insertItemLink, levelOf, loadPCtx, log, phaseMapped,
  projectMapped, rowToJira, subtaskMapped, touch, typeForLevel, type ItemLinkRow, type LinkSource, type PCtx,
} from './links.js';
import { buildJiraInput, changedRows, rlValue, type Note } from './fieldsync.js';
import { applyReadonlyFields } from './inbound.js';
import { loadObj, objName } from './rlobj.js';

/** Outbound sync: Rocketlane changes -> Jira work items. Entry points are locked by the caller (provider / jobs). */

export class ParentNotLinked extends Error {}

const quoted = (s: string) => `“${s}”`;

async function jiraEmails(db: DB): Promise<Set<string>> {
  return new Set((await (await jiraBackend(db)).listUsers()).map((u) => u.email.toLowerCase()));
}

// ---------------------------------------------------------------- rules
/** Getter for outbound rule conditions on an API-shaped task. */
export function taskGetter(lk: Lookups, obj: any) {
  return (field: string): unknown => {
    switch (field) {
      case 'phase': return obj.phase?.phaseName ?? null;
      case 'status': return obj.status?.label ?? null;
      case 'taskName': case 'name': return obj.taskName;
      case 'description': return rlValue(lk, 'task', 'description', obj);
      case 'priority': return obj.priority?.label ?? null;
      case 'assignee': return [...(obj.assignees?.members ?? [])].flatMap((m: any) => [m.emailId, `${m.firstName} ${m.lastName}`.trim()]);
      case 'dueDate': return obj.dueDate ?? null;
      case 'startDate': return obj.startDate ?? null;
      case 'type': return obj.type;
      case 'project': return obj.project?.projectName ?? null;
    }
    if (field.startsWith('field:')) return rlValue(lk, 'task', field, obj);
    const f = [...lk.fields.values()].find((x) => x.objectType === 'TASK' && !x.native && (x.label.toLowerCase() === field.toLowerCase()));
    return f ? rlValue(lk, 'task', `field:${f.id}`, obj) : null;
  };
}
export function meetsOutboundRule(pc: PCtx, lk: Lookups, task: any): boolean {
  const r = pc.mapping.rules?.out;
  if (!r || r.mode === 'none') return false;
  if (r.mode === 'all') return true;
  return evalGroup(r.root, taskGetter(lk, task));
}

// ---------------------------------------------------------------- failure wording
export interface Subject { type?: string | null; name: string; space: string; key?: string; verb: 'create' | 'update' }
export function describeFailure(e: any, s: Subject): { event: string; guidance: string } {
  const what = s.verb === 'create' ? `create ${s.type ?? 'work item'} ${quoted(s.name)}` : `update ${s.key ?? quoted(s.name)}`;
  if (e instanceof JiraRejected) {
    if (e.code === 'REQUIRED_FIELD') {
      return { event: `Couldn’t ${what}: ${quoted(e.fieldName ?? 'A field')} is a required field in ${s.space}`, guidance: `Map ${quoted(e.fieldName ?? 'the field')} or give it a default` };
    }
    if (e.code === 'WORK_TYPE_MISSING') {
      return { event: `Couldn’t ${what}: ${e.fieldName ?? s.type} isn’t a work type in ${s.space} any more`, guidance: `Ask a Jira admin to add ${e.fieldName ?? s.type} back` };
    }
    return { event: `Couldn’t ${what}: ${s.key ?? 'the work item'} no longer exists in Jira`, guidance: 'Unlink it, then create or link another work item' };
  }
  if (e instanceof ParentNotLinked) {
    return { event: `Couldn’t ${what}: ${e.message}`, guidance: 'Create or link the parent first, then retry' };
  }
  return { event: `Couldn’t ${what}: ${e?.message ?? 'unexpected error'}`, guidance: 'Retry. If it keeps failing, check the Jira connection' };
}

async function logNotes(pc: PCtx, notes: Note[], payload?: Record<string, unknown>) {
  for (const n of notes) await log(pc, { event: n.event, result: n.result, guidance: n.guidance ?? null, payload: payload ?? null });
}

/** Run fn; on failure write a failed, retryable log row and return undefined. */
export async function guard<T>(pc: PCtx, o: Subject & { rlType: RlObjectType; rlId: number }, fn: () => Promise<T>): Promise<T | undefined> {
  try { return await fn(); } catch (e) {
    const d = describeFailure(e, o);
    await log(pc, { event: d.event, result: 'failed', guidance: d.guidance, retryable: true, payload: { kind: 'sync_object', projectId: pc.projectId, rlType: o.rlType, rlId: o.rlId } });
    return undefined;
  }
}

// ---------------------------------------------------------------- parents
async function epicKeyOf(pc: PCtx): Promise<string | null> {
  if (!projectMapped(pc.mapping)) return null;
  return (await getProjectLinkRow(pc.env.db, pc.projectId))?.epicKey ?? null;
}

/** The work item for a phase, created on the fly when phases are mapped. */
export async function ensurePhaseItem(pc: PCtx, phaseId: number, create: boolean): Promise<ItemLinkRow | null> {
  const ex = await getItemLink(pc.env.db, 'PHASE', phaseId);
  if (ex) return ex;
  if (!create || !phaseMapped(pc.mapping) || !canWriteJira(pc.mapping)) return null;
  return (await createWorkItemFor(pc, 'PHASE', phaseId, { source: 'rule' })).link;
}

/** Parent work item key per the structure: phase's item, else the project's Epic, else none. Sub-tasks need their task's item. */
export async function resolveParent(pc: PCtx, level: Level, obj: any, create: boolean): Promise<string | null> {
  if (level === 'project') return null;
  if (level === 'phase') return epicKeyOf(pc);
  if (level === 'subtask') {
    const l = obj.parent?.taskId ? await getItemLink(pc.env.db, 'TASK', obj.parent.taskId) : undefined;
    if (!l) throw new ParentNotLinked('its parent task has no Jira work item yet');
    return l.jiraKey;
  }
  if (phaseMapped(pc.mapping) && obj.phase?.phaseId) {
    const l = await ensurePhaseItem(pc, obj.phase.phaseId, create);
    if (l) return l.jiraKey;
    if (!create) return null;      // preview: the phase's work item doesn't exist yet
  }
  return epicKeyOf(pc);
}

// ---------------------------------------------------------------- create
export interface CreateOpts {
  source: LinkSource;
  silent?: boolean;                 // no ok log row (retry reports its own outcome)
  actorName?: string;               // "Created from Rocketlane by Priya S."
  overrides?: Partial<WorkItemInput> & { workType?: string };
}

const initial = (u: { firstName: string; lastName: string }) => `${u.firstName}${u.lastName ? ` ${u.lastName[0]}.` : ''}`;
/** "Priya Raman" -> "Priya R." for the acting user passed in by the UI. */
export function actingName(a: { name: string }): string {
  const [first = '', ...rest] = a.name.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1]![0]}.` : first;
}
export const actorLabel = (evtActor: DomainEvent['actor']) => initial(evtActor.user);

/** Create the work item for a Rocketlane object and link them. Throws JiraRejected / ParentNotLinked; callers decide how to surface it. */
export async function createWorkItemFor(pc: PCtx, rlType: RlObjectType, rlId: number, o: CreateOpts): Promise<{ link: ItemLinkRow; item: WorkItemRow; event: string }> {
  const { env } = pc;
  const level = levelOf(rlType);
  const mapped = typeForLevel(pc.mapping, level);
  if (!mapped) throw new Error(`The ${level} level isn’t mapped to a Jira work type`);
  const type = o.overrides?.workType ?? mapped;
  const obj = await loadObj(rlType, rlId);
  if (!obj) throw new Error('The Rocketlane object no longer exists');
  const name = objName(rlType, obj);
  const lk = await loadLookups(env.db);
  const jira = await jiraBackend(env.db);
  const jfields = await jira.listFields(pc.spaceKey, type);
  const emails = await jiraEmails(env.db);
  const built = buildJiraInput({
    lk, level, mapping: pc.mapping, obj, rows: pc.mapping.fieldMaps[level] ?? [], jfields, subject: quoted(name), forCreate: true,
    knownEmail: (e) => emails.has(e.toLowerCase()),
  });
  const { workType: _wt, ...over } = o.overrides ?? {};
  const input: WorkItemInput = { ...built.input, ...over, fields: { ...(built.input.fields ?? {}), ...(over.fields ?? {}) } };
  if (!input.summary) input.summary = name;
  if (o.actorName) input.description = `${input.description ? `${input.description}\n\n` : ''}Created from Rocketlane by ${o.actorName.replace(/\.$/, '')}.`;
  input.parentKey = await resolveParent(pc, level, obj, true);
  const item = await jira.createWorkItem(pc.spaceKey, type, input, 'integration');
  const link = await insertItemLink(env.db, { rlType, rlId, projectId: pc.projectId, jiraKey: item.key, jiraType: item.type, spaceKey: pc.spaceKey, source: o.source });
  const notes = [...built.notes];
  if (built.status) notes.push(...(await transition(env, item.key, built.status, quoted(name))));
  await logNotes(pc, notes);
  const event = `Created ${type} ${quoted(item.summary)} (${item.key})`;
  if (!o.silent) await log(pc, { event, result: 'ok' });
  await applyReadonlyFields(pc, link, level, rlType, rlId);
  await touch(env, { link });
  return { link, item: (await jira.getCachedWorkItem(item.key))!, event };
}

/** Subtasks follow their task: create work items for existing subtasks once the task has one. */
export async function createSubtasksOf(pc: PCtx, taskId: number, o: Pick<CreateOpts, 'source' | 'actorName'>): Promise<number> {
  if (!subtaskMapped(pc.mapping) || !canWriteJira(pc.mapping)) return 0;
  const kids = await pc.env.db.select().from(schema.tasks).where(eq(schema.tasks.parentTaskId, taskId));
  let n = 0;
  for (const k of kids.sort((a, b) => a.id - b.id)) {
    if (k.archived || (await getItemLink(pc.env.db, 'SUBTASK', k.id))) continue;
    const r = await guard(pc, { type: pc.mapping.structure.subtask, name: k.name, space: pc.spaceKey, verb: 'create', rlType: 'SUBTASK', rlId: k.id },
      () => createWorkItemFor(pc, 'SUBTASK', k.id, o));
    if (r) n++;
  }
  return n;
}

/** Create a task's work item and its subtasks' items. Returns how many work items were created. */
export async function createTaskTree(pc: PCtx, taskId: number, o: Pick<CreateOpts, 'source' | 'actorName'>): Promise<number> {
  const t = await loadObj('TASK', taskId);
  if (!t) return 0;
  const r = await guard(pc, { type: pc.mapping.structure.task, name: t.taskName, space: pc.spaceKey, verb: 'create', rlType: 'TASK', rlId: taskId },
    () => createWorkItemFor(pc, 'TASK', taskId, o));
  if (!r) return 0;
  return 1 + (await createSubtasksOf(pc, taskId, o));
}

// ---------------------------------------------------------------- status
async function transition(env: Env, key: string, target: string, subject: string): Promise<Note[]> {
  try { await (await jiraBackend(env.db)).transitionWorkItem(key, target, 'integration'); return []; } catch (e) {
    if (e instanceof NoTransitionPath) {
      return [{ result: 'skipped', event: `Status of ${subject} not synced: there is no path in the Jira workflow from “${e.from}” to “${e.to}”`, guidance: 'Add the transition in Jira, or change the status in Jira directly.' }];
    }
    throw e;
  }
}

// ---------------------------------------------------------------- update
/** Push mapped changes of a linked object to Jira. `before` null = push every mapped field (retry / full sync). */
export async function pushUpdate(pc: PCtx, rlType: RlObjectType, link: ItemLinkRow, before: any | null, after: any): Promise<string | null> {
  const { env } = pc;
  const level = levelOf(rlType);
  if (!canWriteJira(pc.mapping)) return null;
  // Epics linked (not created) by hand belong to Jira: the project doesn't write to them.
  if (rlType === 'PROJECT' && link.source !== 'project_link') return null;
  const jira = await jiraBackend(env.db);
  const cur = await jira.getWorkItem(link.jiraKey);
  if (!cur) throw new JiraRejected('NOT_FOUND', `${link.jiraKey} doesn't exist`);
  const lk = await loadLookups(env.db);
  const rows = changedRows(lk, level, (pc.mapping.fieldMaps[level] ?? []).filter((r) => rowToJira(pc.mapping, r)), before, after);
  if (!rows.length) return null;
  const name = objName(rlType, after);
  const jfields = await jira.listFields(pc.spaceKey, link.jiraType);
  const emails = await jiraEmails(env.db);
  const built = buildJiraInput({ lk, level, mapping: pc.mapping, obj: after, rows, jfields, subject: quoted(name), forCreate: false, knownEmail: (e) => emails.has(e.toLowerCase()) });
  const { status: _s, ...patch } = built.input;
  const written: string[] = [];
  if (Object.keys(patch).length) {
    const next = await jira.updateWorkItem(link.jiraKey, patch, 'integration');
    if (next.updated !== cur.updated) written.push(...built.written);
  }
  const notes = [...built.notes];
  let statusChanged = false;
  if (built.status && built.status !== cur.status) {
    const n = await transition(env, link.jiraKey, built.status, quoted(name));
    if (n.length) notes.push(...n); else { statusChanged = true; written.push('Status'); }
  }
  await logNotes(pc, notes);
  let event: string | null = null;
  if (written.length) {
    const uniq = [...new Set(written)];
    event = rlType !== 'TASK' && rlType !== 'SUBTASK' && uniq.length === 1 && uniq[0] === 'Summary'
      ? `Renamed ${link.jiraType} ${link.jiraKey} to ${quoted(String((await jira.getCachedWorkItem(link.jiraKey))!.summary))}`
      : `Updated ${link.jiraKey} from ${quoted(name)}: ${uniq.join(', ')}`;
    await log(pc, { event, result: 'ok' });
  }
  if (statusChanged) await applyReadonlyFields(pc, link, level, rlType, link.rlId);
  await touch(env, { link });
  return event;
}

/** Re-parent a task's work item under its phase's item (or the project Epic). */
export async function reparentTask(pc: PCtx, link: ItemLinkRow, task: any): Promise<void> {
  if (!phaseMapped(pc.mapping) || !canWriteJira(pc.mapping)) return;
  const parent = await resolveParent(pc, 'task', task, true);
  const jira = await jiraBackend(pc.env.db);
  const cur = await jira.getWorkItem(link.jiraKey);
  if (!cur || (cur.parentKey ?? null) === (parent ?? null)) return;
  await jira.updateWorkItem(link.jiraKey, { parentKey: parent }, 'integration');
  await log(pc, { event: `Moved ${link.jiraKey} under ${parent ?? 'no parent'} (phase ${quoted(task.phase?.phaseName ?? '')})`, result: 'ok' });
  await touch(pc.env, { link });
}

/** Full sync of one object: update when linked, otherwise create. Used by Retry. Returns the outcome sentence. */
export async function syncObject(pc: PCtx, rlType: RlObjectType, rlId: number): Promise<string> {
  const obj = await loadObj(rlType, rlId);
  if (!obj) return 'The Rocketlane object no longer exists';
  const link = await getItemLink(pc.env.db, rlType, rlId);
  if (link) {
    const ev = await pushUpdate(pc, rlType, link, null, obj);
    if (rlType === 'TASK') await reparentTask(pc, link, obj);
    return ev ?? `${link.jiraKey} is up to date`;
  }
  const r = await createWorkItemFor(pc, rlType, rlId, { source: 'rule', silent: true });
  if (rlType === 'TASK') await createSubtasksOf(pc, rlId, { source: 'rule' });
  return r.event;
}

registerRetryHandlerOnce();
function registerRetryHandlerOnce() {
  registerRetryHandler('sync_object', async ({ payload }): Promise<RetryOutcome> => {
    const env = getEnv();
    const pc = await loadPCtx(env, payload.projectId);
    if (!pc) return { event: 'Not retried: the project is no longer linked to Jira', result: 'skipped' };
    const conn = await connectionRow(env.db);
    if (conn?.status !== 'connected') return { event: 'Not retried: Jira isn’t connected', result: 'skipped', guidance: 'Reconnect Jira' };
    const rlType = payload.rlType as RlObjectType, rlId = Number(payload.rlId);
    const obj = await loadObj(rlType, rlId);
    const name = obj ? objName(rlType, obj) : String(rlId);
    try {
      return { event: await syncObject(pc, rlType, rlId), result: 'ok' };
    } catch (e) {
      const d = describeFailure(e, { type: typeForLevel(pc.mapping, levelOf(rlType)), name, space: pc.spaceKey, verb: 'create' });
      return { event: d.event, result: 'failed', guidance: d.guidance, payload, retryable: true };
    }
  });
}
export const ensureRetryHandlers = registerRetryHandlerOnce;

// ---------------------------------------------------------------- the event entry point
const HUMAN: Record<string, string> = {
  TASK_CREATED: 'new task', TASK_UPDATED: 'change to task', TASK_DELETED: 'deleted task',
  PHASE_CREATED: 'new phase', PHASE_UPDATED: 'change to phase', PHASE_DELETED: 'deleted phase',
  PROJECT_UPDATED: 'change to project', PROJECT_CREATED: 'new project', PROJECT_ARCHIVED: 'archived project', PROJECT_DELETED: 'deleted project',
};

/** Outbound sync for one Rocketlane event. Caller holds the lock. */
export async function handleRocketlaneEvent(env: Env, evt: DomainEvent): Promise<void> {
  if (evt.actor.source === 'integration') return;           // echo prevention
  if (!evt.projectId) return;
  const db = env.db;
  const plink = await getProjectLinkRow(db, evt.projectId);
  if (!plink) return;
  const snap: any = evt.after ?? evt.before ?? {};
  const rlType: RlObjectType = evt.resourceType === 'PHASE' ? 'PHASE' : evt.resourceType === 'PROJECT' ? 'PROJECT' : (snap.parent ? 'SUBTASK' : 'TASK');

  // Local clean-up never needs Jira.
  if (evt.eventType === 'TASK_DELETED' || evt.eventType === 'PHASE_DELETED') {
    const l = await getItemLink(db, rlType, evt.resourceId);
    if (l) {
      await deleteItemLink(db, rlType, evt.resourceId);
      await logEventFor(env, evt.projectId, `${rlType === 'PHASE' ? 'Phase' : 'Task'} ${quoted(objName(rlType, snap))} was deleted in Rocketlane; ${l.jiraKey} was kept in Jira and unlinked`, 'ok');
    }
    return;
  }
  if (evt.eventType === 'PROJECT_DELETED') {
    await deleteLinksOfProject(db, evt.projectId);
    await logEventFor(env, evt.projectId, `Project ${quoted(snap.projectName ?? '')} was deleted in Rocketlane; its Jira work items were kept and unlinked`, 'ok');
    return;
  }

  const conn = await connectionRow(db);
  if (!conn || conn.status !== 'connected') {
    const why = conn?.status === 'token_error' ? 'the Jira connection needs to be reconnected' : 'Jira isn’t connected';
    await logEventFor(env, evt.projectId, `Skipped ${HUMAN[evt.eventType] ?? 'change'} ${quoted(objName(rlType, snap))}: ${why}`, 'skipped', 'Reconnect Jira');
    return;
  }
  const pc = await loadPCtx(env, evt.projectId);
  if (!pc) return;
  const actorName = actorLabel(evt.actor);
  const subjFor = (name: string, verb: Subject['verb'], key?: string): Subject & { rlType: RlObjectType; rlId: number } =>
    ({ type: typeForLevel(pc.mapping, levelOf(rlType)), name, space: pc.spaceKey, verb, key, rlType, rlId: evt.resourceId });

  switch (evt.eventType) {
    case 'PROJECT_UPDATED': {
      const link = await getItemLink(db, 'PROJECT', evt.projectId);
      if (!link) return;
      const after = await loadObj('PROJECT', evt.projectId);
      if (after) await guard(pc, subjFor(after.projectName, 'update', link.jiraKey), () => pushUpdate(pc, 'PROJECT', link, evt.before, after));
      return;
    }
    case 'PHASE_CREATED': case 'PHASE_UPDATED': {
      if (!phaseMapped(pc.mapping) || !canWriteJira(pc.mapping)) return;
      const after = await loadObj('PHASE', evt.resourceId);
      if (!after) return;
      const link = await getItemLink(db, 'PHASE', evt.resourceId);
      if (!link) {
        await guard(pc, subjFor(after.phaseName, 'create'), () => createWorkItemFor(pc, 'PHASE', evt.resourceId, { source: 'rule', actorName }));
      } else await guard(pc, subjFor(after.phaseName, 'update', link.jiraKey), () => pushUpdate(pc, 'PHASE', link, evt.before, after));
      return;
    }
    case 'TASK_CREATED': case 'TASK_UPDATED': {
      const after = await loadObj('TASK', evt.resourceId);
      if (!after || after.archived) return;
      const link = await getItemLink(db, rlType, evt.resourceId);
      if (link) {
        if (!canWriteJira(pc.mapping)) return;
        await guard(pc, subjFor(after.taskName, 'update', link.jiraKey), async () => {
          await pushUpdate(pc, rlType, link, evt.before, after);
          if (rlType === 'TASK' && evt.changedFields.includes('phase')) await reparentTask(pc, link, after);
        });
        return;
      }
      if (!canWriteJira(pc.mapping)) return;
      if (rlType === 'SUBTASK') {
        if (!subtaskMapped(pc.mapping) || !(await getItemLink(db, 'TASK', after.parent.taskId))) return;
        await guard(pc, subjFor(after.taskName, 'create'), () => createWorkItemFor(pc, 'SUBTASK', evt.resourceId, { source: 'rule', actorName }));
        return;
      }
      const lk = await loadLookups(db);
      if (!meetsOutboundRule(pc, lk, after)) return;
      await createTaskTree(pc, evt.resourceId, { source: 'rule', actorName });
      return;
    }
    default: return;
  }
}

async function logEventFor(env: Env, projectId: number | null, event: string, result: 'ok' | 'skipped' | 'failed', guidance?: string) {
  await log({ env, projectId }, { event, result, guidance: guidance ?? null });
}

