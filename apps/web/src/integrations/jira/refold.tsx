import { useQuery } from '@tanstack/react-query';
import { CloudUpload } from 'lucide-react';
import { api } from '../../api';
import { post } from '../../data/hooks';

export interface JiraOverviewConcept { key: string; prototype: string; refold: string; location: string; /** Keys of the bindings that carry this concept; empty = Refold actions or local. */ bindingKeys?: string[] }
export interface JiraOverviewConfig {
  configId: string; scope: 'workspace' | 'project'; projectId?: number; projectName?: string;
  pushStatus: 'synced' | 'local-only' | 'error'; missingFields: string[]; lastPushedAt: string | null; error?: string;
}
export interface ProjectBinding { key: string; kind: 'field' | 'workflow'; label: string; expectedName: string; boundId: string | null; boundName: string | null }
export interface JiraOverview {
  mode: 'mock' | 'live'; backend: 'fake' | 'refold';
  connection: { connectionId: string; site: string; identifier: string; profileName: string; status: string; connectedAt: string } | null;
  project?: { id: string; name: string } | null; bindings?: ProjectBinding[];
  concepts: JiraOverviewConcept[]; configs: JiraOverviewConfig[]; actionsAvailable: string[];
}

export const OVERVIEW_KEY = ['refold', 'jira-overview'];
/** GET /app/refold/jira/overview. A 404 means the server doesn't have the Refold-backed Jira half yet. */
export const useJiraOverview = () => useQuery({ queryKey: OVERVIEW_KEY, retry: false, queryFn: () => api<JiraOverview>('/app/refold/jira/overview') });
/** Returns `{configs}` only; callers refetch the overview afterwards. */
export const pushJiraConfigs = () => post<{ configs: JiraOverviewConfig[] }>('/app/refold/jira/push');
export const overviewUnavailable = (e: unknown) => /HTTP 404|not found/i.test((e as Error)?.message ?? '');

/** Small muted caption that says where a Jira concept lives in the app's Refold user-config. */
export function RefoldCaption({ where, className }: { where: string; className?: string }) {
  return <p className={`jr-refold-cap${className ? ` ${className}` : ''}`} data-testid="refold-caption"><CloudUpload size={12} aria-hidden />Saved to Refold config · <code>{where}</code></p>;
}
