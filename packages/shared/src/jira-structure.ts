/**
 * Rocketlane level -> Jira work type ("Structure" on the Jira page's Mappings tab).
 *
 * Work types come from the Refold workflow "Jira Work Types API" for one space; the chosen values are stored as text in the Refold config
 * fields Project / Phase / Task / Subtask Work Type. Rows depend on the rows above them:
 *   Project  no_work_item, or any type with level >= 0
 *   Phase    stays_phase (default), or a type exactly one level below Project (never below level 0)
 *   Task     a type exactly one level below the nearest mapped row above (Phase if a work type, else Project); neither: level 0 or -1
 *   Subtask  dont_sync (default), or a type exactly one level below Task
 * A work type can be used by one row only.
 */
export interface JiraWorkType { id: string; name: string; level: number; is_subtask?: boolean }
export type StructureRow = 'project' | 'phase' | 'task' | 'subtask';
export type StructureSelection = Record<StructureRow, string>;

export const STRUCTURE_ROWS: StructureRow[] = ['project', 'phase', 'task', 'subtask'];
export const NO_WORK_ITEM = 'no_work_item';
export const STAYS_PHASE = 'stays_phase';
export const DONT_SYNC = 'dont_sync';
/** The special (non work type) option of each row, and its label. Task has none. */
export const STRUCTURE_SPECIAL: Record<StructureRow, { value: string; label: string } | null> = {
  project: { value: NO_WORK_ITEM, label: 'No work item' },
  phase: { value: STAYS_PHASE, label: 'Stays a phase' },
  task: null,
  subtask: { value: DONT_SYNC, label: 'Don’t sync subtasks' },
};
export const STRUCTURE_DEFAULTS: StructureSelection = { project: '', phase: STAYS_PHASE, task: '', subtask: DONT_SYNC };

/** "<name> (level <level>)" */
export const workTypeLabel = (w: JiraWorkType) => `${w.name} (level ${w.level})`;
/** Highest level first, then by name. */
export const sortWorkTypes = (types: JiraWorkType[]) => [...types].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));

export interface StructureRowState {
  row: StructureRow;
  /** Work types this row may use, in display order (duplicates included; see `usedBy`). */
  allowed: JiraWorkType[];
  special: { value: string; label: string } | null;
  /** The (possibly cleared) value. '' = nothing chosen. */
  value: string;
  /** The previous choice is no longer allowed and was cleared. */
  reselect: boolean;
  /** Work type id -> the other row that already uses it. */
  usedBy: Record<string, StructureRow>;
}

/**
 * Recompute every row top-down from `sel`: each row's allowed types follow from the (already resolved) rows above it, and a choice that
 * is no longer allowed is cleared and flagged. Pure; the caller keeps the returned values as its new selection.
 */
export function resolveStructure(types: JiraWorkType[], sel: StructureSelection): { rows: StructureRowState[]; selection: StructureSelection } {
  const byId = new Map(types.map((t) => [t.id, t]));
  const sorted = sortWorkTypes(types);
  const out = { ...sel };
  const levelOf = (v: string) => byId.get(v)?.level;
  const rows: StructureRowState[] = [];
  for (const row of STRUCTURE_ROWS) {
    let allowed: JiraWorkType[];
    if (row === 'project') allowed = sorted.filter((t) => t.level >= 0);
    else if (row === 'phase') {
      const p = levelOf(out.project);
      allowed = p === undefined ? [] : sorted.filter((t) => t.level === p - 1 && t.level >= 0);
    } else if (row === 'task') {
      const parent = levelOf(out.phase) ?? levelOf(out.project);
      allowed = parent === undefined ? sorted.filter((t) => t.level === 0 || t.level === -1) : sorted.filter((t) => t.level === parent - 1);
    } else {
      const t = levelOf(out.task);
      allowed = t === undefined ? [] : sorted.filter((x) => x.level === t - 1);
    }
    const special = STRUCTURE_SPECIAL[row];
    const v = out[row];
    const ok = v === '' || (special && v === special.value) || allowed.some((t) => t.id === v);
    if (!ok) out[row] = '';
    rows.push({ row, allowed, special, value: out[row], reselect: !ok, usedBy: {} });
  }
  for (const r of rows) for (const o of rows) if (o !== r && byId.has(o.value)) r.usedBy[o.value] = o.row;
  return { rows, selection: out };
}

