import { and, eq, isNull } from 'drizzle-orm';
import type { LinkProjectOptions, Mapping, ProjectLink, ProjectLinkPreview } from '@rl/shared';
import { schema, type DB } from '../../db/client.js';
import { badRequest } from '../../lib/errors.js';
import { connectionRow, getEnv, type Env } from './env.js';
import { cancelJobsOf, enqueueExistingTasks } from './jobs.js';
import {
  canWriteJira, deleteLinksOfProject, getItemLink, getMappingById, getProjectLinkRow, insertItemLink, loadPCtx, log, phaseMapped, projectMapped, rowToMapping, touch,
} from './links.js';
import { actingName, actorLabel, createWorkItemFor, describeFailure } from './sync.js';
import { integrationUser } from './env.js';
import { jiraBackend } from './backend.js';

const quoted = (s: string) => `“${s}”`;

/** The mapping that applies to a project: the workspace mapping (setup 1) or the project's own (setup 2). */
export async function resolveMapping(db: DB, projectId: number): Promise<Mapping | null> {
  const conn = await connectionRow(db);
  if (!conn) return null;
  if (conn.setup === 'single') {
    const r = await db.query.jiraMappings.findFirst({ where: and(eq(schema.jiraMappings.connectionId, conn.id), eq(schema.jiraMappings.scope, 'workspace')) });
    return r ? rowToMapping(r) : null;
  }
  if (conn.setup === 'per_project') {
    const r = await db.query.jiraMappings.findFirst({ where: and(eq(schema.jiraMappings.scope, 'project'), eq(schema.jiraMappings.projectId, projectId)) });
    return r ? rowToMapping(r) : null;
  }
  return null;
}

async function existingTaskCount(db: DB, projectId: number): Promise<number> {
  const rows = await db.select({ id: schema.tasks.id, archived: schema.tasks.archived }).from(schema.tasks).where(eq(schema.tasks.projectId, projectId));
  return rows.filter((r) => !r.archived).length;
}

function tasksSentence(n: number, m: Mapping): string {
  if (n === 0) return 'It has no existing tasks.';
  const noun = n === 1 ? '1 existing task' : `${n} existing tasks`;
  const out = m.rules?.out?.mode;
  if (out === 'none') return `Its ${noun} won’t be created as work items: the sync rules create none.`;
  if (out === 'all') return `Its ${noun} will be created as work items.`;
  return `Its ${noun} will be created as work items if they meet sync rules.`;
}

export async function previewProjectLink(env: Env, projectId: number): Promise<ProjectLinkPreview> {
  const db = env.db;
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  if (!project) throw badRequest('Unknown project', 'projectId');
  const conn = await connectionRow(db);
  const count = await existingTaskCount(db, projectId);
  const none = (reason: string, setup: ProjectLinkPreview['setup'] = (conn?.setup as any) ?? null): ProjectLinkPreview =>
    ({ canLink: false, reason, setup, summaryLine: '', existingTaskCount: count, epicChoice: null });
  if (!conn || conn.status !== 'connected') return none("Jira isn't connected");
  if (!conn.setup) return none('Choose how projects connect to Jira first');
  if (await getProjectLinkRow(db, projectId)) return none('This project is already linked to Jira');
  const m = await resolveMapping(db, projectId);
  if (!m || !m.spaceKey) {
    return none(conn.setup === 'single' ? 'The workspace mapping isn’t saved yet. Ask an admin to finish it' : 'Set up Jira first: choose a space and save the mapping');
  }
  const s = m.structure, space = m.spaceKey, name = project.name;
  const tail = tasksSentence(count, m);
  let line: string;
  let epicChoice: ProjectLinkPreview['epicChoice'] = null;
  let reason: string | undefined;
  if (conn.setup === 'per_project') {
    line = phaseMapped(m)
      ? `Links to ${space}, creates ${/^[aeiou]/i.test(s.phase) ? 'an' : 'a'} ${s.phase} for each phase. ${tail}`
      : `Links to ${space}. ${tail}`;
    if (phaseMapped(m) && !canWriteJira(m)) reason = 'This mapping only reads from Jira, so it can’t create work items for phases';
  } else if (!projectMapped(m)) {
    line = `Links to ${space}, with no work item for the project itself. ${tail}`;
  } else {
    const t = s.project;
    switch (s.whichEpic ?? 'create') {
      case 'create':
        line = `Links to ${space}, creates the ${t} '${name}'. ${tail}`;
        epicChoice = { allowed: ['create'], default: 'create' };
        if (!canWriteJira(m)) reason = `This mapping only reads from Jira, so it can’t create the ${t}`;
        break;
      case 'link':
        line = `Links to ${space} and uses an existing ${t} you pick. ${tail}`;
        epicChoice = { allowed: ['link'], default: 'link' };
        break;
      case 'decide':
        line = `Links to ${space}, creates the ${t} '${name}' unless you pick an existing one. ${tail}`;
        epicChoice = { allowed: canWriteJira(m) ? ['create', 'link'] : ['link'], default: canWriteJira(m) ? 'create' : 'link' };
        break;
      default: {
        const fixed = s.fixedEpicKey ? await (await jiraBackend(db)).getWorkItem(s.fixedEpicKey) : undefined;
        line = `Links to ${space}, puts its work under the ${t} ${s.fixedEpicKey ?? ''}${fixed ? ` '${fixed.summary}'` : ''}. ${tail}`;
      }
    }
  }
  return { canLink: !reason, ...(reason ? { reason } : {}), setup: conn.setup as any, summaryLine: line, existingTaskCount: count, epicChoice };
}

