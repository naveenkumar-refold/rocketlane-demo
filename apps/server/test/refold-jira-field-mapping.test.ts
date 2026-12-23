import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildFieldMappingPayload, canMapValues, cleanValueMap, fieldMappingBlockers, fieldMappingTabs, initialMapping, parseSavedFieldMapping, requiredUnmapped, resolveFieldRows,
  statusCategory, statusDefaults,
  type FieldMappingOptions, type FieldMappingRow, type JiraFieldOption, type RocketlaneFieldOption,
} from '@rl/shared';
import { testApp } from './helpers.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { settleConfigPushes } from '../src/refold/jira-config.js';
import { clearSessionTokenCache } from '../src/refold/client.js';
import { ACCOUNT, FIELD_IDS, FIELD_MAPPING_FIELD_IDS, KEY, RUN_WORKFLOW_IDS, STRUCTURE_FIELD_IDS, fakeFieldOptions, startFakeRefold, type FakeRefold } from './refold-fake-server.js';

let app: FastifyInstance;
let fake: FakeRefold;
beforeAll(async () => { fake = await startFakeRefold(); });
afterAll(async () => { await fake.close(); });
beforeEach(async () => { fake.reset(); clearJiraCaches(); clearSessionTokenCache(); app = await testApp(); });
afterEach(async () => { await settleConfigPushes(); await app.close(); });

const j = async (method: string, url: string, body?: unknown) => {
  const r = await app.inject({ method: method as any, url, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, payload: body !== undefined ? JSON.stringify(body) : undefined });
  let parsed: any = r.body; try { parsed = JSON.parse(r.body); } catch { /* text */ }
  return { status: r.statusCode, body: parsed };
};
const live = () => j('PUT', '/app/refold/settings', { mode: 'live', baseUrl: fake.base, apiKey: KEY, environment: 'test', linkedAccountId: ACCOUNT, linkedAccountName: 'Acme' });
const executes = () => fake.seen.filter((s) => s.method === 'POST' && /\/workflow\/[^/]+\/execute$/.test(s.path));
const puts = () => fake.seen.filter((s) => s.method === 'PUT' && s.path === '/api/v2/public/config');

