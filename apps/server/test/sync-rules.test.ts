import { describe, expect, it } from 'vitest';
import {
  checkRules, cleanRules, decide, describeGroup, evaluateGroup, evaluateLeaf, newRuleId, parseSyncRules, RL_TASK_RULE_FIELDS, rulesFor, valuesAt,
  type RuleGroup, type SyncRule,
} from '@rl/shared';

/** A Rocketlane task as the backend sees it (Rocketlane API shape). */
const task = {
  taskId: 1, taskName: '  Set up SSO ', status: { label: 'In progress' }, phase: { phaseName: 'Engineering setup' },
  assignees: { members: [{ emailId: 'sam@acme.com' }, { emailId: 'Rachel@Acme.com' }] }, dueDate: '2026-12-18', startDate: null,
  fields: [{ fieldId: 5000001184266, fieldLabel: 'Team', fieldValue: 'opt_2', fieldValueLabel: 'Backend' }, { fieldId: 77, fieldValue: 12 }],
};
const jiraItem = { summary: 'Fix login', labels: ['customer-facing', 'Rocketlane'], status: { name: 'In Progress' }, priority: { name: 'High' }, issuetype: { name: 'Task' } };
const rule = (id: string, condition: RuleGroup, enabled = true): SyncRule => ({ id, name: id, enabled, condition });

/** The example saved value of the spec. */
const EXAMPLE = {
  version: 1,
  default: { rules: [
    { id: 'r1', name: 'Engineering tasks', enabled: true,
      condition: { op: 'OR', children: [
        { field: 'phase.phaseName', operator: 'eq', value: 'Engineering setup' },
        { op: 'AND', children: [
          { field: 'status.label', operator: 'in', value: ['To do', 'In progress'] },
          { field: 'assignees.members.emailId', operator: 'contains', value: 'rachel@acme.com' },
        ] },
      ] } },
  ] },
  projects: {},
};

describe('sync rules: matching (what the backend does; Preview uses it)', () => {
  it('reads paths through lists and custom field entries', () => {
    expect(valuesAt(task, 'assignees.members.emailId')).toEqual(['sam@acme.com', 'Rachel@Acme.com']);
    expect(valuesAt(task, 'fields.5000001184266')).toEqual(['Backend']);   // a dropdown: its label
    expect(valuesAt(task, 'fields.77')).toEqual([12]);
    expect(valuesAt(task, 'phase.phaseName')).toEqual(['Engineering setup']);
    expect(valuesAt(task, 'nothing.here')).toEqual([]);
  });

  it('text ignores case and surrounding spaces; a list field matches when any item matches', () => {
    expect(evaluateLeaf({ field: 'taskName', operator: 'eq', value: 'set up sso' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'taskName', operator: 'starts_with', value: ' SET ' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'taskName', operator: 'contains', value: 'sso' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'taskName', operator: 'not_contains', value: 'sso' }, task)).toBe(false);
    expect(evaluateLeaf({ field: 'assignees.members.emailId', operator: 'eq', value: 'rachel@acme.com' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'status.label', operator: 'in', value: ['To do', 'IN PROGRESS'] }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'status.label', operator: 'not_in', value: ['To do', 'In progress'] }, task)).toBe(false);
    expect(evaluateLeaf({ field: 'status.label', operator: 'neq', value: 'Done' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'labels', operator: 'contains', value: 'rocketlane' }, jiraItem)).toBe(true);
    expect(evaluateLeaf({ field: 'labels', operator: 'in', value: ['tech-debt', 'customer-facing'] }, jiraItem)).toBe(true);
    expect(evaluateLeaf({ field: 'fields.5000001184266', operator: 'eq', value: 'backend' }, task)).toBe(true);
  });

  it('dates and numbers compare in order; empty checks need no value', () => {
    expect(evaluateLeaf({ field: 'dueDate', operator: 'lt', value: '2027-01-01' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'dueDate', operator: 'gte', value: '2026-12-18' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'dueDate', operator: 'gt', value: '2026-12-18' }, task)).toBe(false);
    expect(evaluateLeaf({ field: 'dueDate', operator: 'lt', value: '2027-01-01' }, { dueDate: '2026-12-18T10:00:00Z' })).toBe(true);
    expect(evaluateLeaf({ field: 'fields.77', operator: 'gt', value: 9 }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'fields.77', operator: 'lte', value: '11' }, task)).toBe(false);
    expect(evaluateLeaf({ field: 'startDate', operator: 'is_empty' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'dueDate', operator: 'is_not_empty' }, task)).toBe(true);
    expect(evaluateLeaf({ field: 'assignees.members.emailId', operator: 'is_empty' }, { assignees: { members: [] } })).toBe(true);
    // A missing value never matches a comparison
    expect(evaluateLeaf({ field: 'startDate', operator: 'lt', value: '2030-01-01' }, task)).toBe(false);
  });

  it('groups: AND needs all, OR any, an empty group never matches; the first enabled rule wins', () => {
    const g = EXAMPLE.default.rules[0]!.condition as RuleGroup;
    expect(evaluateGroup(g, task)).toBe(true);
    expect(evaluateGroup(g, { ...task, phase: { phaseName: 'Kickoff' } })).toBe(true);              // via the AND group
    expect(evaluateGroup(g, { ...task, phase: { phaseName: 'Kickoff' }, status: { label: 'Done' } })).toBe(false);
    expect(evaluateGroup({ op: 'AND', children: [] }, task)).toBe(false);
    expect(evaluateGroup({ op: 'OR', children: [{ op: 'AND', children: [] }] }, task)).toBe(false);

    const a = rule('r_a', { op: 'AND', children: [{ field: 'status.label', operator: 'eq', value: 'Done' }] });
    const b = rule('r_b', { op: 'AND', children: [{ field: 'phase.phaseName', operator: 'eq', value: 'Engineering setup' }] });
    expect(decide([a, b], task)).toMatchObject({ syncs: true, rule: { id: 'r_b' } });
    expect(decide([a], task)).toEqual({ syncs: false, rule: null, reason: 'no_rule_matched' });
    expect(decide([], task)).toEqual({ syncs: true, rule: null });                                  // no rules: everything syncs
    expect(decide([{ ...a, enabled: false }], task)).toEqual({ syncs: true, rule: null });          // disabled rules are ignored
    expect(decide([{ ...b, enabled: false }, a], task).syncs).toBe(false);
  });
});