export async function toProjectLink(env: Env, projectId: number): Promise<ProjectLink | null> {
  const db = env.db;
  const l = await getProjectLinkRow(db, projectId);
  if (!l) return null;
  const jira = await jiraBackend(db);
  const space = await jira.getSpace(l.spaceKey).catch(() => undefined);
  const epic = l.epicKey ? await jira.getCachedWorkItem(l.epicKey) : undefined;
  const conn = await connectionRow(db);
  return {
    projectId, spaceKey: l.spaceKey, spaceLabel: space ? `[${space.key}] ${space.name}` : l.spaceKey, epicKey: l.epicKey, epicSummary: epic?.summary ?? null,
    status: conn?.status === 'connected' ? (l.status as 'linked' | 'paused') : 'paused', linkedAt: l.linkedAt, lastSyncedAt: l.lastSyncedAt, mappingId: l.mappingId,
  };
}

/** Validate an existing Epic (project level) and return it. */
async function requireEpic(m: Mapping, key: string | undefined | null) {
  if (!key) throw badRequest('Pick the existing work item to use', 'existingEpicKey');
  const item = await (await jiraBackend(getEnv().db)).getWorkItem(key);
  if (!item || item.spaceKey !== m.spaceKey) throw badRequest(`${key} isn’t a work item in ${m.spaceKey}`, 'existingEpicKey');
  if (item.type !== m.structure.project) throw badRequest(`${key} is a ${item.type}, but projects map to ${m.structure.project}`, 'existingEpicKey');
  return item;
}

