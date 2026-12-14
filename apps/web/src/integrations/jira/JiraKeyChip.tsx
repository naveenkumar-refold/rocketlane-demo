import type { RlObjectType } from '@rl/shared';
import { JiraChip } from './common';
import { useJira } from './rpc';

/** Jira key chip (blue diamond + key) for a linked task in the project List / Board / Plan views. One query per project, shared by every chip. */
export function JiraKeyChip({ taskId, projectId, type = 'TASK' }: { taskId: number; projectId: number; type?: RlObjectType }) {
  const q = useJira('listProjectObjectLinks', [projectId], { staleTime: 10_000 });
  const key = q.data?.[`${type}:${taskId}`];
  return key ? <JiraChip className="jr-chip-list">{key}</JiraChip> : null;
}
