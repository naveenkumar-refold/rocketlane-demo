import {
  FIELD_LEVELS, isRowDirection, writesJira,
  type FieldLevel, type FieldMappingOptions, type FieldMappingRow, type JiraFieldOption, type JiraWorkType, type RocketlaneFieldOption,
} from '@rl/shared';

/**
 * The mock's "Jira Field Mapping Options API" and "Jira Field Mapping Validate API": deterministic fields per level in the live shape,
 * and Validate checks with messages in the live workflow's style. No network.
 */
const v = (...names: string[]) => names.map((name, i) => ({ id: String(i + 1), name }));
const rl = (id: string, name: string, type: string, custom = false, values?: Array<{ id: string; name: string }>): RocketlaneFieldOption =>
  ({ id, name, type, custom, ...(values ? { values } : {}) });

const TASK_RL = [
  rl('taskName', 'Task name', 'text'), rl('taskDescription', 'Description', 'multiline_text'), rl('status', 'Status', 'single_choice'), rl('assignees', 'Assignee', 'user'),
  rl('startDate', 'Start date', 'date'), rl('dueDate', 'Due date', 'date'), rl('effortInMinutes', 'Effort (minutes)', 'number'),
  rl('cf_1', 'At Risk', 'yes_no', true), rl('cf_2', 'Task Risk', 'single_choice', true, [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }]),
];
export const MOCK_RL_FIELDS: Record<FieldLevel, RocketlaneFieldOption[]> = {
  project: [
    rl('projectName', 'Project name', 'text'), rl('owner', 'Owner', 'user'), rl('startDate', 'Start date', 'date'), rl('dueDate', 'Due date', 'date'),
    rl('status', 'Status', 'single_choice'),
    rl('cf_11', 'Customer Tier', 'single_choice', true, [{ id: 'gold', name: 'Gold' }, { id: 'silver', name: 'Silver' }, { id: 'bronze', name: 'Bronze' }]),
    rl('cf_12', 'Exec Attention', 'yes_no', true), rl('cf_13', 'Project Notes', 'note', true),
  ],
  phase: [rl('phaseName', 'Phase name', 'text'), rl('startDate', 'Start date', 'date'), rl('dueDate', 'Due date', 'date'), rl('status', 'Status', 'single_choice')],
  task: TASK_RL,
  subtask: TASK_RL,
};

export const MOCK_START_FIELD = 'customfield_10015';
const jf = (id: string, name: string, type: string, o: Partial<JiraFieldOption> = {}): JiraFieldOption =>
  ({ id, name, type, required: false, read_only: false, custom: id.startsWith('customfield_'), ...o });

/** A work type's Jira fields. Sub-task types have no Start date. */
export function mockJiraFields(t: JiraWorkType): JiraFieldOption[] {
  return [
    jf('summary', 'Summary', 'text', { required: true }),
    jf('description', 'Description', 'paragraph'),
    jf('assignee', 'Assignee', 'user'),
    jf('reporter', 'Reporter', 'user', { read_only: true }),
    jf('duedate', 'Due date', 'date'),
    ...(t.is_subtask ? [] : [jf(MOCK_START_FIELD, 'Start date', 'date')]),
    jf('priority', 'Priority', 'priority', { values: v('Highest', 'High', 'Medium', 'Low', 'Lowest') }),
    jf('labels', 'Labels', 'labels'),
    jf('status', 'Status', 'status'),
    jf('customfield_10021', 'Flagged', 'multi_select', { values: [{ id: '10019', name: 'Impediment' }] }),
    jf('customfield_10040', 'Severity', 'select', { values: [{ id: '10400', name: 'S1' }, { id: '10401', name: 'S2' }, { id: '10402', name: 'S3' }] }),
  ];
}

export const MOCK_COMPATIBILITY: Record<string, string[]> = {
  text: ['text', 'url', 'labels'], multiline_text: ['paragraph'], date: ['date', 'datetime'], number: ['number'],
  single_choice: ['select', 'priority', 'status'], multiple_choice: ['multi_select', 'labels'], user: ['user'], yes_no: ['select', 'multi_select'],
};

