import { NO_WORK_ITEM, type ProjectItemMode } from '@rl/shared';
import { badRequest, RlError } from '../lib/errors.js';
import type { RefoldEnv } from './env.js';
import { getStructure } from './jira-structure.js';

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

/**
 * Through Rocketlane's public API (the app's installation setting "Rocketlane API key"): GET /1.0/fields finds the field by its label,
 * GET /1.0/projects/{id} reads it, PUT /1.0/projects/{id} `{ fields: [{ fieldId, fieldValue }] }` writes it (null clears it).
 */
export function rocketlaneApiFieldStore(o: { baseUrl: string; apiKey: string | null; fetch?: typeof fetch }): ProjectFieldStore {
  const f = o.fetch ?? fetch;
  const base = o.baseUrl.replace(/\/+$/, '');
  let fieldId: number | null = null;
  const call = async (method: string, path: string, body?: unknown) => {
    if (!o.apiKey) throw new RlError(409, 'CONFLICT', 'Add a Rocketlane API key in the Jira app’s settings (Rocketlane → Apps), so the app can save the project’s Jira work item.');
    let res: Response;
    try {
      res = await f(`${base}${path}`, { method, headers: { 'api-key': o.apiKey, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new RlError(502, 'UPSTREAM_ERROR', `Could not reach Rocketlane's API: ${(e as Error).message}`);
    }
    const text = await res.text();
    if (!res.ok) {
      const why = res.status === 401 || res.status === 403 ? 'the Rocketlane API key was refused' : `HTTP ${res.status}`;
      throw new RlError(502, 'UPSTREAM_ERROR', `Rocketlane's API answered ${path.split('?')[0]}: ${why}.`);
    }
    return text ? JSON.parse(text) : null;
  };
  const findField = async (): Promise<number> => {
    if (fieldId != null) return fieldId;
    let token: string | undefined;
    for (let page = 0; page < 20; page++) {
      const r = await call('GET', `/1.0/fields?pageSize=100${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`) as { data?: any[]; pagination?: { hasMore?: boolean; nextPageToken?: string } } | null;
      const hit = (r?.data ?? []).find((x) => norm(x.objectType) === 'project' && norm(x.fieldLabel) === norm(JIRA_WORK_ITEM_FIELD));
      if (hit) return (fieldId = Number(hit.fieldId));
      token = r?.pagination?.nextPageToken;
      if (!r?.pagination?.hasMore || !token) break;
    }
    throw fieldMissing();
  };
  return {
    async read(projectId) {
      const id = await findField();
      const p = await call('GET', `/1.0/projects/${encodeURIComponent(projectId)}`) as { fields?: Array<{ fieldId?: unknown; fieldValue?: unknown }> } | null;
      const v = p?.fields?.find((x) => Number(x.fieldId) === id)?.fieldValue;
      return v == null || String(v).trim() === '' ? null : String(v).trim();
    },
    async write(projectId, value) {
      const id = await findField();
      await call('PUT', `/1.0/projects/${encodeURIComponent(projectId)}`, { fields: [{ fieldId: id, fieldValue: value }] });
    },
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
