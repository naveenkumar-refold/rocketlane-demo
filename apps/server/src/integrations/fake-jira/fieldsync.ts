import type { FieldMapRow, JiraField, Level, Mapping, ValueMap } from '@rl/shared';
import type { Lookups } from '../../domain/lookups.js';
import type { WorkItemRow, WorkItemInput } from './store.js';
import { rowToJira, rowToRl } from './links.js';

/** Field translation between Rocketlane API-shaped objects and Jira work items, driven by the mapping's field rows. */

export interface Note { event: string; result: 'skipped' | 'failed'; guidance?: string }

export const stripHtml = (s: unknown): string =>
  String(s ?? '').replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();

const isoDate = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : null);
const eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

export const valueMapKey = (level: Level, rlField: string) => `${level}:${rlField}`;
export function valueMapFor(m: Mapping, level: Level, rlField: string): ValueMap | undefined {
  return m.valueMaps[valueMapKey(level, rlField)] ?? (level === 'subtask' ? m.valueMaps[valueMapKey('task', rlField)] : undefined);
}

// ---------------------------------------------------------------- Rocketlane values
/** The value of a mapped Rocketlane field on an API-shaped project / phase / task. Choice fields come back as labels, users as emails. */
export function rlValue(lk: Lookups, level: Level, rlField: string, obj: any): unknown {
  if (!obj) return null;
  if (rlField.startsWith('field:')) {
    const id = Number(rlField.slice(6));
    const f = lk.fields.get(id);
    const fv = (obj.fields ?? []).find((x: any) => x.fieldId === id);
    if (!f || !fv || fv.fieldValue === null || fv.fieldValue === undefined) return null;
    const v = fv.fieldValue;
    const optLabel = (x: number) => lk.options.get(id)?.find((o) => o.value === x)?.label ?? String(x);
    const email = (x: number) => lk.users.get(x)?.email ?? null;
    switch (f.type) {
      case 'SINGLE_CHOICE': return optLabel(v);
      case 'MULTIPLE_CHOICE': return (v as number[]).map(optLabel);
      case 'SINGLE_USER': return email(v);
      case 'MULTIPLE_USER': return (v as number[]).map(email).filter(Boolean);
      case 'MULTI_LINE_TEXT': return stripHtml(v);
      default: return v;
    }
  }
  switch (level) {
    case 'project':
      switch (rlField) {
        case 'projectName': return obj.projectName;
        case 'owner': return obj.owner?.emailId ?? null;
        case 'dueDate': return obj.dueDate ?? null;
        case 'startDate': return obj.startDate ?? null;
        case 'status': return obj.status?.label ?? null;
      }
      return null;
    case 'phase':
      switch (rlField) {
        case 'phaseName': return obj.phaseName;
        case 'description': return stripHtml(obj.phaseDescription);
        case 'startDate': return obj.startDate ?? null;
        case 'dueDate': return obj.dueDate ?? null;
        case 'status': return obj.status?.label ?? null;
      }
      return null;
    default:
      switch (rlField) {
        case 'taskName': return obj.taskName;
        case 'description': return stripHtml(obj.taskDescription);
        case 'status': return obj.status?.label ?? null;
        case 'priority': return obj.priority?.label ?? null;
        case 'assignee': return obj.assignees?.members?.[0]?.emailId ?? null;
        case 'dueDate': return obj.dueDate ?? null;
        case 'startDate': return obj.startDate ?? null;
      }
      return null;
  }
}

/** Rows whose Rocketlane value differs between two snapshots (null `before` = all rows). */
export function changedRows(lk: Lookups, level: Level, rows: FieldMapRow[], before: any, after: any): FieldMapRow[] {
  if (!before) return rows;
  return rows.filter((r) => !eq(rlValue(lk, level, r.rlField, before), rlValue(lk, level, r.rlField, after)));
}

// ---------------------------------------------------------------- status / priority maps
export function statusTarget(m: Mapping, level: Level, rlLabel: string, subject: string): { target?: string; note?: Note } {
  const vm = valueMapFor(m, level, 'status');
  let target = vm?.r2j?.[rlLabel];
  if (target === undefined && vm?.miss === 'default' && vm.defaultR2j) target = vm.defaultR2j;
  if (target === undefined && !vm) target = rlLabel;   // no value map at all: try the same name
  if (!target) {
    return { note: { result: 'skipped', event: `Status of ${subject} not synced: “${rlLabel}” has no match in the status value mapping`, guidance: 'Map this status in the field mapping so it can sync.' } };
  }
  return { target };
}