function mockDefaults(level: FieldLevel, t: JiraWorkType): FieldMappingRow[] {
  if (level === 'project') return [{ rl: 'projectName', jira: 'summary', direction: 'both' }, { rl: 'owner', jira: 'assignee', direction: 'both' }, { rl: 'dueDate', jira: 'duedate', direction: 'both' }];
  if (level === 'phase') return [{ rl: 'phaseName', jira: 'summary', direction: 'both' }, { rl: 'dueDate', jira: 'duedate', direction: 'both' }, ...(t.is_subtask ? [] : [{ rl: 'startDate', jira: MOCK_START_FIELD, direction: 'rl_to_jira' as const }])];
  return [
    { rl: 'taskName', jira: 'summary', direction: 'both' }, { rl: 'taskDescription', jira: 'description', direction: 'rl_to_jira' },
    { rl: 'status', jira: 'status', direction: 'both', values: 'by_category' }, { rl: 'assignees', jira: 'assignee', direction: 'both' },
    { rl: 'dueDate', jira: 'duedate', direction: 'both' }, ...(t.is_subtask ? [] : [{ rl: 'startDate', jira: MOCK_START_FIELD, direction: 'rl_to_jira' as const }]),
  ];
}

const levelOf = (x: unknown): FieldLevel => ((FIELD_LEVELS as unknown[]).includes(x) ? x as FieldLevel : 'task');

/** Options for {level, space_id, work_type_id}; `mapped: false` (no Jira fields) when the work type is not one of the space's. */
export function mockFieldMappingOptions(workTypes: JiraWorkType[], payload: Record<string, unknown>): FieldMappingOptions {
  const level = levelOf(payload.level);
  const workTypeId = String(payload.work_type_id ?? '');
  const t = workTypes.find((x) => x.id === workTypeId);
  const base = { level, work_type_id: workTypeId, rocketlane_fields: MOCK_RL_FIELDS[level], compatibility: MOCK_COMPATIBILITY };
  if (!t) return { ...base, mapped: false, jira_fields: [], defaults: [], warnings: ['This work type is not in the Jira space'] };
  return { ...base, mapped: true, jira_fields: mockJiraFields(t), defaults: mockDefaults(level, t), warnings: [] };
}

/** Validate a FieldMappingPayload like the live workflow does. */
export function mockValidateFieldMapping(workTypes: JiraWorkType[], payload: Record<string, unknown>): { valid: boolean; errors: string[]; warnings: string[] } {
  const o = mockFieldMappingOptions(workTypes, payload);
  if (!o.mapped) return { valid: false, errors: ['Could not read Jira fields for this work type'], warnings: [] };
  const rows = (Array.isArray(payload.rows) ? payload.rows : []).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') as Array<Record<string, unknown>>;
  const defaults = payload.defaults_for_unmapped && typeof payload.defaults_for_unmapped === 'object' ? payload.defaults_for_unmapped as Record<string, unknown> : {};
  const errors: string[] = [];
  const warnings = new Set<string>();
  const writers = new Map<string, number>();
  rows.forEach((r, i) => {
    const rlId = String(r.rl ?? ''), jiraId = String(r.jira ?? '');
    const dir = isRowDirection(r.direction) ? r.direction : 'both';
    const f = o.rocketlane_fields.find((x) => x.id === rlId);
    const j = o.jira_fields.find((x) => x.id === jiraId);
    if (!rlId) errors.push(`Row ${i + 1} has no Rocketlane field`);
    else if (!f) errors.push(`Rocketlane field '${rlId}' is no longer available`);
    if (!jiraId) errors.push(`Row ${i + 1} has no Jira field`);
    else if (!j) errors.push(`Jira field '${jiraId}' is no longer available`);
    if (dir === 'dont_sync' || !f || !j) return;
    if (!(o.compatibility[f.type] ?? []).includes(j.type)) errors.push(`${f.name} ⇄ ${j.name}: ${f.type || 'unknown'} is not compatible with Jira type ${j.type}`);
    if (writesJira(dir)) {
      if (j.read_only) errors.push(`Jira field '${j.name}' is read-only`);
      writers.set(j.id, (writers.get(j.id) ?? 0) + 1);
      if (j.type === 'labels') warnings.add('Labels: spaces in values are replaced with hyphens');
    }
  });
  for (const [id, n] of writers) if (n > 1) errors.push(`Jira field '${o.jira_fields.find((x) => x.id === id)!.name}' is written by more than one row`);
  for (const j of o.jira_fields) {
    if (j.required && !writers.has(j.id) && !String(defaults[j.id] ?? '').trim()) errors.push(`Jira field '${j.name}' is required for this work type — map it or set a default`);
  }
  return { valid: errors.length === 0, errors, warnings: [...warnings] };
}
