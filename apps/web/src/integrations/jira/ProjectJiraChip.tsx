import { Link } from 'react-router-dom';
import { Tooltip } from '../../ui/Tooltip';
import { JiraMark } from '../../ui/BrandIcons';
import { Dot, fmtAgo, type Tone } from './common';
import { useJira } from './rpc';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Project header chip: shown only when the project is linked. Jira diamond + space / Epic key, with a sync-state dot:
 * green = syncing, amber = paused (Jira disconnected), red = recent failures in this project.
 * One getProjectLink call; the failure check reads the (cached) error log only once the project is known to be linked.
 */
export function ProjectJiraChip({ projectId }: { projectId: number }) {
  const link = useJira('getProjectLink', [projectId], { staleTime: 10_000 });
  const logs = useJira('listLogs', [{ filter: 'errors', limit: 30 }], { enabled: Boolean(link.data), staleTime: 30_000 });
  const l = link.data;
  if (!l) return null;
  const failed = (logs.data?.items ?? []).filter((x) => x.projectId === projectId && x.result === 'failed' && !x.retriedAt && Date.now() - x.at < DAY).length;
  const tone: Tone = l.status === 'paused' ? 'warn' : failed > 0 ? 'bad' : 'ok';
  const state = tone === 'warn' ? 'Paused: Jira isn’t connected' : tone === 'bad' ? `${failed} recent sync ${failed === 1 ? 'failure' : 'failures'}` : 'Syncing';
  return (
    <Tooltip label={`${l.spaceLabel}${l.epicKey ? ` · ${l.epicKey}` : ''} · ${state}${l.lastSyncedAt ? ` · synced ${fmtAgo(l.lastSyncedAt)}` : ''}`} side="bottom">
      <Link className="jr-hchip" to={`/projects/${projectId}/settings/jira`} data-testid="project-jira-chip" aria-label={`Jira: ${l.spaceKey}, ${state}`}>
        <JiraMark size={13} />{l.epicKey ?? l.spaceKey}<Dot tone={tone} />
      </Link>
    </Tooltip>
  );
}
