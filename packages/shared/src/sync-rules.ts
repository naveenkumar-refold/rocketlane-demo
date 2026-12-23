/**
 * Jira sync rules: which records the sync sends. Two project-level JSON settings in the Refold project config, one per direction:
 * "Jira Sync Rules" (Rocketlane tasks, Rocketlane → Jira) and "Jira to Rocketlane Sync Rules" (Jira work items, Jira → Rocketlane).
 *
 * Saved shape: `{ version: 1, default: { rules }, projects: { <rocketlane project id>: { rules } } }`. A project's entry replaces the
 * default rules for that project (no merging). Rules are checked top to bottom; the first enabled rule whose condition matches wins.
 * No enabled rules (or an empty, missing or unreadable setting) means everything syncs.
 *
 * The matching here (evaluateGroup) is what the backend does, so the page's Preview shows what would sync.
 */

export type RuleDirection = 'rl_to_jira' | 'jira_to_rl';
export const RULE_DIRECTIONS: RuleDirection[] = ['rl_to_jira', 'jira_to_rl'];
/** The Refold project config field of each direction. */
export const SYNC_RULE_SETTINGS: Record<RuleDirection, string> = { rl_to_jira: 'Jira Sync Rules', jira_to_rl: 'Jira to Rocketlane Sync Rules' };

export const RULE_OPERATORS = ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];
export const isRuleOperator = (x: unknown): x is RuleOperator => typeof x === 'string' && (RULE_OPERATORS as readonly string[]).includes(x);
/** What kind of value an operator takes. */
export type OperatorValue = 'single' | 'list' | 'ordered' | 'none';
export const operatorValue = (op: RuleOperator): OperatorValue =>
  op === 'in' || op === 'not_in' ? 'list' : op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte' ? 'ordered' : op === 'is_empty' || op === 'is_not_empty' ? 'none' : 'single';
export const OPERATOR_LABELS: Record<RuleOperator, string> = {
  eq: 'is', neq: 'is not', contains: 'contains', not_contains: 'does not contain', starts_with: 'starts with', in: 'is any of', not_in: 'is none of',
  gt: 'is after / greater than', gte: 'is on or after / at least', lt: 'is before / less than', lte: 'is on or before / at most', is_empty: 'is empty', is_not_empty: 'is not empty',
};

export interface RuleLeaf { field: string; operator: RuleOperator; value?: unknown }
export interface RuleGroup { op: 'AND' | 'OR'; children: RuleNode[] }
export type RuleNode = RuleGroup | RuleLeaf;
export const isRuleGroup = (n: unknown): n is RuleGroup => !!n && typeof n === 'object' && Array.isArray((n as RuleGroup).children);

export interface SyncRule {
  id: string;
  name: string;
  enabled: boolean;
  condition: RuleGroup;
  /** Rocketlane → Jira only, kept as saved; not shown yet (the target comes from the mapping settings). */
  action?: { jira_project_id?: string; issuetype_id?: string };
  [extra: string]: unknown;
}
export interface RuleSet { rules: SyncRule[] }
export interface SyncRulesSetting { version: 1; default: RuleSet; projects: Record<string, RuleSet> }
export const emptySyncRules = (): SyncRulesSetting => ({ version: 1, default: { rules: [] }, projects: {} });

// ---------------------------------------------------------------- fields

