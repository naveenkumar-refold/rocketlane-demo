import { eq } from 'drizzle-orm';
import type { CreateDialogPrefill, CreateWorkItemForm, Level, Mapping, ObjectLinkState, RlObjectType } from '@rl/shared';
import { schema } from '../../db/client.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { loadLookups } from '../../domain/lookups.js';
import { type Env } from './env.js';
import {
  deleteItemLink, getItemLink, getItemLinksByKey, getMappingById, getProjectLinkRow, insertItemLink, levelOf, loadPCtx, log, projectItemLinks,
  touch, typeForLevel, type PCtx,
} from './links.js';
import { buildJiraInput } from './fieldsync.js';
import { loadObj, objName } from './rlobj.js';
import { applyReadonlyFields } from './inbound.js';
import { resolveMapping } from './projectlink.js';
import { actingName, createWorkItemFor, describeFailure, ParentNotLinked, resolveParent } from './sync.js';
import { jiraBackend } from './backend.js';
import { JiraRejected } from './store.js';

/** Manual controls on project, phase, task and subtask (functional reference §11). */

const quoted = (s: string) => `“${s}”`;
const LEVEL_WORD: Record<Level, string> = { project: 'project', phase: 'phase', task: 'task', subtask: 'subtask' };

interface Resolved { projectId: number; obj: any; rlType: RlObjectType; rlId: number; level: Level; name: string }

async function resolve(env: Env, type: RlObjectType, id: number): Promise<Resolved> {
  const db = env.db;
  let projectId: number;
  if (type === 'PROJECT') {
    if (!(await db.query.projects.findFirst({ where: eq(schema.projects.id, id) }))) throw notFound();
    projectId = id;
  } else if (type === 'PHASE') {
    const r = await db.query.phases.findFirst({ where: eq(schema.phases.id, id) });
    if (!r) throw notFound();
    projectId = r.projectId;
  } else if (type === 'TASK' || type === 'SUBTASK') {
    const r = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, id) });
    if (!r) throw notFound();
    if (type === 'TASK' && r.parentTaskId) throw badRequest('This is a subtask: use type SUBTASK', 'type');
    if (type === 'SUBTASK' && !r.parentTaskId) throw badRequest('This is a task, not a subtask: use type TASK', 'type');
    projectId = r.projectId;
  } else throw badRequest('type must be PROJECT, PHASE, TASK or SUBTASK', 'type');
  const obj = await loadObj(type, id);
  if (!obj) throw notFound();
  return { projectId, obj, rlType: type, rlId: id, level: levelOf(type), name: objName(type, obj) };
}

async function mappingFor(env: Env, projectId: number): Promise<{ mapping: Mapping | null; linked: boolean }> {
  const l = await getProjectLinkRow(env.db, projectId);
  if (l) return { mapping: await getMappingById(env.db, l.mappingId), linked: true };
  return { mapping: await resolveMapping(env.db, projectId), linked: false };
}

/** Context for a write: the project must be linked and the level mapped. */
async function writeCtx(env: Env, r: Resolved): Promise<{ pc: PCtx; type: string }> {
  const pc = await loadPCtx(env, r.projectId);
  if (!pc) throw badRequest('Link the project to Jira first', 'projectId');
  const type = typeForLevel(pc.mapping, r.level);
  if (!type) {
    throw badRequest(r.level === 'phase' ? 'Phases stay phases in this mapping, so they have no Jira work item' : r.level === 'subtask' ? 'Subtasks aren’t synced in this mapping' : 'The project has no work item in this mapping', 'type');
  }
  return { pc, type };
}

async function levelOfType(env: Env, space: string, typeName: string): Promise<number | undefined> {
  return (await (await jiraBackend(env.db)).listWorkTypes(space)).find((t) => t.name === typeName)?.level;
}

async function stateOf(env: Env, r: Resolved): Promise<ObjectLinkState> {
  const { mapping, linked } = await mappingFor(env, r.projectId);
  const mappedType = mapping ? typeForLevel(mapping, r.level) : null;
  const link = await getItemLink(env.db, r.rlType, r.rlId);
  const jira = await jiraBackend(env.db);
  const item = link ? await jira.getCachedWorkItem(link.jiraKey) : undefined;
  return {
    levelMapped: !!mappedType, mappedType, projectLinked: linked,
    link: link && item ? { ...(await jira.toSummary(item)), lastSyncedAt: link.lastSyncedAt } : null,
  };
}

export async function getObjectLink(env: Env, type: RlObjectType, id: number): Promise<ObjectLinkState> {
  return stateOf(env, await resolve(env, type, id));
}