describe('sync rules: reading, checks, summary', () => {
  it('reads an object or a JSON string; empty is no rules; anything else is unreadable', () => {
    expect(parseSyncRules(EXAMPLE).value.default.rules).toHaveLength(1);
    expect(parseSyncRules(JSON.stringify(EXAMPLE))).toMatchObject({ unreadable: null, value: { version: 1, projects: {} } });
    expect(parseSyncRules(null)).toEqual({ value: { version: 1, default: { rules: [] }, projects: {} }, unreadable: null });
    expect(parseSyncRules('').unreadable).toBeNull();
    expect(parseSyncRules('{oops').unreadable).toMatch(/not valid JSON/);
    expect(parseSyncRules([1]).unreadable).toMatch(/not a JSON object/);
    expect(parseSyncRules({ default: { rules: 'x' } }).unreadable).toMatch(/default/);
    const s = parseSyncRules({ ...EXAMPLE, projects: { 42: { rules: [] } } }).value;
    expect(rulesFor(s, '42')).toEqual([]);                    // a project's entry replaces the default, even when empty
    expect(rulesFor(s, '43')).toHaveLength(1);
    expect(rulesFor(s, null)).toHaveLength(1);
  });

  it('checks every rule before a save', () => {
    expect(checkRules(EXAMPLE.default.rules)).toEqual([]);
    const issues = checkRules([
      { id: 'r_1', name: 'A', enabled: true, condition: { op: 'AND', children: [
        { field: '', operator: 'eq', value: 'x' },
        { field: 'status.label', operator: 'eq', value: '  ' },
        { field: 'status.label', operator: 'in', value: [] },
        { field: 'dueDate', operator: 'lt', value: 'next week' },
        { field: 'dueDate', operator: 'is_empty' },
        { op: 'OR', children: [] },
        { field: 'status.label', operator: 'gt', value: 3 },
      ] } },
      { id: 'r_1', name: 'B', enabled: true, condition: { op: 'AND', children: [] } },
      { id: '', name: 'C', enabled: 'yes', condition: { field: 'x', operator: 'eq', value: 1 } },
    ], RL_TASK_RULE_FIELDS);
    expect(issues.map((i) => [i.path, i.message])).toEqual([
      ['rules.0.condition.children.0', 'Choose a field'],
      ['rules.0.condition.children.1', 'Enter a value'],
      ['rules.0.condition.children.2', 'Add at least one value'],
      ['rules.0.condition.children.3', 'Enter a number or a date (YYYY-MM-DD)'],
      ['rules.0.condition.children.5', 'This group is empty, so it never matches. Add a condition or remove it'],
      ['rules.0.condition.children.6', '“is after / greater than” doesn’t apply to Status'],
      ['rules.1.id', 'Another rule has the id r_1'],
      ['rules.1.condition', 'Add at least one condition: a rule with no conditions never matches'],
      ['rules.2.id', 'The rule has no id'],
      ['rules.2.enabled', 'enabled must be true or false'],
      ['rules.2.condition', 'The rule has no condition group'],
    ]);
    expect(checkRules('nope')).toEqual([{ path: 'rules', message: 'rules must be a list' }]);
  });

  it('cleans before writing: a valueless operator drops its value; the action is kept', () => {
    const r: SyncRule = { id: 'r_x', name: 'X', enabled: true, action: { jira_project_id: '10000', issuetype_id: '10002' },
      condition: { op: 'AND', children: [{ field: 'dueDate', operator: 'is_empty', value: 'left over' }, { field: 'taskName', operator: 'in', value: [' a ', 'b'] }] } };
    expect(cleanRules([r])[0]).toEqual({ ...r, condition: { op: 'AND', children: [{ field: 'dueDate', operator: 'is_empty' }, { field: 'taskName', operator: 'in', value: ['a', 'b'] }] } });
  });

  it('says a rule in plain English; new ids are unique', () => {
    expect(describeGroup(EXAMPLE.default.rules[0]!.condition as RuleGroup, RL_TASK_RULE_FIELDS))
      .toBe('Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee email contains rachel@acme.com)');
    expect(describeGroup({ op: 'AND', children: [{ field: 'dueDate', operator: 'lt', value: '2027-01-01' }, { field: 'startDate', operator: 'is_empty' }] }, RL_TASK_RULE_FIELDS))
      .toBe('Due date is before 2027-01-01 AND Start date is empty');
    const ids = new Set(Array.from({ length: 200 }, newRuleId));
    expect(ids.size).toBe(200);
    expect([...ids].every((id) => /^r_[a-z0-9]{10}$/.test(id))).toBe(true);
  });
});
