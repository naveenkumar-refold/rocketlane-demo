import { useQuery } from '@tanstack/react-query';
import type { ProjectItemMode, SetupMode } from '@rl/shared';
import { api } from '../api';

/** GET /app/rl/connection (and PUT /app/rl/setup): the app installation's Refold + Jira state, from the app's server actions. */
export interface RlConnectionView {
  linkedAccountId: string;
  refold: { configured: boolean; error: string | null };
  jira: { status: 'connected' | 'disconnected' | 'not_connected'; site: string | null; account: string | null; connectionId: string | null };
  setup: SetupMode | null;
  /** The linked account's Jira webhook (absent from an older server). */
  webhook?: RlJiraWebhook;
}
export interface RlJiraWebhook { status: 'off' | 'not_connected' | 'needs_admin' | 'active' | 'failed'; url: string | null; jql: string | null; id: number | null; error: string | null; skipped?: string[] }

export const CONNECTION_KEY = ['rl-app', 'connection'];
/** The connection reply drives the whole app: check its shape, so an unexpected reply is a readable error, not a crash. */
function checkView(v: unknown): RlConnectionView {
  const o = v as Partial<RlConnectionView> | null;
  if (!o || typeof o !== 'object' || !o.refold || typeof o.refold !== 'object' || !o.jira || typeof o.jira !== 'object') {
    const shape = typeof v === 'string' ? `text "${v.slice(0, 120)}"` : JSON.stringify(v)?.slice(0, 200);
    throw new Error(`The app's server action returned an unexpected connection reply: ${shape}`);
  }
  return o as RlConnectionView;
}
export const getConnection = async () => checkView(await api<unknown>('/app/rl/connection'));
export const useRlConnection = () => useQuery({ queryKey: CONNECTION_KEY, queryFn: getConnection, retry: false });
export const saveSetup = async (setup: SetupMode) => checkView(await api<unknown>('/app/rl/setup', { method: 'PUT', json: { setup } }));

/** GET /app/rl/project and POST /app/rl/project/link (project tab; the transport adds rl_project): the project's own Refold config. */
export interface RlProjectLink { rlProjectId: string; configId: string; linked: boolean; linkedAt: string | null }
export const PROJECT_LINK_KEY = ['rl-app', 'project-link'];
export const getProjectLink = () => api<RlProjectLink>('/app/rl/project');
export const linkProject = () => api<RlProjectLink>('/app/rl/project/link', { method: 'POST', json: {} });

/** One space for all projects: the project's own Jira work item (Rocketlane project field "Jira Work Item ID"). */
export interface RlProjectWorkItem {
  rlProjectId: string; applies: boolean; mode: ProjectItemMode; ownerPicks: boolean; spaceId: string; workTypeId: string; sharedId: string;
  linkedId: string | null; fieldError: string | null;
}
export const PROJECT_WORK_ITEM_KEY = ['rl-app', 'project-work-item'];
export const getProjectWorkItem = () => api<RlProjectWorkItem>('/app/rl/project/work-item');
export const setProjectWorkItem = (id: string | null) => api<RlProjectWorkItem>('/app/rl/project/work-item', { method: 'PUT', json: { id } });
