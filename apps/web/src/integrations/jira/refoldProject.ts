import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { ProjectBinding } from './refold';

export interface ProjectField {
  id: string; name: string; type: string; required: boolean; hidden: boolean; helpText?: string; page?: string;
  multiple: boolean; options: Array<{ value: string; label: string }>; value: unknown; managedBy?: string;
}
export interface ProjectConnection { connectionId: string; identifier?: string; profileName?: string; status?: string; connectedAt?: string }
export interface ProjectApp {
  slug: string; name: string; icon?: string; authType?: string; connected: boolean;
  connections: ProjectConnection[]; selectedConnectionId: string | null; authProfileId: string | null;
}
export interface ProjectWorkflow { id: string; name: string; description?: string; enabled: boolean; associatedApps: string[]; fields: ProjectField[] }
export interface RefoldProjectView {
  mode: 'mock' | 'live';
  lookup: { projectId: string | null; projectName: string };
  found: boolean;
  project: { id: string; name: string; slug: string; environment: string; accessType: string; isPublished: boolean; pages: string[]; updatedAt: string | null } | null;
  configId: string; configExists: boolean; configIds: string[];
  apps: ProjectApp[]; fields: ProjectField[]; workflows: ProjectWorkflow[]; bindings: ProjectBinding[];
  error?: { code: string; message: string };
}
export interface ProjectConfigBody {
  configId?: string; fields?: Record<string, unknown>;
  workflows?: Array<{ id: string; enabled?: boolean; fields?: Record<string, unknown> }>;
  connections?: Record<string, string | null>;
}

export const projectKey = (configId?: string) => ['refold', 'project', configId ?? ''];
/** GET /app/refold/project. A 404 means the server doesn't have the Refold project half yet. */
export const useRefoldProject = (configId?: string) => useQuery({
  queryKey: projectKey(configId), retry: false,
  queryFn: () => api<RefoldProjectView>(`/app/refold/project${configId ? `?configId=${encodeURIComponent(configId)}` : ''}`),
});
export const saveProjectConfig = (body: ProjectConfigBody) => api<RefoldProjectView>('/app/refold/project/config', { method: 'PUT', json: body });
export const setWorkflowEnabled = (id: string, enabled: boolean, configId?: string) =>
  api<RefoldProjectView>(`/app/refold/project/workflows/${encodeURIComponent(id)}`, { method: 'PATCH', json: { enabled, configId } });

/** Writes a fresh view (returned by PUT/PATCH) into the cache under the config it describes. */
export function useSetProjectView() {
  const qc = useQueryClient();
  return (v: RefoldProjectView, requested?: string) => {
    qc.setQueryData(projectKey(requested), v);
    qc.setQueryData(projectKey(v.configId), v);
  };
}

export const projectUnavailable = (e: unknown) => /HTTP 404|not found/i.test((e as Error)?.message ?? '');
