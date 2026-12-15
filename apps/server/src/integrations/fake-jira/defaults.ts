import type { FieldMapRow, Level, Mapping, SetupMode, Structure, ValueMap } from '@rl/shared';
import type { DB } from '../../db/client.js';
import { jiraBackend } from './backend.js';

/** Default mapping per the functional reference (§7 structure, §8 field mapping, §9 rules) and the prototype's VSETS. */

const row = (rlField: string, rlLabel: string, direction: FieldMapRow['direction'], jiraField: string, jiraLabel: string): FieldMapRow =>
  ({ rlField, rlLabel, direction, jiraField, jiraLabel });

export const projectRows = (): FieldMapRow[] => [
  row('projectName', 'Project name', 'both', 'summary', 'Summary'),
  row('owner', 'Project owner', 'both', 'assignee', 'Assignee'),
  row('dueDate', 'Project due date', 'both', 'duedate', 'Due date'),
];
export const phaseRows = (): FieldMapRow[] => [
  row('phaseName', 'Phase name', 'both', 'summary', 'Summary'),
  row('startDate', 'Start date', 'rl2j', 'startdate', 'Start date'),
  row('dueDate', 'Due date', 'both', 'duedate', 'Due date'),
];
export const taskRows = (): FieldMapRow[] => [
  row('taskName', 'Task name', 'both', 'summary', 'Summary'),
  row('description', 'Description', 'rl2j', 'description', 'Description'),
  row('status', 'Status', 'both', 'status', 'Status'),
  row('assignee', 'Assignee', 'both', 'assignee', 'Assignee'),
  row('dueDate', 'Due date', 'both', 'duedate', 'Due date'),
  row('startDate', 'Start date', 'rl2j', 'startdate', 'Start date'),
];

export const RL_STATUSES = ['To do', 'In progress', 'Blocked', 'Completed'];
export const RL_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];

export function defaultPriorityMap(): ValueMap {
  return {
    j2r: { Highest: 'Critical', High: 'High', Medium: 'Medium', Low: 'Low', Lowest: 'Low' },
    r2j: { Critical: 'Highest', High: 'High', Medium: 'Medium', Low: 'Low' },
    miss: 'skip',
  };
}

/** Status value map; Jira side follows each status's category (Blocked has its own Rocketlane value). */
export function defaultStatusMap(jira: Array<{ name: string; category: string }>): ValueMap {
  const names = new Set(jira.map((j) => j.name));
  const j2r: Record<string, string> = {};
  for (const j of jira) {
    j2r[j.name] = j.name === 'Blocked' ? 'Blocked' : j.category === 'Done' ? 'Completed' : j.category === 'In Progress' ? 'In progress' : 'To do';
  }
  const pick = (want: string, fallback: string) => (names.has(want) || !jira.length ? want : fallback);
  const r2j = {
    'To do': pick('To Do', 'To Do'), 'In progress': pick('In Progress', 'In Progress'),
    Blocked: names.has('Blocked') || !jira.length ? 'Blocked' : 'In Progress', Completed: pick('Done', 'Done'),
  };
  return { j2r, r2j, miss: 'skip' };
}

export async function buildDefaultMapping(db: DB, setup: SetupMode, scope: 'workspace' | 'project', spaceKey: string | null): Promise<Mapping> {
  const jira = await jiraBackend(db);
  const space = spaceKey ? await jira.getSpace(spaceKey) : undefined;
  const types = space ? await jira.listWorkTypes(space.key) : [];
  const atLevel = (lv: number) => types.filter((t) => t.level === lv).map((t) => t.name);
  const pickFirst = (names: string[], prefer: string[], fallback: string) => prefer.find((p) => names.includes(p)) ?? names[0] ?? fallback;
  const epic = pickFirst(atLevel(1), ['Epic'], 'Epic');
  const hasEpic = !space || atLevel(1).length > 0;
  const task = pickFirst(atLevel(0), ['Story', 'Task'], 'Story');
  const sub = pickFirst(atLevel(-1), ['Sub-task', 'Subtask'], 'Sub-task');

  const structure: Structure = setup === 'per_project'
    ? { project: 'space', phase: hasEpic ? epic : 'phase', task, subtask: sub }
    : hasEpic
      ? { project: epic, whichEpic: 'create', fixedEpicKey: null, phase: 'phase', task, subtask: sub }
      : { project: 'none', phase: 'phase', task, subtask: sub };

  const statuses = space ? await jira.listStatuses(space.key) : [
    { name: 'To Do', category: 'To Do' }, { name: 'In Progress', category: 'In Progress' }, { name: 'In Review', category: 'In Progress' },
    { name: 'Blocked', category: 'In Progress' }, { name: 'Done', category: 'Done' },
  ];
  const fieldMaps: Partial<Record<Level, FieldMapRow[]>> = {};
  if (setup === 'single' && structure.project !== 'none') fieldMaps.project = projectRows();
  if (structure.phase !== 'phase') fieldMaps.phase = phaseRows();
  fieldMaps.task = taskRows();
  if (structure.subtask !== 'skip') fieldMaps.subtask = taskRows().filter((r) => ['taskName', 'status', 'assignee', 'dueDate'].includes(r.rlField));

  const valueMaps: Mapping['valueMaps'] = {
    'task:status': defaultStatusMap(statuses),
    'task:priority': defaultPriorityMap(),
  };
  if (fieldMaps.subtask) valueMaps['subtask:status'] = defaultStatusMap(statuses);

  return {
    id: null, scope, projectId: null, spaceKey, structure, direction: 'both', fieldMaps, valueMaps,
    rules: {
      out: { mode: 'cond', root: { logic: 'or', items: [{ field: 'phase', op: 'is', value: 'Engineering setup' }, { field: 'status', op: 'is', value: 'Ready for engineering' }] } },
      in: { enabled: false, mode: 'all', root: { logic: 'and', items: [] }, targetPhase: 'Engineering setup' },
    },
    updatedAt: null,
  };
}
