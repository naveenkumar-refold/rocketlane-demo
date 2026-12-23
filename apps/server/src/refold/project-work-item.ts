import { NO_WORK_ITEM, type ProjectItemMode } from '@rl/shared';
import { badRequest, RlError } from '../lib/errors.js';
import type { RefoldEnv } from './env.js';
import { badWorkflowOutput, callRefoldWorkflow, getStructure, needWorkflow, workflowContext } from './jira-structure.js';

/**
 * A project's own Jira work item (Project settings → Jira; in the Rocketlane app, the project's Jira tab), for one space for all projects
 * when the admin's "Project Work Item Mode" lets the project owner link one (link_existing, owner_decides). The chosen work item's id
 * is kept in the Rocketlane project custom field "Jira Work Item ID" (object type PROJECT); clearing it unlinks the project.
 */
export const JIRA_WORK_ITEM_FIELD = 'Jira Work Item ID';
const OWNER_MODES: ProjectItemMode[] = ['link_existing', 'owner_decides'];
/** A Jira work item id: digits. */
const WORK_ITEM_ID = /^\d{1,20}$/;

/** Reads and writes the field on one Rocketlane project. Errors are RlErrors the screen can show. */
export interface ProjectFieldStore {
  read(projectId: string): Promise<string | null>;
  write(projectId: string, value: string | null): Promise<void>;
}

export const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
export const fieldMissing = () => new RlError(409, 'CONFLICT', `Rocketlane has no project field "${JIRA_WORK_ITEM_FIELD}". Add it as a text field of projects in Rocketlane's settings.`);

/** The Refold workflow that reads and writes the field (through Refold's Rocketlane connection). */
export const WORK_ITEM_WORKFLOW = 'Rocketlane Jira Work Item ID API';

/**
 * Through the Refold workflow "Rocketlane Jira Work Item ID API" (run synchronously): payload { action: "get" | "set", project_id,
 * work_item_id }, answer { ok: true, work_item_id } or { ok: false, error: { code, message } } with code BAD_REQUEST, FIELD_MISSING,
 * NOT_FOUND, UNAUTHORIZED or UPSTREAM_ERROR. So the app needs no Rocketlane API key of its own. The workflow creates the field when it is
 * missing; FIELD_MISSING is still handled, for an older workflow.
 */
export function refoldWorkflowFieldStore(env: RefoldEnv): ProjectFieldStore {
  const run = async (payload: { action: 'get' | 'set'; project_id: string; work_item_id: string | null }): Promise<string | null> => {
    const ctx = await workflowContext(env);
    const w = needWorkflow(ctx, WORK_ITEM_WORKFLOW);
    const out = await callRefoldWorkflow(ctx.client, ctx.acct, ctx.projectId, w, payload) as { ok?: unknown; work_item_id?: unknown; error?: { code?: unknown; message?: unknown } } | null;
    if (!out || typeof out !== 'object' || typeof out.ok !== 'boolean') throw badWorkflowOutput(w.name, 'no { ok } answer');
    if (!out.ok) {
      const code = String(out.error?.code ?? ''), message = String(out.error?.message ?? '') || `The Refold workflow "${w.name}" failed`;
      if (code === 'FIELD_MISSING') throw fieldMissing();
      if (code === 'BAD_REQUEST') throw badRequest(message);
      if (code === 'NOT_FOUND') throw new RlError(404, 'NOT_FOUND', message);
      throw new RlError(502, 'UPSTREAM_ERROR', message);
    }
    const v = out.work_item_id;
    return v == null || String(v).trim() === '' ? null : String(v).trim();
  };
  return {
    read: (projectId) => run({ action: 'get', project_id: projectId, work_item_id: null }),
    write: async (projectId, value) => { await run({ action: 'set', project_id: projectId, work_item_id: value }); },
  };
}

export interface ProjectWorkItemView {
  rlProjectId: string;
  /** The admin's choice applies to this project: one space for all projects, with a real Project Work Type. */
  applies: boolean;
  mode: ProjectItemMode;
  /** The owner picks (link_existing, owner_decides). */
  ownerPicks: boolean;
  spaceId: string;
  /** Project Work Type id ({T}); the picker searches this type. */
  workTypeId: string;
  /** one_for_all: the shared item's id. */
  sharedId: string;
  /** This project's "Jira Work Item ID", or null (not linked). */
  linkedId: string | null;
  /** Why the field could not be read (no API key, no such field, API error); the rest of the view still holds. */
  fieldError: string | null;
}

/** The workspace's choice (default config, read through `env`) and this project's linked item. */
export async function getProjectWorkItem(env: RefoldEnv, fields: ProjectFieldStore, rlProjectId: string): Promise<ProjectWorkItemView> {
  const st = await getStructure(env);
  const p = st.projectItem;
  // Not for a project's own space (each project its own space): the space stands for the project there.
  const applies = !env.scope && !!p.available && !!st.saved.space && !!st.saved.project && st.saved.project !== NO_WORK_ITEM;
  const view: ProjectWorkItemView = {
    rlProjectId, applies, mode: p.mode, ownerPicks: applies && OWNER_MODES.includes(p.mode), spaceId: st.saved.space, workTypeId: applies ? st.saved.project : '',
    sharedId: p.sharedId, linkedId: null, fieldError: null,
  };
  if (!view.ownerPicks) return view;
  try { view.linkedId = await fields.read(rlProjectId); } catch (e) {
    if (!(e instanceof RlError)) throw e;
    view.fieldError = e.message;
  }
  return view;
}

/** Links (an id) or unlinks (null) the project's own work item. Only while the admin lets owners pick. */
export async function setProjectWorkItem(env: RefoldEnv, fields: ProjectFieldStore, rlProjectId: string, body: unknown): Promise<ProjectWorkItemView> {
  const id = (body as { id?: unknown } | null)?.id;
  if (id !== null && (typeof id !== 'string' || !WORK_ITEM_ID.test(id.trim()))) throw badRequest('id must be a Jira work item id, or null to unlink', 'id');
  const cur = await getProjectWorkItem(env, fields, rlProjectId);
  if (!cur.ownerPicks) throw new RlError(409, 'CONFLICT', 'Your admin set up Jira so that project owners don’t pick the work item.');
  await fields.write(rlProjectId, id === null ? null : id.trim());
  return { ...cur, linkedId: id === null ? null : id.trim(), fieldError: null };
}