/** Problems that block saving before anything is sent (the Refold validate workflow has the final word). */
export function structureBlockers(rows: StructureRowState[]): string[] {
  const errs: string[] = [];
  const name: Record<StructureRow, string> = { project: 'Project', phase: 'Phase', task: 'Task', subtask: 'Subtask' };
  for (const r of rows) {
    if (r.row === 'task' && r.allowed.length === 0) errs.push('No valid work type for this structure');
    else if (!r.value) errs.push(`Choose a work type for ${name[r.row]}`);
  }
  const ids = rows.map((r) => r.value).filter((v) => v && !Object.values(STRUCTURE_SPECIAL).some((s) => s?.value === v));
  if (new Set(ids).size !== ids.length) errs.push('Each work type can be used by one level only');
  return errs;
}

/** The validation the Refold "Jira Structure Validate API" workflow does, for the mock and tests. */
export function validateStructure(types: JiraWorkType[], sel: StructureSelection): string[] {
  const lv = (v: string) => types.find((t) => t.id === v)?.level;
  const errors: string[] = [];
  const known = (row: StructureRow, special: string | null) => {
    const v = sel[row];
    if (!v) errors.push(`${row} is required`);
    else if (v !== special && lv(v) === undefined) errors.push(`${row} work type ${v} does not exist in this space`);
  };
  known('project', NO_WORK_ITEM); known('phase', STAYS_PHASE); known('task', null); known('subtask', DONT_SYNC);
  if (errors.length) return errors;
  const p = lv(sel.project), ph = lv(sel.phase), t = lv(sel.task), s = lv(sel.subtask);
  if (p !== undefined && p < 0) errors.push('project cannot be a sub-task level type');
  if (ph !== undefined) {
    if (ph < 0) errors.push('phase cannot be a sub-task level type');
    if (p === undefined || ph !== p - 1) errors.push('phase must be exactly one level below project');
  }
  const parent = ph ?? p;
  if (t !== undefined && (parent === undefined ? !(t === 0 || t === -1) : t !== parent - 1)) errors.push('task must be exactly one level below its nearest mapped parent');
  if (s !== undefined && (t === undefined || s !== t - 1)) errors.push('subtask must be exactly one level below task');
  const ids = [sel.project, sel.phase, sel.task, sel.subtask].filter((v) => lv(v) !== undefined);
  if (new Set(ids).size !== ids.length) errors.push('a work type can be mapped to one level only');
  return errors;
}

// ---------------------------------------------------------------- the project's Jira work item (below the Project row)

/**
 * Config field "Project Work Item Mode": how a project gets its Jira work item of the Project Work Type. Empty = create_per_project.
 * Only for one space for all projects with a real Project Work Type.
 */
export const PROJECT_ITEM_MODES = ['create_per_project', 'link_existing', 'owner_decides', 'one_for_all'] as const;
export type ProjectItemMode = (typeof PROJECT_ITEM_MODES)[number];
export const DEFAULT_PROJECT_ITEM_MODE: ProjectItemMode = 'create_per_project';
export const isProjectItemMode = (v: unknown): v is ProjectItemMode => typeof v === 'string' && (PROJECT_ITEM_MODES as readonly string[]).includes(v);

/** One result of the "Search Jira Work Items" workflow. Save `id`, show `label`. */
export interface JiraWorkItemOption { id: string; key: string; summary: string; label: string; work_type: string }
export interface JiraWorkItemSearch { items: JiraWorkItemOption[]; has_more: boolean }