export async function linkProject(env: Env, projectId: number, opts: LinkProjectOptions): Promise<ProjectLink> {
  const db = env.db;
  const pre = await previewProjectLink(env, projectId);
  if (!pre.canLink) throw badRequest(pre.reason ?? "This project can't be linked", 'projectId');
  if (opts?.existingTasks !== 'create' && opts?.existingTasks !== 'skip') throw badRequest("existingTasks must be 'create' or 'skip'", 'existingTasks');
  const m = (await resolveMapping(db, projectId))!;
  const conn = (await connectionRow(db))!;
  const project = (await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) }))!;

  // Decide the project-level choice before writing anything.
  let epicMode: 'create' | 'link' | 'fixed' | null = null;
  let existing: Awaited<ReturnType<typeof requireEpic>> | null = null;
  if (conn.setup === 'single' && projectMapped(m)) {
    const w = m.structure.whichEpic ?? 'create';
    epicMode = w === 'decide' ? (opts.epicMode ?? 'create') : w === 'fixed' ? 'fixed' : w;
    if (epicMode === 'link') existing = await requireEpic(m, opts.existingEpicKey);
    if (epicMode === 'fixed') {
      if (!m.structure.fixedEpicKey) throw badRequest('The mapping has no Epic picked for all projects', 'structure.fixedEpicKey');
      existing = await requireEpic(m, m.structure.fixedEpicKey);
    }
  }

  const now = Date.now();
  await db.insert(schema.jiraProjectLinks).values({
    projectId, mappingId: m.id!, spaceKey: m.spaceKey!, epicKey: null, epicMode, existingTasks: opts.existingTasks, status: 'linked', linkedAt: now, lastSyncedAt: null,
  });
  const pc = (await loadPCtx(env, projectId))!;
  const actor = await integrationUser(db);
  const actorName = opts.actor ? actingName(opts.actor) : actorLabel({ user: actor, source: 'integration' });
  try {
    if (epicMode === 'create') {
      const r = await createWorkItemFor(pc, 'PROJECT', projectId, { source: 'project_link', actorName });
      await db.update(schema.jiraProjectLinks).set({ epicKey: r.item.key }).where(eq(schema.jiraProjectLinks.projectId, projectId));
    } else if (existing) {
      await insertItemLink(db, { rlType: 'PROJECT', rlId: projectId, projectId, jiraKey: existing.key, jiraType: existing.type, spaceKey: existing.spaceKey, source: 'manual' });
      await db.update(schema.jiraProjectLinks).set({ epicKey: existing.key }).where(eq(schema.jiraProjectLinks.projectId, projectId));
    }
  } catch (e: any) {
    await deleteLinksOfProject(db, projectId);
    const d = describeFailure(e, { type: m.structure.project, name: project.name, space: m.spaceKey!, verb: 'create' });
    await log(pc, { event: d.event, result: 'failed', guidance: d.guidance });
    throw badRequest(`${d.event}. ${d.guidance}`, 'projectId');
  }
  await log(pc, { event: `Linked project ${quoted(project.name)} to ${m.spaceKey}${epicMode === 'create' ? ` and created ${m.structure.project} ${quoted(project.name)}` : ''}`, result: 'ok' });

  // Setup 2: the mapped phases become work items first, so tasks can go under them.
  if (conn.setup === 'per_project' && phaseMapped(m) && canWriteJira(m)) {
    const phases = await db.select().from(schema.phases).where(eq(schema.phases.projectId, projectId));
    for (const ph of phases.sort((a, b) => a.position - b.position || a.id - b.id)) {
      try { await createWorkItemFor(pc, 'PHASE', ph.id, { source: 'project_link', actorName }); } catch (e: any) {
        const d = describeFailure(e, { type: m.structure.phase, name: ph.name, space: m.spaceKey!, verb: 'create' });
        await log(pc, { event: d.event, result: 'failed', guidance: d.guidance, retryable: true, payload: { kind: 'sync_object', projectId, rlType: 'PHASE', rlId: ph.id } });
      }
    }
  }

  if (opts.existingTasks === 'create' && canWriteJira(m)) {
    const tasks = (await db.select().from(schema.tasks).where(and(eq(schema.tasks.projectId, projectId), eq(schema.tasks.archived, false), isNull(schema.tasks.parentTaskId))))
      .sort((a, b) => a.id - b.id);
    await enqueueExistingTasks(env, projectId, tasks.map((t) => t.id), pre.existingTaskCount, actorName);
  }
  await touch(env, { projectId });
  return (await toProjectLink(env, projectId))!;
}

export async function unlinkProject(env: Env, projectId: number): Promise<void> {
  const db = env.db;
  const l = await getProjectLinkRow(db, projectId);
  if (!l) return;
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  await cancelJobsOf(env, projectId);
  await deleteLinksOfProject(db, projectId);
  await log({ env, projectId }, { event: `Unlinked project ${quoted(project?.name ?? String(projectId))} from ${l.spaceKey}. Nothing was deleted in Jira`, result: 'ok' });
}

export { getItemLink, getMappingById };
