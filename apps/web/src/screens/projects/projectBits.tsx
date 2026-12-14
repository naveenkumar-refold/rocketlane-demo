import { Avatar, AvatarGroup } from '../../ui/Avatar';
import { phaseColor } from '../../ui/colors';
import type { ChevronState } from '../../ui/PhaseChevrons';
import { useGet } from '../../data/hooks';
import type { ProjectDetail, StatusInfo } from '../../data/types';
import { JiraChip } from '../../integrations/jira/common';
import { useJira } from '../../integrations/jira/rpc';
import './projects.css';

export interface ProjectRow {
  projectId: number; name: string; status: StatusInfo; customer: { companyId: number; name: string } | null; logo: { text: string; color: string };
  currentPhases: Array<{ phaseId: number; name: string; index: number }>; progress: { completed: number; inProgress: number; total: number };
  phaseStates: ChevronState[]; startDate?: string; dueDate?: string;
}

export function ProjectAvatar({ p, size = 32 }: { p: Pick<ProjectRow, 'name' | 'logo' | 'customer'>; size?: number }) {
  return <Avatar name={p.customer?.name ?? p.name} text={p.logo.text} color={p.logo.color} size={size} square />;
}

/** One chevron per phase in that phase's colour: solid when done, tinted when in progress, outlined when not started. */
export function PhaseSteps({ states }: { states: ChevronState[] }) {
  const done = states.filter((s) => s === 'done').length;
  return (
    <span className="phase-steps" role="img" aria-label={`${done} of ${states.length} phases complete`}>
      {states.map((s, i) => (
        <svg key={i} width="12" height="18" viewBox="0 0 12 18" aria-hidden>
          <path d="M2 2l7 7-7 7" fill="none" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" stroke={s === 'todo' ? '#d4d8df' : phaseColor(i)} opacity={s === 'progress' ? 0.55 : 1} />
        </svg>
      ))}
    </span>
  );
}

/** Team avatars for a project (one cached detail query per project). */
export function ProjectTeam({ projectId, size = 24, max = 3 }: { projectId: number; size?: number; max?: number }) {
  const q = useGet<ProjectDetail>(['project', String(projectId)], `/app/projects/${projectId}`);
  const people = q.data ? [...q.data.team.internal, ...q.data.team.customers].map((p) => ({ name: p.name })) : [];
  if (!people.length) return <span className="tbl-dash">—</span>;
  return <AvatarGroup people={people} max={max} size={size} />;
}

/** Jira chip for a linked project (epic key, else space key). Renders nothing when not linked. */
export function ProjectJiraKey({ projectId }: { projectId: number }) {
  const q = useJira('getProjectLink', [projectId], { staleTime: 15_000 });
  const l = q.data;
  if (!l) return null;
  return <JiraChip>{l.epicKey ?? l.spaceKey}</JiraChip>;
}