async function ensureFree(env: Env, r: Resolved) {
  const ex = await getItemLink(env.db, r.rlType, r.rlId);
  if (ex) throw badRequest(`This ${LEVEL_WORD[r.level]} is already linked to ${ex.jiraKey}. Unlink it first`, 'type');
}

export async function prepareCreate(env: Env, type: RlObjectType, id: number): Promise<CreateDialogPrefill> {
  const r = await resolve(env, type, id);
  const { pc, type: wt } = await writeCtx(env, r);
  await ensureFree(env, r);
  const lk = await loadLookups(env.db);
  const jira = await jiraBackend(env.db);
  const jfields = await jira.listFields(pc.spaceKey, wt);
  const emails = new Set((await jira.listUsers()).map((u) => u.email.toLowerCase()));
  const built = buildJiraInput({
    lk, level: r.level, mapping: pc.mapping, obj: r.obj, rows: pc.mapping.fieldMaps[r.level] ?? [], jfields, subject: quoted(r.name), forCreate: true,
    knownEmail: (e) => emails.has(e.toLowerCase()),
  });
  let parentKey: string | null;
  try { parentKey = await resolveParent(pc, r.level, r.obj, false); } catch (e) {
    if (e instanceof ParentNotLinked) throw badRequest('Create or link the parent task’s Jira work item first', 'type');
    throw e;
  }
  const parent = parentKey ? await jira.getCachedWorkItem(parentKey) : undefined;
  const lvl = await levelOfType(env, pc.spaceKey, wt);
  const options = (await jira.listWorkTypes(pc.spaceKey)).filter((t) => t.level === lvl).map((t) => t.name);
  const space = (await jira.getSpace(pc.spaceKey))!;
  const extra: CreateDialogPrefill['extraFields'] = [];
  const nameOf = (fid: string) => jfields.find((f) => f.id === fid)?.name ?? fid;
  if (built.input.priority) extra.push({ jiraField: 'priority', label: nameOf('priority'), value: built.input.priority });
  if (built.input.startDate) extra.push({ jiraField: 'startdate', label: nameOf('startdate'), value: built.input.startDate });
  if (built.input.labels) extra.push({ jiraField: 'labels', label: nameOf('labels'), value: built.input.labels });
  for (const [fid, v] of Object.entries(built.input.fields ?? {})) extra.push({ jiraField: fid, label: nameOf(fid), value: v });
  for (const f of jfields) {
    if (f.requiredOnCreate && !['summary'].includes(f.id) && !extra.some((x) => x.jiraField === f.id) && !f.readOnly) extra.push({ jiraField: f.id, label: f.name, value: null });
  }
  return {
    spaceKey: space.key, spaceLabel: `[${space.key}] ${space.name}`, workType: wt, workTypeOptions: options.length ? options : [wt],
    parent: parent ? { key: parent.key, summary: parent.summary, type: parent.type } : null,
    summary: built.input.summary ?? r.name, description: built.input.description ?? '',
    assigneeEmail: built.input.assigneeEmail ?? null, dueDate: built.input.dueDate ?? null, extraFields: extra,
  };
}

export async function createWorkItem(env: Env, type: RlObjectType, id: number, form: CreateWorkItemForm): Promise<ObjectLinkState> {
  const r = await resolve(env, type, id);
  const { pc, type: mapped } = await writeCtx(env, r);
  await ensureFree(env, r);
  if (!form?.summary?.trim()) throw badRequest('Summary is required', 'summary');
  const workType = form.workType || mapped;
  const lvl = await levelOfType(env, pc.spaceKey, mapped);
  const chosen = (await (await jiraBackend(env.db)).listWorkTypes(pc.spaceKey)).find((t) => t.name === workType);
  if (!chosen) throw badRequest(`${workType} isn’t a work type in ${pc.spaceKey}`, 'workType');
  if (lvl !== undefined && chosen.level !== lvl) throw badRequest(`${workType} is on a different hierarchy level than ${mapped}. Pick a ${mapped}-level type`, 'workType');
  if (r.rlType === 'PROJECT') {
    if (pc.link.epicKey) throw badRequest(`This project already uses ${pc.link.epicKey}`, 'type');
  }

  const overrides: Record<string, any> = { workType, summary: form.summary };
  if (form.description !== undefined) overrides.description = form.description;
  if (form.assigneeEmail !== undefined) overrides.assigneeEmail = form.assigneeEmail;
  if (form.dueDate !== undefined) overrides.dueDate = form.dueDate;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(form.extraFields ?? {})) {
    if (k === 'priority') overrides.priority = v as string;
    else if (k === 'startdate') overrides.startDate = v as string;
    else if (k === 'labels') overrides.labels = v as string[];
    else if (v !== null && v !== undefined && v !== '') fields[k] = v;
  }
  if (Object.keys(fields).length) overrides.fields = fields;
  try {
    const res = await createWorkItemFor(pc, r.rlType, r.rlId, { source: 'manual', overrides, actorName: form.actor ? actingName(form.actor) : undefined });
    if (r.rlType === 'PROJECT') await env.db.update(schema.jiraProjectLinks).set({ epicKey: res.item.key }).where(eq(schema.jiraProjectLinks.projectId, r.projectId));
  } catch (e) {
    if (e instanceof JiraRejected || e instanceof ParentNotLinked) {
      const d = describeFailure(e, { type: workType, name: form.summary, space: pc.spaceKey, verb: 'create' });
      throw badRequest(`${d.event}. ${d.guidance}`, 'workType');
    }
    throw e;
  }
  return stateOf(env, r);
}