/** How a field's value is entered and compared. */
export type RuleFieldKind = 'text' | 'choice' | 'user' | 'date' | 'number' | 'labels' | 'yes_no';
export interface RuleField {
  /** The saved path, e.g. `status.label` or `fields.5000001184266`. */
  path: string;
  label: string;
  kind: RuleFieldKind;
  /** Values to pick from (choice, labels, user emails). Without them the value is typed. */
  values?: string[];
  custom?: boolean;
}
export const OPERATORS_BY_KIND: Record<RuleFieldKind, RuleOperator[]> = {
  text: ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  choice: ['eq', 'neq', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  user: ['eq', 'neq', 'contains', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  labels: ['contains', 'not_contains', 'in', 'not_in', 'is_empty', 'is_not_empty'],
  date: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty'],
  yes_no: ['eq', 'neq', 'is_empty', 'is_not_empty'],
};
/** Plain-English operator words for a kind (dates read "is before", numbers "is less than"). */
export function operatorLabel(op: RuleOperator, kind?: RuleFieldKind): string {
  if (kind === 'date') return ({ gt: 'is after', gte: 'is on or after', lt: 'is before', lte: 'is on or before' } as Partial<Record<RuleOperator, string>>)[op] ?? OPERATOR_LABELS[op];
  if (kind === 'number') return ({ gt: 'is greater than', gte: 'is at least', lt: 'is less than', lte: 'is at most' } as Partial<Record<RuleOperator, string>>)[op] ?? OPERATOR_LABELS[op];
  return OPERATOR_LABELS[op];
}

/** Rocketlane task fields (Rocketlane → Jira). Custom fields are added as `fields.<fieldId>`. */
export const RL_TASK_RULE_FIELDS: RuleField[] = [
  { path: 'taskName', label: 'Task name', kind: 'text' },
  { path: 'status.label', label: 'Status', kind: 'choice' },
  { path: 'phase.phaseName', label: 'Phase', kind: 'choice' },
  { path: 'assignees.members.emailId', label: 'Assignee email', kind: 'user' },
  { path: 'dueDate', label: 'Due date', kind: 'date' },
  { path: 'startDate', label: 'Start date', kind: 'date' },
];
/** Jira work item fields (Jira → Rocketlane). */
export const JIRA_RULE_FIELDS: RuleField[] = [
  { path: 'labels', label: 'Labels', kind: 'labels' },
  { path: 'status.name', label: 'Status', kind: 'choice' },
  { path: 'priority.name', label: 'Priority', kind: 'choice' },
  { path: 'issuetype.name', label: 'Work type', kind: 'choice' },
  { path: 'summary', label: 'Summary', kind: 'text' },
];
/** A Rocketlane custom field type (as "Jira Field Mapping Options API" gives it) as a rule field kind. */
export function kindOfRocketlaneType(type: string): RuleFieldKind {
  const t = type.toLowerCase();
  if (t === 'date') return 'date';
  if (t === 'number' || t === 'currency' || t === 'percentage' || t === 'rating') return 'number';
  if (t === 'yes_no' || t === 'boolean' || t === 'checkbox') return 'yes_no';
  if (t === 'single_choice' || t === 'dropdown' || t === 'select') return 'choice';
  if (t === 'multiple_choice' || t === 'multi_select' || t === 'multi_choice') return 'labels';
  if (t === 'user' || t === 'users' || t === 'people') return 'user';
  return 'text';
}
/** `cf_5000001184266` (or a bare id) → `fields.5000001184266`. */
export const customFieldPath = (id: string) => `fields.${id.replace(/^cf_/, '')}`;

// ---------------------------------------------------------------- reading the setting

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * The saved value as the app understands it: a JSON object or a JSON string; empty or missing is "no rules". Anything else is
 * `unreadable` (the backend then syncs everything): the page says so, and a save writes a fresh, valid value.
 */
export function parseSyncRules(raw: unknown): { value: SyncRulesSetting; unreadable: string | null } {
  if (raw == null || raw === '') return { value: emptySyncRules(), unreadable: null };
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try { v = JSON.parse(raw); } catch { return { value: emptySyncRules(), unreadable: 'The saved value is not valid JSON.' }; }
  }
  if (!obj(v)) return { value: emptySyncRules(), unreadable: 'The saved value is not a JSON object.' };
  const set = (x: unknown): RuleSet | null => (obj(x) && Array.isArray(x.rules) ? { rules: x.rules.filter(obj) as unknown as SyncRule[] } : null);
  const dflt = v.default == null ? { rules: [] } : set(v.default);
  if (!dflt) return { value: emptySyncRules(), unreadable: '"default" has no "rules" list.' };
  const projects: Record<string, RuleSet> = {};
  if (v.projects != null) {
    if (!obj(v.projects)) return { value: emptySyncRules(), unreadable: '"projects" is not an object.' };
    for (const [id, p] of Object.entries(v.projects)) {
      const s = set(p);
      if (!s) return { value: emptySyncRules(), unreadable: `"projects.${id}" has no "rules" list.` };
      projects[id] = s;
    }
  }
  return { value: { version: 1, default: dflt, projects }, unreadable: null };
}

/** The rules in force for a project: its own entry if it has one, else the default rules. */
export const rulesFor = (s: SyncRulesSetting, rlProjectId?: string | null): SyncRule[] =>
  (rlProjectId && s.projects[rlProjectId] ? s.projects[rlProjectId]! : s.default).rules;

// ---------------------------------------------------------------- checks

export interface RuleIssue {
  /** e.g. `rules.0.condition.children.1` (where in the rule list the problem is). */
  path: string;
  message: string;
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const present = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');

/** Everything that must hold before a save (section 7). `fields` (optional) adds per-field operator checks for known fields. */
export function checkRules(rules: unknown, fields: RuleField[] = []): RuleIssue[] {
  const issues: RuleIssue[] = [];
  if (!Array.isArray(rules)) return [{ path: 'rules', message: 'rules must be a list' }];
  const ids = new Set<string>();
  rules.forEach((r, i) => {
    const at = `rules.${i}`;
    if (!obj(r)) { issues.push({ path: at, message: 'A rule must be an object' }); return; }
    if (typeof r.id !== 'string' || !r.id.trim()) issues.push({ path: `${at}.id`, message: 'The rule has no id' });
    else if (ids.has(r.id)) issues.push({ path: `${at}.id`, message: `Another rule has the id ${r.id}` });
    else ids.add(r.id);
    if (typeof r.name !== 'string') issues.push({ path: `${at}.name`, message: 'The rule needs a name' });
    if (typeof r.enabled !== 'boolean') issues.push({ path: `${at}.enabled`, message: 'enabled must be true or false' });
    if (r.action != null && !obj(r.action)) issues.push({ path: `${at}.action`, message: 'action must be an object' });
    checkNode(r.condition, `${at}.condition`, issues, fields, true);
  });
  return issues;
}

function checkNode(n: unknown, at: string, issues: RuleIssue[], fields: RuleField[], root = false) {
  if (isRuleGroup(n)) {
    if (n.op !== 'AND' && n.op !== 'OR') issues.push({ path: at, message: 'A group must be AND or OR' });
    if (!n.children.length) issues.push({ path: at, message: root ? 'Add at least one condition: a rule with no conditions never matches' : 'This group is empty, so it never matches. Add a condition or remove it' });
    n.children.forEach((c, i) => checkNode(c, `${at}.children.${i}`, issues, fields));
    return;
  }
  if (root) { issues.push({ path: at, message: 'The rule has no condition group' }); return; }
  if (!obj(n)) { issues.push({ path: at, message: 'A condition must be an object' }); return; }
  if (typeof n.field !== 'string' || !n.field.trim()) { issues.push({ path: at, message: 'Choose a field' }); return; }
  if (!isRuleOperator(n.operator)) { issues.push({ path: at, message: 'Choose an operator' }); return; }
  const f = fields.find((x) => x.path === n.field);
  if (f && !OPERATORS_BY_KIND[f.kind].includes(n.operator)) issues.push({ path: at, message: `“${operatorLabel(n.operator, f.kind)}” doesn’t apply to ${f.label}` });
  const kind = operatorValue(n.operator);
  if (kind === 'none') return;
  if (kind === 'list') {
    if (!Array.isArray(n.value) || !n.value.length || !n.value.every(present)) issues.push({ path: at, message: 'Add at least one value' });
    return;
  }
  if (!present(n.value)) { issues.push({ path: at, message: 'Enter a value' }); return; }
  if (kind === 'ordered' && !(typeof n.value === 'number' || (typeof n.value === 'string' && (DATE.test(n.value.trim()) || isNum(n.value))))) {
    issues.push({ path: at, message: 'Enter a number or a date (YYYY-MM-DD)' });
  }
  if (f?.kind === 'date' && kind !== 'ordered' && !DATE.test(String(n.value).trim())) issues.push({ path: at, message: 'Enter a date (YYYY-MM-DD)' });
}
const isNum = (s: string) => s.trim() !== '' && Number.isFinite(Number(s));

/**
 * The rules as they are written: a valueless operator drops its value, list values are trimmed, and everything else is kept as is
 * (including extra keys such as `action`). Call only on rules that passed checkRules.
 */
export function cleanRules(rules: SyncRule[]): SyncRule[] {
  const node = (n: RuleNode): RuleNode => {
    if (isRuleGroup(n)) return { op: n.op, children: n.children.map(node) };
    const kind = operatorValue(n.operator);
    if (kind === 'none') return { field: n.field, operator: n.operator };
    if (kind === 'list') return { field: n.field, operator: n.operator, value: (n.value as unknown[]).map((x) => (typeof x === 'string' ? x.trim() : x)) };
    return { field: n.field, operator: n.operator, value: typeof n.value === 'string' ? n.value.trim() : n.value };
  };
  return rules.map((r) => ({ ...r, condition: node(r.condition) as RuleGroup }));
}

// ---------------------------------------------------------------- matching (the backend's rules; Preview uses this)

const text = (v: unknown) => String(v).trim().toLowerCase();
const isEmptyValue = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * The values at a path, lists flattened: `assignees.members.emailId` gives every member's email. A list of custom field entries
 * (`[{ fieldId, fieldValue }]`, as Rocketlane returns `fields`) is looked up by id: `fields.<fieldId>` gives that field's label (for a
 * dropdown, `fieldValueLabel`) or value.
 */
export function valuesAt(record: unknown, path: string): unknown[] {
  let cur: unknown[] = [record];
  for (const seg of path.split('.')) {
    const next: unknown[] = [];
    for (const c of cur) {
      if (Array.isArray(c)) {
        const entry = c.find((e) => obj(e) && 'fieldId' in e && String(e.fieldId) === seg) as Record<string, unknown> | undefined;
        if (entry) { next.push(entry.fieldValueLabel ?? entry.fieldValue); continue; }
        for (const e of c) if (obj(e) && seg in e) next.push(e[seg]);
        continue;
      }
      if (obj(c) && seg in c) next.push(c[seg]);
    }
    cur = next.flatMap((x) => (Array.isArray(x) && !x.some((e) => obj(e) && 'fieldId' in e) ? x : [x]));
  }
  return cur.flatMap((x) => (Array.isArray(x) ? x : [x])).map((x) => (obj(x) && ('label' in x || 'name' in x || 'value' in x) ? (x.label ?? x.name ?? x.value) : x));
}

function compareOrdered(a: unknown, b: unknown): number | null {
  const sa = String(a).trim(), sb = String(b).trim();
  if (isNum(sa) && isNum(sb)) return Number(sa) - Number(sb);
  const da = sa.slice(0, 10), db = sb.slice(0, 10);
  if (DATE.test(da) && DATE.test(db)) return da < db ? -1 : da > db ? 1 : 0;
  return null;
}

/** One value against a leaf (text ignores case and surrounding spaces; dates compare by their YYYY-MM-DD part). */
function matchOne(v: unknown, op: RuleOperator, want: unknown): boolean {
  if (isEmptyValue(v)) return false;
  const tv = text(v);
  switch (op) {
    case 'eq': return compareOrdered(v, want) === 0 || tv === text(want);
    case 'neq': return !(compareOrdered(v, want) === 0 || tv === text(want));
    case 'contains': return tv.includes(text(want));
    case 'not_contains': return !tv.includes(text(want));
    case 'starts_with': return tv.startsWith(text(want));
    case 'in': return Array.isArray(want) && want.some((w) => text(w) === tv);
    case 'not_in': return Array.isArray(want) && !want.some((w) => text(w) === tv);
    case 'gt': case 'gte': case 'lt': case 'lte': {
      const c = compareOrdered(v, want);
      if (c === null) return false;
      return op === 'gt' ? c > 0 : op === 'gte' ? c >= 0 : op === 'lt' ? c < 0 : c <= 0;
    }
    default: return false;
  }
}

/** A leaf against a record. On a list field, it matches when any one item matches. */
export function evaluateLeaf(leaf: RuleLeaf, record: unknown): boolean {
  const vals = valuesAt(record, leaf.field).filter((v) => !isEmptyValue(v));
  if (leaf.operator === 'is_empty') return vals.length === 0;
  if (leaf.operator === 'is_not_empty') return vals.length > 0;
  return vals.some((v) => matchOne(v, leaf.operator, leaf.value));
}

/** A group: AND needs every child, OR any. A group with no children never matches. */
export function evaluateGroup(g: RuleGroup, record: unknown): boolean {
  if (!g.children.length) return false;
  const hit = (c: RuleNode) => (isRuleGroup(c) ? evaluateGroup(c, record) : evaluateLeaf(c, record));
  return g.op === 'AND' ? g.children.every(hit) : g.children.some(hit);
}

/**
 * Whether a record syncs: with no enabled rules, yes (`rule: null`); else the first enabled rule that matches, or no
 * (`reason: 'no_rule_matched'`, as the integration logs record it).
 */
export function decide(rules: SyncRule[], record: unknown): { syncs: boolean; rule: SyncRule | null; reason?: 'no_rule_matched' } {
  const on = rules.filter((r) => r.enabled);
  if (!on.length) return { syncs: true, rule: null };
  const rule = on.find((r) => evaluateGroup(r.condition, record)) ?? null;
  return rule ? { syncs: true, rule } : { syncs: false, rule: null, reason: 'no_rule_matched' };
}

// ---------------------------------------------------------------- summary

const shortValue = (v: unknown) => { const s = String(v); return s.length > 40 ? `${s.slice(0, 38)}…` : s; };
/** "Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee email contains rachel@…)". */
export function describeGroup(g: RuleGroup, fields: RuleField[], nested = false): string {
  if (!g.children.length) return nested ? '(no conditions)' : 'No conditions';
  const parts = g.children.map((c) => {
    if (isRuleGroup(c)) return c.children.length > 1 ? `(${describeGroup(c, fields, true)})` : describeGroup(c, fields, true);
    const f = fields.find((x) => x.path === c.field);
    const name = f?.label ?? c.field;
    const words = isRuleOperator(c.operator) ? operatorLabel(c.operator, f?.kind) : String(c.operator);
    if (isRuleOperator(c.operator) && operatorValue(c.operator) === 'none') return `${name} ${words}`;
    const val = Array.isArray(c.value) ? c.value.map(shortValue).join(', ') : shortValue(c.value ?? '…');
    return `${name} ${words} ${val || '…'}`;
  });
  return parts.join(` ${g.op} `);
}

/** A new rule id: `r_` and random letters and digits. */
export function newRuleId(): string {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)];
  return `r_${s}`;
}
