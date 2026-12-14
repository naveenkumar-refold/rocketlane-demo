import type { FieldMapRow, JiraField, Level, Mapping, SetupMode, SpaceHierarchy, Structure, ValueMap } from '@rl/shared';

export interface TypeInfo { name: string; level: number }
export const LEVELS: Level[] = ['project', 'phase', 'task', 'subtask'];
export const LEVEL_LABEL: Record<Level, string> = { project: 'Project', phase: 'Phase', task: 'Task', subtask: 'Subtask' };

export const typesOf = (h: SpaceHierarchy | undefined): TypeInfo[] =>
  Object.entries(h?.levels ?? {}).flatMap(([lv, names]) => names.map((name) => ({ name, level: Number(lv) }))).sort((a, b) => b.level - a.level);

export interface Opt { value: string; label: string; description?: string }
const asOpt = (t: TypeInfo, extra?: string): Opt => ({ value: t.name, label: t.name, description: `Level ${t.level}${extra ?? ''}` });

/** Work type a level maps to, or null when the level has no work item. */
export function mappedType(s: Structure, level: Level): string | null {
  switch (level) {
    case 'project': return s.project === 'none' || s.project === 'space' ? null : s.project;
    case 'phase': return s.phase === 'phase' || s.phase === 'none' ? null : s.phase;
    case 'task': return s.task || null;
    case 'subtask': return s.subtask === 'skip' ? null : s.subtask;
  }
}

/** Options per structure row; only types that can sit directly under the row above (functional reference §7). */
export function structureOptions(types: TypeInfo[], s: Structure, setup: SetupMode) {
  const lvl = (n: string) => types.find((t) => t.name === n)?.level;
  const projL = setup === 'single' && s.project !== 'none' ? lvl(s.project) : undefined;
  const at = (l: number) => types.filter((t) => t.level === l);
  const projectOpts: Opt[] = [
    ...types.filter((t) => t.level >= 0).map((t) => asOpt(t, ' · one per project')),
    { value: 'none', label: 'No work item', description: 'The project isn’t created in Jira; its work goes straight into the space' },
  ];
  const phaseTypes = projL != null ? (projL - 1 >= 0 ? at(projL - 1) : []) : types.filter((t) => t.level >= 0 && t.level <= 1);
  const phaseOpts: Opt[] = [{ value: 'phase', label: 'Stays a phase', description: 'Not created in Jira' }, ...phaseTypes.map((t) => asOpt(t))];
  const phaseL = s.phase !== 'phase' ? lvl(s.phase) : undefined;
  const above = phaseL ?? projL;
  const taskTypes = above != null ? at(above - 1) : types.filter((t) => t.level >= 0 && t.level <= 1);
  const taskOpts: Opt[] = taskTypes.map((t) => asOpt(t));
  const taskL = lvl(s.task);
  const subTypes = taskL === 0 ? at(-1) : [];
  const subOpts: Opt[] = [...subTypes.map((t) => asOpt(t)), { value: 'skip', label: 'Don’t sync subtasks', description: taskL === 0 ? undefined : 'Subtasks need tasks mapped to a level 0 type' }];
  return { projectOpts, phaseOpts, taskOpts, subOpts, projL };
}

/** Make the structure valid after any change (like the mock's fixMap): invalid picks fall back to the first option. */
export function fixStructure(types: TypeInfo[], s0: Structure, setup: SetupMode): Structure {
  if (!types.length) return s0;
  const s = { ...s0 };
  if (setup === 'per_project') s.project = 'space';
  else {
    const o = structureOptions(types, s, setup).projectOpts;
    if (!o.some((x) => x.value === s.project)) s.project = o[0]!.value;
    if (s.project === 'none') { delete s.whichEpic; delete s.fixedEpicKey; } else { s.whichEpic ??= 'create'; if (s.whichEpic !== 'fixed') s.fixedEpicKey = null; }
  }
  let o = structureOptions(types, s, setup);
  if (!o.phaseOpts.some((x) => x.value === s.phase)) s.phase = 'phase';
  o = structureOptions(types, s, setup);
  if (!o.taskOpts.some((x) => x.value === s.task)) s.task = o.taskOpts[0]?.value ?? s.task;
  o = structureOptions(types, s, setup);
  if (!o.subOpts.some((x) => x.value === s.subtask)) s.subtask = o.subOpts[0]!.value;
  return s;
}

// ---- default field rows (mirrors the server's defaults so newly mapped levels start sensible)
const row = (rlField: string, rlLabel: string, direction: FieldMapRow['direction'], jiraField: string, jiraLabel: string): FieldMapRow => ({ rlField, rlLabel, direction, jiraField, jiraLabel });
export const DEFAULT_ROWS: Record<Level, () => FieldMapRow[]> = {
  project: () => [row('projectName', 'Project name', 'both', 'summary', 'Summary'), row('owner', 'Project owner', 'both', 'assignee', 'Assignee'), row('dueDate', 'Project due date', 'both', 'duedate', 'Due date')],
  phase: () => [row('phaseName', 'Phase name', 'both', 'summary', 'Summary'), row('startDate', 'Start date', 'rl2j', 'startdate', 'Start date'), row('dueDate', 'Due date', 'both', 'duedate', 'Due date')],
  task: () => [row('taskName', 'Task name', 'both', 'summary', 'Summary'), row('description', 'Description', 'rl2j', 'description', 'Description'), row('status', 'Status', 'both', 'status', 'Status'), row('assignee', 'Assignee', 'both', 'assignee', 'Assignee'), row('dueDate', 'Due date', 'both', 'duedate', 'Due date'), row('startDate', 'Start date', 'rl2j', 'startdate', 'Start date')],
  subtask: () => DEFAULT_ROWS.task().filter((r) => ['taskName', 'status', 'assignee', 'dueDate'].includes(r.rlField)),
};