// ---------------------------------------------------------------- shared rules
const RL: RocketlaneFieldOption[] = [
  { id: 'taskName', name: 'Task name', type: 'text', custom: false },
  { id: 'dueDate', name: 'Due date', type: 'date', custom: false },
  { id: 'status', name: 'Status', type: 'single_choice', custom: false, values: [{ id: 'open', name: 'Open' }] },
  { id: 'assignees', name: 'Assignee', type: 'user', custom: false },
  { id: 'cf_1', name: 'At Risk', type: 'yes_no', custom: true },
  { id: 'cf_2', name: 'Task Risk', type: 'single_choice', custom: true, values: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
];
const J = (id: string, name: string, type: string, o: Partial<JiraFieldOption> = {}): JiraFieldOption => ({ id, name, type, required: false, read_only: false, custom: false, ...o });
const JIRA: JiraFieldOption[] = [
  J('summary', 'Summary', 'text', { required: true }), J('duedate', 'Due date', 'date'), J('assignee', 'Assignee', 'user'), J('reporter', 'Reporter', 'user', { read_only: true }),
  J('status', 'Status', 'status', { values: [{ id: '1', name: 'To Do' }] }), J('priority', 'Priority', 'priority', { values: [{ id: '1', name: 'High' }, { id: '2', name: 'Low' }] }),
  J('customfield_1', 'Severity', 'select', { custom: true, values: [{ id: 's1', name: 'S1' }] }), J('labels', 'Labels', 'labels'),
];
const O: FieldMappingOptions = {
  level: 'task', mapped: true, work_type_id: 'T', rocketlane_fields: RL, jira_fields: JIRA,
  compatibility: { text: ['text', 'url', 'labels'], date: ['date', 'datetime'], single_choice: ['select', 'priority', 'status'], user: ['user'], yes_no: ['select', 'multi_select'] },
  defaults: [{ rl: 'taskName', jira: 'summary', direction: 'both' }, { rl: 'status', jira: 'status', direction: 'both', values: 'by_category' }],
  warnings: [],
};
const row = (rl: string, jira: string, direction: FieldMappingRow['direction'] = 'both', extra: Partial<FieldMappingRow> = {}): FieldMappingRow => ({ rl, jira, direction, ...extra });

describe('field mapping rules (shared)', () => {
  it('fieldMappingTabs: one tab per level with a real work type, labelled with its name (the id when unknown)', () => {
    const tabs = fieldMappingTabs({ project: 'no_work_item', phase: 'stays_phase', task: 'T', subtask: 'X9' }, [{ id: 'T', name: 'Task', level: 0 }]);
    expect(tabs).toEqual([
      { level: 'task', workTypeId: 'T', workTypeName: 'Task', label: 'Task ⇄ Task' },
      { level: 'subtask', workTypeId: 'X9', workTypeName: 'X9', label: 'Subtask ⇄ X9' },
    ]);
    expect(fieldMappingTabs({ project: '', phase: 'stays_phase', task: ' ', subtask: 'dont_sync' }, [])).toEqual([]);
  });

  it('parseSavedFieldMapping: JSON text or object; null when empty or not a mapping; bad directions fall back', () => {
    expect(parseSavedFieldMapping('')).toBeNull();
    expect(parseSavedFieldMapping('not json')).toBeNull();
    expect(parseSavedFieldMapping('{"a":1}')).toBeNull();
    const p = parseSavedFieldMapping(JSON.stringify({ version: 1, level: 'phase', space_id: 1, work_type_id: 'T', mapping_direction: 'sideways', rows: [{ rl: 'a', jira: 'b', direction: 'x', values: 'by_category' }, 7], defaults_for_unmapped: { summary: 5 } }));
    expect(p).toEqual({ version: 1, level: 'phase', space_id: '1', work_type_id: 'T', mapping_direction: 'both', rows: [{ rl: 'a', jira: 'b', direction: 'both', values: 'by_category' }], defaults_for_unmapped: { summary: '5' } });
    expect(parseSavedFieldMapping({ rows: [], mapping_direction: 'jira_to_rl' })?.mapping_direction).toBe('jira_to_rl');
  });

  it('initialMapping: the saved mapping for the current work type, else the defaults (needsRemap when saved for another type)', () => {
    const saved = parseSavedFieldMapping({ level: 'task', space_id: 'S', work_type_id: 'T', mapping_direction: 'rl_to_jira', rows: [row('dueDate', 'duedate', 'rl_to_jira')], defaults_for_unmapped: { summary: 'x' } })!;
    expect(initialMapping(O, saved, 'T')).toEqual({ rows: [row('dueDate', 'duedate', 'rl_to_jira')], defaultsForUnmapped: { summary: 'x' }, direction: 'rl_to_jira', needsRemap: false, fromDefaults: false });
    const other = initialMapping(O, saved, 'OTHER');
    expect(other).toMatchObject({ direction: null, needsRemap: true, fromDefaults: true, defaultsForUnmapped: {} });
    expect(other.rows).toEqual(O.defaults);
    expect(initialMapping(O, null, 'T')).toMatchObject({ needsRemap: false, fromDefaults: true });
  });

  it('resolveFieldRows: an incompatible Jira field is cleared; directions coerced to the mapping direction', () => {
    const r = resolveFieldRows(O, 'rl_to_jira', [row('dueDate', 'summary'), row('taskName', 'summary', 'both')]);
    expect(r.normalised[0]).toEqual(row('dueDate', '', 'rl_to_jira'));
    expect(r.rows[0].issues).toEqual(['Choose a Jira field']);
    expect(r.normalised[1].direction).toBe('rl_to_jira');
    expect(r.rows[1].directions).toEqual(['rl_to_jira', 'dont_sync']);
    expect(r.rows[1].jiraOptions.map((x) => x.field.id)).toEqual(['summary', 'labels']);
  });

  it('resolveFieldRows: a read-only Jira field locks the row to jira_to_rl (dont_sync when the mapping only writes Jira)', () => {
    const both = resolveFieldRows(O, 'both', [row('assignees', 'reporter', 'both')]).rows[0];
    expect(both.row.direction).toBe('jira_to_rl');
    expect(both.directionLocked).toBe(true);
    expect(resolveFieldRows(O, 'rl_to_jira', [row('assignees', 'reporter', 'rl_to_jira')]).rows[0].row.direction).toBe('dont_sync');
  });

  it('resolveFieldRows: double writes are flagged (usedBy) on the later row; missing fields are kept and flagged', () => {
    const r = resolveFieldRows(O, 'both', [row('taskName', 'summary'), row('taskName', 'summary', 'rl_to_jira'), row('gone', 'nope')]);
    expect(r.rows[0].issues).toEqual([]);
    expect(r.rows[1].issues).toEqual(['Summary is already written by another row']);
    expect(r.rows[1].jiraOptions.find((x) => x.field.id === 'summary')!.usedBy).toBe(0);
    expect(r.rows[0].jiraOptions.find((x) => x.field.id === 'summary')!.usedBy).toBe(1);
    expect(r.rows[2]).toMatchObject({ rlMissing: true, jiraMissing: true, row: row('gone', 'nope'), issues: ['Field no longer available'] });
    // jira_to_rl does not write Jira: no double write
    expect(resolveFieldRows(O, 'both', [row('taskName', 'summary'), row('taskName', 'summary', 'jira_to_rl')]).rows[1].issues).toEqual([]);
  });

  it('canMapValues: both sides have values (yes_no has true/false); Status to Status always (its values come separately)', () => {
    const rl = (id: string) => RL.find((f) => f.id === id)!;
    const jf = (id: string) => JIRA.find((f) => f.id === id)!;
    expect(canMapValues(rl('cf_2'), jf('priority'))).toBe(true);
    expect(canMapValues(rl('cf_1'), jf('customfield_1'))).toBe(true);
    expect(canMapValues(rl('taskName'), jf('summary'))).toBe(false);
    expect(canMapValues(rl('status'), jf('status'))).toBe(true);
    expect(canMapValues(rl('status'), jf('priority'))).toBe(false);
    expect(canMapValues(rl('cf_2'), jf('status'))).toBe(false);
    expect(resolveFieldRows(O, 'both', [row('cf_1', 'customfield_1')]).rows[0].mapValues).toBe(true);
  });

  it('statusCategory: Jira keys and names, Rocketlane labels; anything else is null', () => {
    expect(['new', 'To Do', 'todo', 'to-do'].map(statusCategory)).toEqual(['todo', 'todo', 'todo', 'todo']);
    expect(['indeterminate', 'In Progress', 'in_progress'].map(statusCategory)).toEqual(['in_progress', 'in_progress', 'in_progress']);
    expect(['done', 'Completed', 'DONE'].map(statusCategory)).toEqual(['done', 'done', 'done']);
    expect([null, '', 'blocked', 7].map(statusCategory)).toEqual([null, null, null, null]);
  });

  it('statusDefaults: Jira → the built-in Rocketlane status of the category; Rocketlane → the first Jira status of the category', () => {
    const d = statusDefaults({
      rocketlane: [
        { id: '4', name: 'Blocked', category: 'in_progress' }, { id: '1', name: 'To do', category: 'todo' }, { id: '2', name: 'In progress', category: 'in_progress' },
        { id: '3', name: 'Completed', category: 'done' }, { id: '5', name: 'Waiting', category: null },
      ],
      jira: [
        { id: '10', name: 'To Do', category: 'todo' }, { id: '11', name: 'In Review', category: 'in_progress' }, { id: '12', name: 'In Progress', category: 'in_progress' },
        { id: '13', name: 'Done', category: 'done' }, { id: '14', name: 'Odd', category: null },
      ],
    });
    expect(d.jira_to_rl).toEqual({ 10: '1', 11: '2', 12: '2', 13: '3', 14: null });
    expect(d.rl_to_jira).toEqual({ 4: '11', 1: '10', 2: '11', 3: '13', 5: null });
    // Without the built-in status, the first of the category.
    expect(statusDefaults({ rocketlane: [{ id: '4', name: 'Blocked', category: 'in_progress' }], jira: [{ id: '12', name: 'In Progress', category: 'in_progress' }, { id: '13', name: 'Done', category: 'done' }] }))
      .toEqual({ rl_to_jira: { 4: '12' }, jira_to_rl: { 12: '4', 13: null } });
  });

  it('a status row keeps its other keys; value_map keeps only the directions it syncs', () => {
    const row: FieldMappingRow = { rl: 'status', jira: 'status', direction: 'jira_to_rl', values: 'by_category', value_map: { rl_to_jira: { 1: '10' }, jira_to_rl: { 11: '4', 12: '' } } };
    expect(cleanValueMap(row)).toEqual({ rl: 'status', jira: 'status', direction: 'jira_to_rl', values: 'by_category', value_map: { jira_to_rl: { 11: '4' } } });
  });

  it('requiredUnmapped and fieldMappingBlockers', () => {
    expect(requiredUnmapped(O, []).map((f) => f.id)).toEqual(['summary']);
    expect(requiredUnmapped(O, [row('taskName', 'summary', 'jira_to_rl')]).map((f) => f.id)).toEqual(['summary']);
    expect(requiredUnmapped(O, [row('taskName', 'summary', 'rl_to_jira')])).toEqual([]);
    const st = resolveFieldRows(O, 'both', [row('', ''), row('dueDate', 'duedate'), row('dueDate', 'duedate', 'rl_to_jira')]).rows;
    expect(fieldMappingBlockers(O, st, {})).toEqual(['Row 1: choose a Rocketlane field', 'Due date is written by more than one row', 'Summary is required in Jira: map it or set a default value']);
    expect(fieldMappingBlockers(O, st, { summary: 'Untitled' })).toEqual(['Row 1: choose a Rocketlane field', 'Due date is written by more than one row']);
  });

  it('buildFieldMappingPayload: strips value_map directions the row does not sync and defaults no longer needed', () => {
    const p = buildFieldMappingPayload({
      options: O, level: 'task', spaceId: 'S', workTypeId: 'T', direction: 'both',
      rows: [row('cf_2', 'priority', 'rl_to_jira', { value_map: { rl_to_jira: { low: '2', high: '' }, jira_to_rl: { '1': 'high' } } }), row('cf_1', 'customfield_1', 'both', { value_map: { rl_to_jira: {} } })],
      defaultsForUnmapped: { summary: ' Untitled ', duedate: 'x' },
    });
    expect(p).toEqual({
      level: 'task', space_id: 'S', work_type_id: 'T', mapping_direction: 'both',
      rows: [row('cf_2', 'priority', 'rl_to_jira', { value_map: { rl_to_jira: { low: '2' } } }), row('cf_1', 'customfield_1', 'both')],
      defaults_for_unmapped: { summary: 'Untitled' },
    });
    const mapped = buildFieldMappingPayload({ options: O, level: 'task', spaceId: 'S', workTypeId: 'T', direction: 'both', rows: [row('taskName', 'summary')], defaultsForUnmapped: { summary: 'Untitled' } });
    expect(mapped.defaults_for_unmapped).toEqual({});
  });
});

// ---------------------------------------------------------------- endpoints, fake Refold
/** A saved mapping as the json config field holds it (an object). */
const saved = (o: Record<string, unknown>) => ({ version: 1, level: 'task', space_id: '20001', work_type_id: '30009', mapping_direction: 'both', rows: [], defaults_for_unmapped: {}, ...o });
const structure = (extra: Record<string, unknown> = {}) => ({
  [FIELD_IDS.jira_space]: '20001', [STRUCTURE_FIELD_IDS.project]: '30006', [STRUCTURE_FIELD_IDS.phase]: 'stays_phase', [STRUCTURE_FIELD_IDS.task]: '30009', [STRUCTURE_FIELD_IDS.subtask]: '30007', ...extra,
});
const PAYLOAD = {
  level: 'task', space_id: '20001', work_type_id: '30009', mapping_direction: 'both',
  rows: [{ rl: 'taskName', jira: 'summary', direction: 'both' }, { rl: 'cf_1', jira: 'customfield_1', direction: 'rl_to_jira', value_map: { rl_to_jira: { true: '1' } } }],
  defaults_for_unmapped: {},
};

describe('Field Mapping endpoints (live client, fake Refold)', () => {
  it('GET view: tabs from the saved structure, saved mappings (objects, older JSON strings, {} = none), the direction of the first current tab', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: structure({ [FIELD_MAPPING_FIELD_IDS.project]: {}, [FIELD_MAPPING_FIELD_IDS.phase]: saved({ level: 'phase', mapping_direction: 'jira_to_rl' }), [FIELD_MAPPING_FIELD_IDS.task]: JSON.stringify(saved({ mapping_direction: 'rl_to_jira' })) }), workflows: {}, connections: {} });
    const v = (await j('GET', '/app/refold/jira/field-mapping')).body;
    expect(v).toMatchObject({ configId: ACCOUNT, spaceId: '20001', structure: { project: '30006', phase: 'stays_phase', task: '30009', subtask: '30007' }, workTypesError: null, mappingDirection: 'rl_to_jira', missing: [] });
    expect(v.tabs.map((t: any) => t.label)).toEqual(['Project ⇄ Epic', 'Task ⇄ Task', 'Subtask ⇄ Subtask']);
    expect(v.saved).toEqual({ project: null, phase: expect.objectContaining({ level: 'phase', mapping_direction: 'jira_to_rl' }), task: expect.objectContaining({ version: 1, work_type_id: '30009', mapping_direction: 'rl_to_jira' }), subtask: null });
    expect(executes().map((e) => e.body)).toEqual([{ space_id: '20001' }]);
  });

  it('GET view: with no saved mapping among the tabs, any saved mapping gives the direction; none gives both', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: structure({ [FIELD_MAPPING_FIELD_IDS.phase]: saved({ level: 'phase', mapping_direction: 'jira_to_rl' }) }), workflows: {}, connections: {} });
    expect((await j('GET', '/app/refold/jira/field-mapping')).body.mappingDirection).toBe('jira_to_rl');
    fake.configs.set(ACCOUNT, { fields: structure(), workflows: {}, connections: {} });
    expect((await j('GET', '/app/refold/jira/field-mapping')).body).toMatchObject({ mappingDirection: 'both', saved: { project: null, phase: null, task: null, subtask: null } });
  });

  it('GET view: a failed work types call still builds the tabs (ids as names) and reports the error; no space, no call', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: structure(), workflows: {}, connections: {} });
    fake.opts.failRun = ['Jira Work Types API'];
    const v = (await j('GET', '/app/refold/jira/field-mapping')).body;
    expect(v.tabs.map((t: any) => t.label)).toEqual(['Project ⇄ 30006', 'Task ⇄ 30009', 'Subtask ⇄ 30007']);
    expect(v.workTypesError).toContain('Jira said no');
    fake.seen.length = 0;
    fake.configs.set(ACCOUNT, { fields: {}, workflows: {}, connections: {} });
    expect((await j('GET', '/app/refold/jira/field-mapping')).body).toMatchObject({ spaceId: '', tabs: [], workTypesError: null });
    expect(executes()).toHaveLength(0);
  });

  it('GET view: missing fields and workflows are listed', async () => {
    await live();
    fake.opts.omitFields = ['Task Field Mapping'];
    fake.opts.omitWorkflows = ['Jira Field Mapping Options API'];
    expect((await j('GET', '/app/refold/jira/field-mapping')).body.missing).toEqual(['config field "Task Field Mapping"', 'workflow "Jira Field Mapping Options API"']);
    const r = await j('GET', '/app/refold/jira/field-mapping/options?level=task&space_id=20001&work_type_id=30009');
    expect(r.status).toBe(404);
    expect(r.body.errors[0].errorMessage).toBe('The Refold project has no workflow named "Jira Field Mapping Options API"');
  });

  it('GET options: runs the workflow with {level, space_id, work_type_id}; 400 for a missing parameter or unknown level', async () => {
    await live();
    const r = await j('GET', '/app/refold/jira/field-mapping/options?level=task&space_id=20001&work_type_id=30009');
    expect(r.status).toBe(200);
    expect(r.body).toEqual(fakeFieldOptions({ level: 'task', work_type_id: '30009' }));
    expect(executes().map((e) => [e.path, e.body])).toEqual([[`/api/v2/public/workflow/${RUN_WORKFLOW_IDS.field_options}/execute`, { level: 'task', space_id: '20001', work_type_id: '30009' }]]);
    for (const q of ['space_id=20001&work_type_id=30009', 'level=epic&space_id=20001&work_type_id=30009', 'level=task&work_type_id=30009', 'level=task&space_id=20001&work_type_id=']) {
      expect((await j('GET', `/app/refold/jira/field-mapping/options?${q}`)).status).toBe(400);
    }
    fake.opts.fieldOptionsUnmapped = true;
    expect((await j('GET', '/app/refold/jira/field-mapping/options?level=task&space_id=20001&work_type_id=99')).body).toMatchObject({ mapped: false, jira_fields: [], defaults: [] });
  });

  it('GET options: normalises the output', async () => {
    await live();
    fake.opts.fieldOptions = {
      level: 'bogus', work_type_id: 30009,
      rocketlane_fields: [{ id: 1, name: null, type: null }, 'junk', { name: 'no id' }, { id: 'cf_2', name: 'Task Risk', type: 'single_choice', custom: true, values: [{ id: 'low', name: 'Low' }, 'High', null] }],
      jira_fields: [{ id: 'priority', name: 'Priority', type: 'priority', required: 'true', values: [{ id: 1, name: 'High' }] }, { id: 'reporter', name: 'Reporter', type: 'user', read_only: true, custom: 'yes' }],
      compatibility: { text: ['text', 5, null], bad: 'x' },
      defaults: [{ rl: 'taskName', jira: 'summary', values: 'by_category' }, { rl: 'a' }, { rl: 'a', jira: 'b', direction: 'sideways' }, { rl: 'x', jira: 'y', direction: 'jira_to_rl' }, null],
      warnings: [1, 'w'],
    };
    expect((await j('GET', '/app/refold/jira/field-mapping/options?level=subtask&space_id=20001&work_type_id=30007')).body).toEqual({
      level: 'subtask', mapped: true, work_type_id: '30009',
      rocketlane_fields: [{ id: '1', name: '1', type: '', custom: false }, { id: 'cf_2', name: 'Task Risk', type: 'single_choice', custom: true, values: [{ id: 'low', name: 'Low' }, { id: 'High', name: 'High' }] }],
      jira_fields: [{ id: 'priority', name: 'Priority', type: 'priority', required: true, read_only: false, custom: false, values: [{ id: '1', name: 'High' }] }, { id: 'reporter', name: 'Reporter', type: 'user', required: false, read_only: true, custom: false }],
      compatibility: { text: ['text', '5'], bad: [] },
      defaults: [{ rl: 'taskName', jira: 'summary', direction: 'both', values: 'by_category' }, { rl: 'x', jira: 'y', direction: 'jira_to_rl' }],
      warnings: ['1', 'w'],
    });
  });

  it('GET options: unusable output is a 502; a failed run too', async () => {
    await live();
    const url = '/app/refold/jira/field-mapping/options?level=task&space_id=20001&work_type_id=30009';
    fake.opts.fieldOptions = 'nope';
    expect((await j('GET', url)).status).toBe(502);
    fake.opts.fieldOptions = { mapped: true, defaults: [] };
    expect((await j('GET', url)).status).toBe(502);
    fake.opts.fieldOptions = undefined;
    fake.opts.failRun = ['Jira Field Mapping Options API'];
    const r = await j('GET', url);
    expect(r.status).toBe(502);
    expect(r.body.errors[0].errorMessage).toContain('Jira said no');
  });

  it('POST: invalid stops before any write; Validate gets the payload without force', async () => {
    await live();
    fake.opts.fieldValidate = { valid: false, errors: ['Due date ⇄ Assignee: date is not compatible with Jira type user'], warnings: [] };
    const r = await j('POST', '/app/refold/jira/field-mapping', { ...PAYLOAD, force: true });
    expect(r.body).toEqual({ valid: false, saved: false, errors: ['Due date ⇄ Assignee: date is not compatible with Jira type user'], warnings: [] });
    expect(puts()).toHaveLength(0);
    expect(executes().at(-1)!.path).toBe(`/api/v2/public/workflow/${RUN_WORKFLOW_IDS.field_validate}/execute`);
    expect(executes().at(-1)!.body).toEqual(PAYLOAD);
    fake.opts.fieldValidate = { valid: false };
    expect((await j('POST', '/app/refold/jira/field-mapping', PAYLOAD)).body.errors).toEqual(['The field mapping is not valid']);
    fake.opts.fieldValidate = { errors: [] };
    expect((await j('POST', '/app/refold/jira/field-mapping', PAYLOAD)).status).toBe(502);
    expect(puts()).toHaveLength(0);
  });

  it('POST: warnings without force write nothing; with force the mapping is saved', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: structure(), workflows: {}, connections: {} });
    fake.opts.fieldValidate = { valid: true, errors: [], warnings: ['Labels: spaces in values are replaced with hyphens'] };
    expect((await j('POST', '/app/refold/jira/field-mapping', PAYLOAD)).body).toEqual({ valid: true, saved: false, errors: [], warnings: ['Labels: spaces in values are replaced with hyphens'] });
    expect(puts()).toHaveLength(0);
    const r = (await j('POST', '/app/refold/jira/field-mapping', { ...PAYLOAD, force: true })).body;
    expect(r).toMatchObject({ valid: true, saved: true, errors: [], warnings: ['Labels: spaces in values are replaced with hyphens'] });
    expect(puts()).toHaveLength(1);
  });

  it('POST: valid writes {version: 1, ...payload} as a JSON object to the level\'s json field, keeping the other values; the view reflects it', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: structure({ [FIELD_IDS.sync_comments]: true }), workflows: {}, connections: {} });
    const { level, space_id, work_type_id, mapping_direction, rows, defaults_for_unmapped } = PAYLOAD;
    const r = (await j('POST', '/app/refold/jira/field-mapping', { rows, defaults_for_unmapped, mapping_direction, work_type_id, space_id: ` ${space_id} `, level })).body;
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body.fields).toEqual({ ...structure({ [FIELD_IDS.sync_comments]: true }), [FIELD_MAPPING_FIELD_IDS.task]: { version: 1, ...PAYLOAD } });
    expect(r).toMatchObject({ valid: true, saved: true, errors: [], warnings: [] });
    expect(r.view.saved.task).toEqual({ version: 1, ...PAYLOAD });
    expect(r.view.mappingDirection).toBe('both');
    expect((await j('GET', '/app/refold/jira/field-mapping')).body.saved.task).toEqual({ version: 1, ...PAYLOAD });
    // defaults_for_unmapped may be left out
    await j('POST', '/app/refold/jira/field-mapping', { level: 'project', space_id, work_type_id: '30006', mapping_direction: 'rl_to_jira', rows: [] });
    expect(puts()[1].body.fields[FIELD_MAPPING_FIELD_IDS.project]).toEqual({ version: 1, level: 'project', space_id, work_type_id: '30006', mapping_direction: 'rl_to_jira', rows: [], defaults_for_unmapped: {} });
  });

  it('GET status-values: runs "Jira Status Values API" with {level, space_id, work_type_id}; ids as text, categories from either shape', async () => {
    await live();
    const r = await j('GET', '/app/refold/jira/field-mapping/status-values?level=task&space_id=20001&work_type_id=30009');
    expect(r.status).toBe(200);
    expect(executes().at(-1)!.path).toBe(`/api/v2/public/workflow/${RUN_WORKFLOW_IDS.status_values}/execute`);
    expect(executes().at(-1)!.body).toEqual({ level: 'task', space_id: '20001', work_type_id: '30009' });
    expect(r.body).toEqual({
      rocketlane: [{ id: '1', name: 'To do', category: 'todo' }, { id: '2', name: 'In progress', category: 'in_progress' }, { id: '3', name: 'Completed', category: 'done' }, { id: '7', name: 'On hold', category: null }],
      jira: [{ id: '1', name: 'To Do', category: 'todo' }, { id: '3', name: 'In Progress', category: 'in_progress' }, { id: '5', name: 'Done', category: 'done' }],
    });
    expect((await j('GET', '/app/refold/jira/field-mapping/status-values?level=epic&space_id=1&work_type_id=2')).status).toBe(400);
  });

  it('GET status-values: without the workflow, a 404 that names it', async () => {
    await live();
    fake.opts.omitWorkflows = ['Jira Status Values API'];
    const r = await j('GET', '/app/refold/jira/field-mapping/status-values?level=task&space_id=20001&work_type_id=30009');
    expect(r.status).toBe(404);
    expect(r.body.errors[0].errorMessage).toBe('Mapping status values needs the Refold workflow "Jira Status Values API"');
  });

  it('POST batch: a status row\'s value_map is saved in its row; other rows, row keys and unknown top-level keys stay', async () => {
    await live();
    const before = { version: 1, ...PAYLOAD, sync_note: 'kept', rows: [...PAYLOAD.rows] };
    fake.configs.set(ACCOUNT, { fields: structure({ [FIELD_MAPPING_FIELD_IDS.task]: before }), workflows: {}, connections: {} });
    const status = { rl: 'status', jira: 'status', direction: 'both', values: 'by_category', value_map: { rl_to_jira: { 7: '3' }, jira_to_rl: { 5: '7' } } };
    const r = (await j('POST', '/app/refold/jira/field-mapping/batch', { mappings: [{ ...PAYLOAD, rows: [...PAYLOAD.rows, status] }] })).body;
    expect(r.saved).toBe(true);
    expect(puts()[0].body.fields[FIELD_MAPPING_FIELD_IDS.task]).toEqual({ sync_note: 'kept', version: 1, ...PAYLOAD, rows: [...PAYLOAD.rows, status] });
  });

  it('POST: a missing level field is a 400 naming it; bad shapes are 400s before any workflow runs', async () => {
    await live();
    fake.opts.omitFields = ['Task Field Mapping'];
    const r = await j('POST', '/app/refold/jira/field-mapping', PAYLOAD);
    expect(r.status).toBe(400);
    expect(r.body.errors[0]).toMatchObject({ errorCode: 'REFOLD_BAD_REQUEST', errorMessage: 'The Refold project has no config field "Task Field Mapping"' });
    expect(puts()).toHaveLength(0);
    fake.seen.length = 0;
    const bad = [
      { ...PAYLOAD, level: 'epic' }, { ...PAYLOAD, space_id: '' }, { ...PAYLOAD, work_type_id: 7 }, { ...PAYLOAD, mapping_direction: 'dont_sync' },
      { ...PAYLOAD, rows: {} }, { ...PAYLOAD, rows: [{ rl: 'a', jira: 1, direction: 'both' }] }, { ...PAYLOAD, rows: [{ rl: 'a', jira: 'b', direction: 'up' }] }, { ...PAYLOAD, rows: ['x'] },
      { ...PAYLOAD, defaults_for_unmapped: { summary: 1 } }, { ...PAYLOAD, defaults_for_unmapped: [] }, { ...PAYLOAD, force: 'yes' },
    ];
    for (const b of bad) expect((await j('POST', '/app/refold/jira/field-mapping', b)).status).toBe(400);
    expect(executes()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- mock mode
describe('Field Mapping in mock mode', () => {
  const SPACE = '10000';
  const setStructure = () => j('POST', '/app/refold/jira/structure', { space_id: SPACE, project: '10101', phase: 'stays_phase', task: '10103', subtask: '10106' });
  const options = async (level: string, wt: string) => (await j('GET', `/app/refold/jira/field-mapping/options?level=${level}&space_id=${SPACE}&work_type_id=${wt}`)).body;
  const save = (rows: unknown[], extra: Record<string, unknown> = {}) => j('POST', '/app/refold/jira/field-mapping', { level: 'task', space_id: SPACE, work_type_id: '10103', mapping_direction: 'both', rows, defaults_for_unmapped: {}, ...extra });
  const NAME = { rl: 'taskName', jira: 'summary', direction: 'both' };

  it('view: tabs for the saved structure, nothing saved, nothing missing', async () => {
    expect((await setStructure()).body.valid).toBe(true);
    const v = (await j('GET', '/app/refold/jira/field-mapping')).body;
    expect(v).toMatchObject({ spaceId: SPACE, workTypesError: null, mappingDirection: 'both', missing: [], saved: { project: null, phase: null, task: null, subtask: null } });
    expect(v.tabs.map((t: any) => t.label)).toEqual(['Project ⇄ Epic', 'Task ⇄ Story', 'Subtask ⇄ Sub-task']);
  });

  it('options per level in the live shape; subtasks have no Start date; unknown work type is mapped:false', async () => {
    const task = await options('task', '10103');
    expect(task).toMatchObject({ level: 'task', mapped: true, work_type_id: '10103', warnings: [] });
    expect(task.rocketlane_fields.map((f: any) => f.id)).toEqual(['taskName', 'taskDescription', 'status', 'assignees', 'startDate', 'dueDate', 'effortInMinutes', 'cf_1', 'cf_2']);
    expect(task.rocketlane_fields.find((f: any) => f.name === 'Task Risk').values.map((x: any) => x.name)).toEqual(['Low', 'Medium', 'High']);
    expect(task.jira_fields.map((f: any) => f.name)).toEqual(['Summary', 'Description', 'Assignee', 'Reporter', 'Due date', 'Start date', 'Priority', 'Labels', 'Status', 'Flagged', 'Severity']);
    expect(task.jira_fields.find((f: any) => f.id === 'reporter').read_only).toBe(true);
    expect(task.defaults).toContainEqual({ rl: 'status', jira: 'status', direction: 'both', values: 'by_category' });
    expect(task.compatibility.yes_no).toEqual(['select', 'multi_select']);
    const sub = await options('subtask', '10106');
    expect(sub.jira_fields.map((f: any) => f.name)).not.toContain('Start date');
    expect(sub.defaults.map((d: any) => d.rl)).not.toContain('startDate');
    const project = await options('project', '10101');
    expect(project.rocketlane_fields.map((f: any) => [f.name, f.type])).toEqual([['Project name', 'text'], ['Owner', 'user'], ['Start date', 'date'], ['Due date', 'date'], ['Status', 'single_choice'], ['Customer Tier', 'single_choice'], ['Exec Attention', 'yes_no'], ['Project Notes', 'note']]);
    expect(project.defaults.map((d: any) => [d.rl, d.jira])).toEqual([['projectName', 'summary'], ['owner', 'assignee'], ['dueDate', 'duedate']]);
    expect((await options('phase', '10101')).rocketlane_fields.map((f: any) => f.id)).toEqual(['phaseName', 'startDate', 'dueDate', 'status']);
    expect(await options('task', '99999')).toMatchObject({ mapped: false, jira_fields: [], defaults: [] });
  });

  it('Validate: messages in the live style; nothing is written until valid', async () => {
    await setStructure();
    const errs = async (rows: unknown[], extra: Record<string, unknown> = {}) => (await save(rows, extra)).body;
    expect(await errs([NAME, { rl: 'dueDate', jira: 'assignee', direction: 'both' }])).toEqual({ valid: false, saved: false, errors: ['Due date ⇄ Assignee: date is not compatible with Jira type user'], warnings: [] });
    expect((await errs([{ rl: 'dueDate', jira: 'duedate', direction: 'both' }])).errors).toEqual(['Jira field \'Summary\' is required for this work type — map it or set a default']);
    expect((await errs([NAME, { rl: 'taskName', jira: 'summary', direction: 'rl_to_jira' }])).errors).toEqual(['Jira field \'Summary\' is written by more than one row']);
    expect((await errs([NAME, { rl: 'assignees', jira: 'reporter', direction: 'both' }])).errors).toEqual(['Jira field \'Reporter\' is read-only']);
    expect((await errs([NAME, { rl: 'gone', jira: 'nope', direction: 'both' }])).errors).toEqual(['Rocketlane field \'gone\' is no longer available', 'Jira field \'nope\' is no longer available']);
    expect((await errs([NAME], { work_type_id: '99999' })).errors).toEqual(['Could not read Jira fields for this work type']);
    expect((await j('GET', '/app/refold/jira/field-mapping')).body.saved.task).toBeNull();
    // valid: a default for the required field, or a read-only field read back only
    expect((await errs([{ rl: 'dueDate', jira: 'duedate', direction: 'both' }], { defaults_for_unmapped: { summary: 'Untitled' } })).valid).toBe(true);
    expect((await errs([NAME, { rl: 'assignees', jira: 'reporter', direction: 'jira_to_rl' }])).valid).toBe(true);
  });

  it('saves the defaults; labels warn until forced; the view reads them back', async () => {
    await setStructure();
    const defaults = (await options('task', '10103')).defaults;
    const ok = (await save(defaults)).body;
    expect(ok).toMatchObject({ valid: true, saved: true, errors: [], warnings: [] });
    expect(ok.view.saved.task).toEqual({ version: 1, level: 'task', space_id: SPACE, work_type_id: '10103', mapping_direction: 'both', rows: defaults, defaults_for_unmapped: {} });
    const labels = [...defaults, { rl: 'taskName', jira: 'labels', direction: 'rl_to_jira' }];
    expect((await save(labels, { mapping_direction: 'rl_to_jira' })).body).toEqual({ valid: true, saved: false, errors: [], warnings: ['Labels: spaces in values are replaced with hyphens'] });
    expect((await j('GET', '/app/refold/jira/field-mapping')).body.saved.task.rows).toEqual(defaults);
    const forced = (await save(labels, { mapping_direction: 'rl_to_jira', force: true })).body;
    expect(forced).toMatchObject({ saved: true, warnings: ['Labels: spaces in values are replaced with hyphens'] });
    const v = (await j('GET', '/app/refold/jira/field-mapping')).body;
    expect(v.saved.task.rows).toEqual(labels);
    expect(v.mappingDirection).toBe('rl_to_jira');
  });
});