export async function linkWorkItem(env: Env, type: RlObjectType, id: number, key: string): Promise<ObjectLinkState> {
  const r = await resolve(env, type, id);
  const { pc, type: mapped } = await writeCtx(env, r);
  await ensureFree(env, r);
  const k = String(key ?? '').trim().toUpperCase();
  const jira = await jiraBackend(env.db);
  const item = k ? await jira.getWorkItem(k) : undefined;
  if (!item) throw badRequest(`${key || 'That work item'} doesn’t exist in Jira`, 'key');
  if (item.spaceKey !== pc.spaceKey) throw badRequest(`${item.key} is in ${item.spaceKey}, but this project is mapped to ${pc.spaceKey}. Only work items in ${pc.spaceKey} can be linked`, 'key');
  const types = await jira.listWorkTypes(pc.spaceKey);
  const want = types.find((t) => t.name === mapped)?.level;
  const have = types.find((t) => t.name === item.type)?.level;
  if (have === undefined || (want !== undefined && have !== want)) {
    throw badRequest(`${item.key} is a ${item.type}, which doesn’t match the ${LEVEL_WORD[r.level]} mapping (${mapped} level). Pick a work item at the same level as ${mapped}`, 'key');
  }
  if (r.rlType !== 'PROJECT') {
    const other = (await getItemLinksByKey(env.db, item.key)).find((l) => l.rlType !== 'PROJECT');
    if (other) throw badRequest(`${item.key} is already linked to another ${other.rlType.toLowerCase()}. One work item links to one Rocketlane object`, 'key');
  } else if (pc.link.epicKey) throw badRequest(`This project already uses ${pc.link.epicKey}. Unlink it first`, 'key');
  const link = await insertItemLink(env.db, { rlType: r.rlType, rlId: r.rlId, projectId: r.projectId, jiraKey: item.key, jiraType: item.type, spaceKey: item.spaceKey, source: 'manual' });
  if (r.rlType === 'PROJECT') await env.db.update(schema.jiraProjectLinks).set({ epicKey: item.key }).where(eq(schema.jiraProjectLinks.projectId, r.projectId));
  await log(pc, { event: `Linked ${LEVEL_WORD[r.level]} ${quoted(r.name)} to ${item.key}`, result: 'ok' });
  await applyReadonlyFields(pc, link, r.level, r.rlType, r.rlId);
  await touch(env, { link });
  return stateOf(env, r);
}

export async function unlinkObject(env: Env, type: RlObjectType, id: number): Promise<void> {
  const r = await resolve(env, type, id);
  const link = await getItemLink(env.db, r.rlType, r.rlId);
  if (!link) throw badRequest(`This ${LEVEL_WORD[r.level]} isn’t linked to a Jira work item`, 'type');
  await deleteItemLink(env.db, r.rlType, r.rlId);
  if (r.rlType === 'PROJECT') await env.db.update(schema.jiraProjectLinks).set({ epicKey: null }).where(eq(schema.jiraProjectLinks.projectId, r.projectId));
  await log({ env, projectId: r.projectId }, { event: `Unlinked ${LEVEL_WORD[r.level]} ${quoted(r.name)} from ${link.jiraKey}. Nothing was deleted in Jira`, result: 'ok' });
}

export async function listProjectObjectLinks(env: Env, projectId: number): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const l of (await projectItemLinks(env.db, projectId)).sort((a, b) => a.id - b.id)) out[`${l.rlType}:${l.rlId}`] = l.jiraKey;
  return out;
}