// ---------------------------------------------------------------- Rocketlane -> Jira
export interface JiraBuild {
  input: WorkItemInput;
  /** Jira status to move to after create / update (null = nothing to do). */
  status: string | null;
  notes: Note[];
  /** Jira field labels written, for the log. */
  written: string[];
}

function toJiraValue(jf: JiraField, v: unknown, vm?: ValueMap): { value: unknown } | { skip: string } {
  const mapOne = (x: unknown) => {
    const s = String(x);
    return vm?.r2j && s in vm.r2j ? vm.r2j[s]! : s;
  };
  switch (jf.type) {
    case 'string': case 'url': case 'text': return { value: Array.isArray(v) ? v.join(', ') : String(v) };
    case 'date': case 'datetime': return { value: String(v).slice(0, 10) };
    case 'number': return Number.isFinite(Number(v)) ? { value: Number(v) } : { skip: 'not a number' };
    case 'option': case 'radio': {
      const out = mapOne(Array.isArray(v) ? v[0] : v);
      if (jf.options?.length && !jf.options.includes(out)) return { skip: `“${out}” isn't one of the options` };
      return { value: out };
    }
    case 'multi-option': case 'checkboxes': case 'labels': return { value: (Array.isArray(v) ? v : [v]).map(mapOne) };
    default: return { value: v };
  }
}

export interface BuildArgs {
  lk: Lookups;
  level: Level;
  mapping: Mapping;
  obj: any;                       // API-shaped Rocketlane object (fresh)
  rows: FieldMapRow[];            // rows to consider (already filtered to changed rows on update)
  jfields: JiraField[];           // fields of the mapped work type
  subject: string;                // for log notes, e.g. “Kickoff call”
  forCreate: boolean;
  knownEmail: (email: string) => boolean;
}

export function buildJiraInput(a: BuildArgs): JiraBuild {
  const input: WorkItemInput = {};
  const notes: Note[] = [];
  const written: string[] = [];
  let status: string | null = null;
  const custom: Record<string, unknown> = {};
  for (const r of a.rows) {
    const jf = a.jfields.find((f) => f.id === r.jiraField);
    if (!jf || jf.readOnly || ['key', 'created', 'resolved'].includes(r.jiraField)) continue;
    let v: unknown = undefined;
    if (rowToJira(a.mapping, r)) {
      const raw = rlValue(a.lk, a.level, r.rlField, a.obj);
      if (r.jiraField === 'status') {
        if (!empty(raw)) {
          const t = statusTarget(a.mapping, a.level, String(raw), a.subject);
          if (t.note) notes.push(t.note); else status = t.target!;
        }
        continue;
      }
      if (r.jiraField === 'assignee') {
        const email = empty(raw) ? null : String(Array.isArray(raw) ? raw[0] : raw);
        if (email && !a.knownEmail(email)) {
          notes.push({ result: 'skipped', event: `Assignee of ${a.subject} not synced: no Jira user with the email ${email}`, guidance: 'Add the person to Jira with the same email address.' });
        } else if (email || !a.forCreate) { input.assigneeEmail = email; written.push(jf.name); }
        continue;
      }
      if (r.jiraField === 'priority') {
        if (empty(raw)) continue;
        const vm = valueMapFor(a.mapping, a.level, r.rlField);
        const target = vm?.r2j?.[String(raw)] ?? (vm ? undefined : String(raw));
        if (!target) notes.push({ result: 'skipped', event: `Priority of ${a.subject} not synced: “${raw}” has no match in the priority value mapping`, guidance: 'Map this priority in the field mapping.' });
        else { input.priority = target; written.push(jf.name); }
        continue;
      }
      if (empty(raw)) {
        // A cleared Rocketlane value clears the Jira one on update.
        if (!a.forCreate) v = null;
      } else {
        const c = toJiraValue(jf, raw, valueMapFor(a.mapping, a.level, r.rlField));
        if ('skip' in c) { notes.push({ result: 'skipped', event: `${jf.name} of ${a.subject} not synced: ${c.skip}`, guidance: 'Check the value mapping for this field.' }); continue; }
        v = c.value;
      }
    }
    if (a.forCreate && empty(v) && !empty(r.defaultValue)) v = r.defaultValue;
    if (v === undefined) continue;
    written.push(jf.name);
    switch (r.jiraField) {
      case 'summary': if (!empty(v)) input.summary = String(v); break;
      case 'description': input.description = v === null ? null : String(v); break;
      case 'duedate': input.dueDate = (v as string | null) ?? null; break;
      case 'startdate': input.startDate = (v as string | null) ?? null; break;
      case 'labels': input.labels = (v as string[] | null) ?? []; break;
      default: custom[r.jiraField] = v;
    }
  }
  // Required fields with a default but whose row is "don't sync" are covered above (row.direction 'off' still reaches the default).
  if (Object.keys(custom).length) input.fields = custom;
  return { input, status, notes, written };
}