export const defaultPriorityMap = (): ValueMap => ({
  j2r: { Highest: 'Critical', High: 'High', Medium: 'Medium', Low: 'Low', Lowest: 'Low' },
  r2j: { Critical: 'Highest', High: 'High', Medium: 'Medium', Low: 'Low' },
  miss: 'skip',
});

/** After a structure change: keep rows of levels that stay mapped, add defaults for new ones, drop the rest. */
export function syncFieldMaps(m: Mapping, setup: SetupMode): Mapping {
  const fieldMaps: Mapping['fieldMaps'] = {};
  const valueMaps = { ...m.valueMaps };
  for (const l of LEVELS) {
    if (!mappedType(m.structure, l)) continue;
    fieldMaps[l] = m.fieldMaps[l] ?? (l === 'project' && setup !== 'single' ? [] : DEFAULT_ROWS[l]());
  }
  if (fieldMaps.subtask && !valueMaps['subtask:status'] && valueMaps['task:status']) valueMaps['subtask:status'] = structuredClone(valueMaps['task:status']);
  for (const k of Object.keys(valueMaps)) if (!fieldMaps[k.split(':')[0] as Level]) delete valueMaps[k];
  return { ...m, fieldMaps, valueMaps };
}

// ---- Rocketlane fields offered in "Add field mapping"
type RlType = 'TEXT' | 'MULTI_LINE_TEXT' | 'DATE' | 'NUMBER' | 'RATING' | 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'SINGLE_USER' | 'MULTIPLE_USER' | 'YES_OR_NO';
export const NATIVE: Record<Level, Array<{ id: string; label: string; type: RlType }>> = {
  project: [{ id: 'projectName', label: 'Project name', type: 'TEXT' }, { id: 'owner', label: 'Project owner', type: 'SINGLE_USER' }, { id: 'dueDate', label: 'Project due date', type: 'DATE' }, { id: 'startDate', label: 'Project start date', type: 'DATE' }],
  phase: [{ id: 'phaseName', label: 'Phase name', type: 'TEXT' }, { id: 'description', label: 'Description', type: 'MULTI_LINE_TEXT' }, { id: 'startDate', label: 'Start date', type: 'DATE' }, { id: 'dueDate', label: 'Due date', type: 'DATE' }],
  task: [{ id: 'taskName', label: 'Task name', type: 'TEXT' }, { id: 'description', label: 'Description', type: 'MULTI_LINE_TEXT' }, { id: 'status', label: 'Status', type: 'SINGLE_CHOICE' }, { id: 'priority', label: 'Priority', type: 'SINGLE_CHOICE' }, { id: 'assignee', label: 'Assignee', type: 'MULTIPLE_USER' }, { id: 'dueDate', label: 'Due date', type: 'DATE' }, { id: 'startDate', label: 'Start date', type: 'DATE' }],
  subtask: [],
};
NATIVE.subtask = NATIVE.task;

/** Same compatibility table as the server's validation (functional reference §8). */
export function compatible(rl: RlType, j: JiraField): { ok: boolean; j2rOnly?: boolean } {
  const t = j.type;
  if (t === 'readonly') return { ok: ['TEXT', 'DATE', 'NUMBER'].includes(rl), j2rOnly: true };
  switch (rl) {
    case 'TEXT': return t === 'string' || t === 'url' ? { ok: true } : t === 'labels' ? { ok: true, j2rOnly: true } : { ok: false };
    case 'MULTI_LINE_TEXT': return { ok: t === 'text' };
    case 'DATE': return { ok: t === 'date' || t === 'datetime' };
    case 'NUMBER': case 'RATING': return { ok: t === 'number' };
    case 'SINGLE_CHOICE': return { ok: ['option', 'radio', 'priority', 'status'].includes(t) };
    case 'MULTIPLE_CHOICE': return { ok: ['multi-option', 'checkboxes', 'labels'].includes(t) };
    case 'SINGLE_USER': case 'MULTIPLE_USER': return { ok: t === 'user' };
    case 'YES_OR_NO': return { ok: t === 'checkboxes' || (t === 'option' && (j.options?.length ?? 0) <= 2) };
  }
}
export type { RlType };

export const DIRECTION_LABEL = {
  both: { label: 'Both ways', glyph: '⇄', sub: 'Changes in either tool sync to the other' },
  rl2j: { label: 'Rocketlane → Jira', glyph: '→', sub: 'Rocketlane creates and updates Jira work items' },
  j2rl: { label: 'Jira → Rocketlane', glyph: '←', sub: 'Rocketlane only reads from linked work items' },
  off: { label: 'Don’t sync', glyph: '⊘', sub: 'This field isn’t synced' },
} as const;
