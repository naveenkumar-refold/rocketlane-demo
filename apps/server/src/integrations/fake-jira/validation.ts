import { eq } from 'drizzle-orm';
import type { FieldMapRow, JiraField, Level, Mapping, MappingValidation } from '@rl/shared';
import { schema, type DB } from '../../db/client.js';
import { jiraBackend } from './backend.js';

type RlType = 'TEXT' | 'MULTI_LINE_TEXT' | 'DATE' | 'NUMBER' | 'RATING' | 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'SINGLE_USER' | 'MULTIPLE_USER' | 'YES_OR_NO';

/** Native Rocketlane fields available to field mapping, with the type they behave as. */
export const NATIVE_RL_FIELDS: Record<string, RlType> = {
  projectName: 'TEXT', phaseName: 'TEXT', taskName: 'TEXT', description: 'MULTI_LINE_TEXT',
  status: 'SINGLE_CHOICE', priority: 'SINGLE_CHOICE', assignee: 'MULTIPLE_USER', owner: 'SINGLE_USER',
  dueDate: 'DATE', startDate: 'DATE',
};

/** Type compatibility (functional reference §8). Returns [compatible, onlyJ2rl]. */
function compat(rl: RlType, j: JiraField): { ok: boolean; j2rOnly?: boolean } {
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

async function rlFieldType(db: DB, rlField: string): Promise<RlType | null> {
  if (rlField.startsWith('field:')) {
    const f = await db.query.fields.findFirst({ where: eq(schema.fields.id, Number(rlField.slice(6))) });
    return (f?.type as RlType) ?? null;
  }
  return NATIVE_RL_FIELDS[rlField] ?? null;
}

const LEVELS: Level[] = ['project', 'phase', 'task', 'subtask'];

/**
 * Validates a mapping against the live fake Jira. Rules: structure chain (each mapped level exactly one level below
 * the nearest mapped level above), Epic/Epic ban, sub-task placement, whichEpic, per-field direction, read-only
 * locks, type compatibility, and required-on-create coverage. Error paths look like `structure.task`,
 * `fieldMaps.task[2].direction`.
 */
export async function validateMapping(db: DB, m: Mapping): Promise<MappingValidation> {
  const errors: MappingValidation['errors'] = [];
  const err = (path: string, message: string) => errors.push({ path, message });
  const s = m.structure;

  const jira = await jiraBackend(db);
  const space = m.spaceKey ? await jira.getSpace(m.spaceKey) : undefined;
  if (!m.spaceKey) err('spaceKey', 'Choose a Jira space');
  else if (!space) err('spaceKey', `Space ${m.spaceKey} doesn't exist`);
  if (!['both', 'rl2j', 'j2rl'].includes(m.direction)) err('direction', 'Direction must be both, rl2j or j2rl');
  if (!space) return { ok: false, errors };

  const types = await jira.listWorkTypes(space.key);
  const typeLevel = (name: string) => types.find((t) => t.name === name)?.level;
  const mappedType: Partial<Record<Level, string>> = {};

  const exists = (path: string, name: string): number | null => {
    const lv = typeLevel(name);
    if (lv === undefined) { err(path, `${name} isn't a work type in ${space.key}`); return null; }
    return lv;
  };

  // ----- structure chain
  let above: number | 'top' = 'top';      // level of nearest mapped level above; 'top' = none / the space itself
  // project
  if (s.project === 'none' || s.project === 'space') {
    // no work item
  } else {
    const lv = exists('structure.project', s.project);
    if (lv !== null) {
      if (lv < 0) err('structure.project', `${s.project} can't be a project: sub-tasks can't have children`);
      else { above = lv; mappedType.project = s.project; }
    }
    if (!s.whichEpic) err('structure.whichEpic', `Choose which ${s.project} projects use`);
    else if (s.whichEpic === 'fixed') {
      if (!s.fixedEpicKey) err('structure.fixedEpicKey', `Pick the ${s.project} every project uses`);
      else {
        const item = await jira.getWorkItem(s.fixedEpicKey);
        if (!item || item.spaceKey !== space.key) err('structure.fixedEpicKey', `${s.fixedEpicKey} doesn't exist in ${space.key}`);
        else if (item.type !== s.project) err('structure.fixedEpicKey', `${s.fixedEpicKey} is a ${item.type}, not a ${s.project}`);
      }
    }
  }
  // phase
  if (s.phase !== 'phase' && s.phase !== 'none') {
    const lv = exists('structure.phase', s.phase);
    if (lv !== null) {
      if (typeof above === 'number' && above === 1 && lv === 1 && mappedType.project) {
        err('structure.phase', `Project and phase can't both be ${s.project}`);
      } else if (lv < 0) {
        err('structure.phase', `${s.phase} can't be a phase: sub-tasks can't have children`);
      } else if (typeof above === 'number' && lv !== above - 1) {
        err('structure.phase', `${s.phase} (level ${lv}) must sit exactly one level below ${s.project} (level ${above})`);
      } else if (above === 'top' && lv > 1) {
        err('structure.phase', `${s.phase} (level ${lv}) is too high for a phase`);
      } else { above = lv; mappedType.phase = s.phase; }
    }
  }
  // task
  let taskLevel: number | null = null;
  if (!s.task) err('structure.task', 'Choose a work type for tasks');
  else {
    const lv = exists('structure.task', s.task);
    if (lv !== null) {
      if (typeof above === 'number' && lv !== above - 1) {
        err('structure.task', `${s.task} (level ${lv}) must sit exactly one level below its parent level (${above})`);
      } else if (above === 'top' && lv > 1) {
        err('structure.task', `${s.task} (level ${lv}) is too high for a task`);
      } else if (lv < 0 && above === 'top') {
        err('structure.task', `${s.task} can't be created without a parent`);
      } else { taskLevel = lv; mappedType.task = s.task; }
    }
  }
  // subtask
  if (s.subtask !== 'skip') {
    const lv = exists('structure.subtask', s.subtask);
    if (lv !== null) {
      if (lv !== -1) err('structure.subtask', `${s.subtask} isn't a sub-task type (level ${lv}); choose a level -1 type or skip`);
      else if (taskLevel !== null && taskLevel !== 0) err('structure.subtask', `Sub-tasks need tasks mapped to a level 0 type, but ${s.task} is level ${taskLevel}`);
      else mappedType.subtask = s.subtask;
    }
  }

  // ----- field maps
  for (const level of LEVELS) {
    const rows = m.fieldMaps[level];
    if (!rows) continue;
    const wt = mappedType[level];
    if (!wt) { if (rows.length) err(`fieldMaps.${level}`, `The ${level} level isn't mapped to a work type`); continue; }
    const jfields = await jira.listFields(space.key, wt);
    const seen = new Set<string>();
    for (let i = 0; i < rows.length; i++) {
      const r: FieldMapRow = rows[i]!;
      const p = `fieldMaps.${level}[${i}]`;
      const jf = jfields.find((f) => f.id === r.jiraField);
      if (!jf) { err(`${p}.jiraField`, `${r.jiraLabel || r.jiraField} isn't a field of ${wt} in ${space.key}`); continue; }
      if (seen.has(jf.id)) err(`${p}.jiraField`, `${jf.name} is mapped twice`);
      seen.add(jf.id);
      if (!['both', 'rl2j', 'j2rl', 'off'].includes(r.direction)) { err(`${p}.direction`, 'Unknown direction'); continue; }
      if (m.direction !== 'both' && r.direction !== 'off' && r.direction !== m.direction) {
        err(`${p}.direction`, `The mapping is one-way (${m.direction}); this field can only use that direction or Don't sync`);
      }
      const rlType = await rlFieldType(db, r.rlField);
      if (!rlType) { err(`${p}.rlField`, `${r.rlLabel || r.rlField} isn't a Rocketlane field`); continue; }
      const c = compat(rlType, jf);
      if (!c.ok) err(`${p}.jiraField`, `${jf.name} (${jf.type}) isn't compatible with ${r.rlLabel || r.rlField} (${rlType})`);
      if ((jf.readOnly || c.j2rOnly) && r.direction !== 'j2rl' && r.direction !== 'off') {
        err(`${p}.direction`, `${jf.name} can only sync Jira → Rocketlane`);
      }
    }
  }

  // ----- required on create
  for (const level of LEVELS) {
    const wt = mappedType[level];
    if (!wt) continue;
    const rows = m.fieldMaps[level] ?? [];
    for (const jf of await jira.listFields(space.key, wt)) {
      if (!jf.requiredOnCreate) continue;
      const covered = rows.some((r) => r.jiraField === jf.id && (
        r.direction === 'rl2j' || r.direction === 'both' ||
        (r.defaultValue !== undefined && r.defaultValue !== null && r.defaultValue !== '')));
      if (!covered) err(`fieldMaps.${level}`, `"${jf.name}" is required when creating a ${wt} in ${space.key}. Map it or give it a default value`);
    }
  }
  return { ok: errors.length === 0, errors };
}