// ---------------------------------------------------------------- Jira -> Rocketlane
export interface JiraReadCtx {
  /** accountId -> email */
  emailOf: (accountId: string | null) => string | null;
}

export function jiraValue(item: WorkItemRow, jiraField: string, ctx: JiraReadCtx): unknown {
  switch (jiraField) {
    case 'summary': return item.summary;
    case 'description': return item.description ?? null;
    case 'status': return item.status;
    case 'assignee': return ctx.emailOf(item.assigneeAccountId);
    case 'duedate': return item.dueDate ?? null;
    case 'startdate': return item.startDate ?? null;
    case 'priority': return item.priority ?? null;
    case 'labels': return (item.labels as string[] | null) ?? [];
    case 'key': return item.key;
    case 'created': return isoDate(item.created);
    case 'resolved': return isoDate(item.resolved);
    default: return ((item.fields as Record<string, unknown> | null) ?? {})[jiraField] ?? null;
  }
}

export interface RlPatch {
  /** Fields for updateTask / createTask / updatePhase / updateProject (shape depends on level). */
  patch: Record<string, any>;
  /** undefined = untouched, null = clear. Applied through the assignee services (task) or `owner` (project). */
  assigneeEmail?: string | null;
  fieldInputs: Array<{ fieldId: number; fieldValue: unknown }>;
  notes: Note[];
  updated: string[];
}

export interface ToRlArgs {
  lk: Lookups;
  level: Level;
  mapping: Mapping;
  item: WorkItemRow;
  rows: FieldMapRow[];
  subject: string;
  read: JiraReadCtx;
  rlUserExists: (email: string) => boolean;
}

/** Translate Jira values into a Rocketlane patch for the given rows (direction already filtered by the caller via rowToRl). */
export function toRlPatch(a: ToRlArgs): RlPatch {
  const out: RlPatch = { patch: {}, fieldInputs: [], notes: [], updated: [] };
  const statuses = [...a.lk.statuses.values()];
  const kind = a.level === 'project' ? 'PROJECT' : a.level === 'phase' ? 'PHASE' : 'TASK';
  for (const r of a.rows) {
    if (!rowToRl(a.mapping, r) && !['key', 'created', 'resolved'].includes(r.jiraField)) continue;
    if (!rowToRl(a.mapping, r)) continue;
    const jv = jiraValue(a.item, r.jiraField, a.read);
    const rl = r.rlField;
    const label = r.rlLabel || rl;
    if (rl.startsWith('field:')) {
      const id = Number(rl.slice(6));
      const f = a.lk.fields.get(id);
      if (!f) continue;
      const opts = a.lk.options.get(id) ?? [];
      let val: unknown = null;
      const vm = valueMapFor(a.mapping, a.level, rl);
      const mapJ = (x: unknown) => (vm?.j2r && String(x) in vm.j2r ? vm.j2r[String(x)]! : String(x));
      if (!empty(jv)) {
        switch (f.type) {
          case 'TEXT': case 'MULTI_LINE_TEXT': val = Array.isArray(jv) ? jv.join(', ') : String(jv); break;
          case 'NUMBER': case 'RATING': val = Number(jv); break;
          case 'DATE': val = String(jv).slice(0, 10); break;
          case 'YES_OR_NO': val = jv === true || ['yes', 'true'].includes(String(jv).toLowerCase()); break;
          case 'SINGLE_CHOICE': {
            const o = opts.find((x) => x.label.toLowerCase() === mapJ(jv).toLowerCase());
            if (!o) { out.notes.push({ result: 'skipped', event: `${label} of ${a.subject} left unchanged: “${jv}” has no match in the value mapping`, guidance: 'Map this value in the field mapping.' }); continue; }
            val = o.value; break;
          }
          case 'MULTIPLE_CHOICE': {
            const ids = (Array.isArray(jv) ? jv : [jv]).map((x) => opts.find((o) => o.label.toLowerCase() === mapJ(x).toLowerCase())?.value).filter((x): x is number => x !== undefined);
            val = ids; break;
          }
          case 'SINGLE_USER': {
            const u = [...a.lk.users.values()].find((x) => x.email.toLowerCase() === String(jv).toLowerCase());
            if (!u) continue;
            val = u.id; break;
          }
          default: continue;
        }
      }
      out.fieldInputs.push({ fieldId: id, fieldValue: val });
      out.updated.push(label);
      continue;
    }
    switch (r.jiraField === 'summary' ? 'summary' : rl) {
      case 'summary': case 'taskName': case 'phaseName': case 'projectName':
        if (rl !== 'taskName' && rl !== 'phaseName' && rl !== 'projectName') break;
        if (!empty(jv)) { out.patch[a.level === 'project' ? 'projectName' : a.level === 'phase' ? 'phaseName' : 'taskName'] = String(jv); out.updated.push(label); }
        break;
      case 'description':
        out.patch[a.level === 'phase' ? 'phaseDescription' : 'taskDescription'] = empty(jv) ? null : String(jv); out.updated.push(label); break;
      case 'dueDate': out.patch.dueDate = empty(jv) ? null : String(jv).slice(0, 10); out.updated.push(label); break;
      case 'startDate': out.patch.startDate = empty(jv) ? null : String(jv).slice(0, 10); out.updated.push(label); break;
      case 'assignee': case 'owner':
        if (empty(jv)) { if (rl === 'assignee') { out.assigneeEmail = null; out.updated.push(label); } break; }
        if (!a.rlUserExists(String(jv))) {
          out.notes.push({ result: 'skipped', event: `Assignee of ${a.subject} left unchanged: no Rocketlane user with the email ${jv}`, guidance: 'Invite the person to Rocketlane with the same email address.' });
          break;
        }
        out.assigneeEmail = String(jv); out.updated.push(label); break;
      case 'status': {
        if (empty(jv)) break;
        const vm = valueMapFor(a.mapping, a.level, 'status');
        let target = vm?.j2r?.[String(jv)];
        if (target === undefined && vm?.miss === 'default' && vm.defaultJ2r) target = vm.defaultJ2r;
        if (target === undefined && !vm) target = String(jv);
        if (target === '') break;                      // '' = don't change
        const st = target ? statuses.find((s) => s.objectType === kind && s.label.toLowerCase() === target!.toLowerCase()) : undefined;
        if (!st) {
          out.notes.push({ result: 'skipped', event: `Status of ${a.subject} left unchanged: Jira status “${jv}” has no match in the status value mapping`, guidance: 'Map this Jira status in the field mapping.' });
          break;
        }
        out.patch.status = { value: st.value }; out.updated.push(label); break;
      }
      case 'priority': {
        if (empty(jv)) break;
        const vm = valueMapFor(a.mapping, a.level, 'priority');
        const target = vm?.j2r?.[String(jv)] ?? (vm ? undefined : String(jv));
        const pr = target ? [...a.lk.priorities.values()].find((p) => p.label.toLowerCase() === target.toLowerCase()) : undefined;
        if (!pr) {
          out.notes.push({ result: 'skipped', event: `Priority of ${a.subject} left unchanged: Jira priority “${jv}” has no match in the priority value mapping`, guidance: 'Map this priority in the field mapping.' });
          break;
        }
        out.patch.priority = { value: pr.value }; out.updated.push(label); break;
      }
    }
  }
  return out;
}
