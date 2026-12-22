import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { resolveStructure, structureBlockers, validateStructure, STRUCTURE_DEFAULTS, type JiraWorkType } from '@rl/shared';
import { testApp } from './helpers.js';
import { clearJiraCaches } from '../src/refold/jira-actions.js';
import { settleConfigPushes } from '../src/refold/jira-config.js';
import { clearSessionTokenCache } from '../src/refold/client.js';
import { callRefoldWorkflow, executionOutput } from '../src/refold/jira-structure.js';
import type { RefoldBackend } from '../src/refold/types.js';
import { ACCOUNT, FAKE_SPACES, FIELD_IDS, KEY, RUN_WORKFLOW_IDS, STRUCTURE_FIELD_IDS, startFakeRefold, type FakeRefold } from './refold-fake-server.js';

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

const TYPES: JiraWorkType[] = [
  { id: 'E', name: 'Epic', level: 1 }, { id: 'F', name: 'Feature', level: 0 }, { id: 'T', name: 'Task', level: 0 }, { id: 'S', name: 'Subtask', level: -1 },
];
const ids = (r: { allowed: JiraWorkType[] }) => r.allowed.map((t) => t.id);

describe('structure rules (shared)', () => {
  it('Project: level >= 0; Phase: one below Project; Task: one below the nearest mapped row; Subtask: one below Task', () => {
    const { rows } = resolveStructure(TYPES, { project: 'E', phase: 'stays_phase', task: 'T', subtask: 'S' });
    expect(ids(rows[0])).toEqual(['E', 'F', 'T']);            // highest level first, then by name
    expect(ids(rows[1])).toEqual(['F', 'T']);
    expect(ids(rows[2])).toEqual(['F', 'T']);                 // phase stays a phase: one below Project
    expect(ids(rows[3])).toEqual(['S']);
    expect(rows[3].usedBy).toEqual({ E: 'project', T: 'task' });
  });

  it('no mapped parent: Task may use level 0 or -1; Phase and Subtask only offer their special option', () => {
    const { rows } = resolveStructure(TYPES, { project: 'no_work_item', phase: 'stays_phase', task: '', subtask: 'dont_sync' });
    expect(ids(rows[1])).toEqual([]);
    expect(ids(rows[2])).toEqual(['F', 'T', 'S']);
    expect(ids(rows[3])).toEqual([]);
  });

  it('a choice no longer allowed is cleared and flagged, and the rows below follow', () => {
    const r = resolveStructure(TYPES, { project: 'F', phase: 'stays_phase', task: 'T', subtask: 'S' });   // Project now level 0
    expect(r.selection).toEqual({ project: 'F', phase: 'stays_phase', task: '', subtask: '' });
    expect(r.rows.map((x) => x.reselect)).toEqual([false, false, true, true]);
    expect(structureBlockers(r.rows)).toContain('Choose a work type for Task');
  });

  it('Task with no allowed type blocks saving with "No valid work type for this structure"', () => {
    const { rows } = resolveStructure([{ id: 'S', name: 'Subtask', level: -1 }], { ...STRUCTURE_DEFAULTS, project: 'no_work_item' });
    expect(structureBlockers(resolveStructure([{ id: 'E', name: 'Epic', level: 1 }], { ...STRUCTURE_DEFAULTS, project: 'E' }).rows)).toContain('No valid work type for this structure');
    expect(ids(rows[2])).toEqual(['S']);
  });

  it('validateStructure mirrors the Refold workflow', () => {
    expect(validateStructure(TYPES, { project: 'E', phase: 'stays_phase', task: 'T', subtask: 'S' })).toEqual([]);
    expect(validateStructure(TYPES, { project: 'E', phase: 'S', task: 'T', subtask: 'dont_sync' })).toEqual([
      'phase cannot be a sub-task level type', 'phase must be exactly one level below project', 'task must be exactly one level below its nearest mapped parent',
    ]);
  });
});

describe('callRefoldWorkflow', () => {
  const backend = (over: Partial<RefoldBackend>) => over as RefoldBackend;
  const W = { id: 'w1', name: 'Jira Work Types API' };

  it('polls the execution until it completes and returns the response node output', async () => {
    let polls = 0;
    const b = backend({
      executeWorkflow: async () => ({ executionId: 'x1' }),
      getExecution: async () => (++polls < 3 ? { status: 'RUNNING', nodes: [] } : { status: 'COMPLETED', nodes: [{ node_type: 'start', latest_output: { a: 1 } }, { node_type: 'response', latest_output: [1, 2] }, { node_type: 'noop', latest_output: 'x' }] }),
    });
    expect(await callRefoldWorkflow(b, 'acct', 'p', W, {}, { sleep: async () => {} })).toEqual([1, 2]);
    expect(polls).toBe(3);
  });

  it('uses the execute response when Refold already returned the result; fails clearly on FAILED and on timeout', async () => {
    expect(await callRefoldWorkflow(backend({ executeWorkflow: async () => ({ executionId: 'x', returnValue: { ok: 1 } }) }), 'a', 'p', W, {})).toEqual({ ok: 1 });
    const failed = backend({ executeWorkflow: async () => ({ executionId: 'x' }), getExecution: async () => ({ status: 'FAILED', nodes: [{ node_type: 'jira', node_name: 'Get types', node_status: 'Errored', latest_output: { message: 'Jira said no' } }] }) });
    await expect(callRefoldWorkflow(failed, 'a', 'p', W, {})).rejects.toThrow('The Refold workflow "Jira Work Types API" failed at "Get types": Jira said no');
    const stuck = backend({ executeWorkflow: async () => ({ executionId: 'x' }), getExecution: async () => ({ status: 'RUNNING', nodes: [] }) });
    await expect(callRefoldWorkflow(stuck, 'a', 'p', W, {}, { timeoutMs: 0, sleep: async () => {} })).rejects.toThrow('did not finish');
    expect(executionOutput({ status: 'COMPLETED', nodes: [{ latest_output: 7 }] })).toBe(7);
  });
});

describe('Jira Space + Structure endpoints (live client, fake Refold)', () => {
  it('spaces and work types run their workflows with the project header and the documented payloads', async () => {
    await live();
    expect((await j('GET', '/app/refold/jira/spaces')).body).toEqual({ data: FAKE_SPACES });
    const wt = (await j('GET', '/app/refold/jira/work-types?space_id=20001')).body;
    expect(wt.spaceId).toBe('20001');
    expect(wt.workTypes.map((t: any) => [t.name, t.level])).toEqual([['Epic', 1], ['Feature', 0], ['Task', 0], ['Subtask', -1]]);
    const ex = executes();
    expect(ex.map((s) => [s.path, s.body])).toEqual([[`/api/v2/public/workflow/${RUN_WORKFLOW_IDS.spaces}/execute`, {}], [`/api/v2/public/workflow/${RUN_WORKFLOW_IDS.work_types}/execute`, { space_id: '20001' }]]);
    // Synchronous runs: the result comes back with the call, nothing is polled.
    expect(ex[0].headers).toMatchObject({ 'x-api-key': KEY, linked_account_id: ACCOUNT, project_id: expect.any(String), sync_execution: 'true' });
    expect(fake.seen.filter((s) => s.path.startsWith('/api/v2/public/execution/'))).toHaveLength(0);
    expect((await j('GET', '/app/refold/jira/work-types')).status).toBe(400);
  });

  it('a Refold that does not answer sync runs with their result is polled, as before', async () => {
    await live();
    fake.opts.ignoreSync = true;
    expect((await j('GET', '/app/refold/jira/spaces')).body).toEqual({ data: FAKE_SPACES });
    expect(fake.seen.filter((s) => s.path.startsWith('/api/v2/public/execution/')).length).toBeGreaterThanOrEqual(2);   // polled
  });

  it('a failed run is an error the screen can show: which step failed and why', async () => {
    await live();
    fake.opts.failRun = ['Jira Work Types API'];
    const r = await j('GET', '/app/refold/jira/work-types?space_id=20001');
    expect(r.status).toBe(502);
    expect(r.body.errors[0].errorMessage).toBe('The Refold workflow "Jira Work Types API" failed at "Get work types": Jira said no');
  });

  it('GET structure: the saved values of the five fields from the Mappings config', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: { [FIELD_IDS.jira_space]: '20001', [STRUCTURE_FIELD_IDS.project]: '30006', [STRUCTURE_FIELD_IDS.task]: '30009' }, workflows: {}, connections: {} });
    const v = (await j('GET', '/app/refold/jira/structure')).body;
    expect(v).toMatchObject({ configId: ACCOUNT, missing: [], saved: { space: '20001', project: '30006', phase: '', task: '30009', subtask: '' } });
  });

  it('Save: invalid stops before any write and returns the errors', async () => {
    await live();
    fake.opts.validate = { valid: false, errors: ['phase must be exactly one level below project'] };
    const r = await j('POST', '/app/refold/jira/structure', { space_id: '20001', project: '30006', phase: '30007', task: '30009', subtask: 'dont_sync' });
    expect(r.body).toEqual({ valid: false, errors: ['phase must be exactly one level below project'] });
    expect(puts()).toHaveLength(0);
    expect(executes().at(-1)!.body).toEqual({ space_id: '20001', project: '30006', phase: '30007', task: '30009', subtask: 'dont_sync' });
  });

  it('Save: valid writes the five values as text to the resolved config, keeping its other values', async () => {
    await live();
    fake.configs.set(ACCOUNT, { fields: { [FIELD_IDS.sync_comments]: true }, workflows: {}, connections: {} });
    const r = await j('POST', '/app/refold/jira/structure', { space_id: '20001', project: '30006', phase: 'stays_phase', task: '30009', subtask: '30007' });
    expect(r.body).toMatchObject({ valid: true, saved: { space: '20001', project: '30006', phase: 'stays_phase', task: '30009', subtask: '30007' } });
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body.fields).toEqual({
      [FIELD_IDS.sync_comments]: true, [FIELD_IDS.jira_space]: '20001',
      [STRUCTURE_FIELD_IDS.project]: '30006', [STRUCTURE_FIELD_IDS.phase]: 'stays_phase', [STRUCTURE_FIELD_IDS.task]: '30009', [STRUCTURE_FIELD_IDS.subtask]: '30007',
    });
    expect((await j('POST', '/app/refold/jira/structure', { space_id: '20001' })).status).toBe(400);
  });

  it('missing workflows or fields are reported, not guessed', async () => {
    await live();
    fake.opts.omitWorkflows = ['Jira Work Types API'];
    fake.opts.omitFields = ['Task Work Type'];
    const v = (await j('GET', '/app/refold/jira/structure')).body;
    expect(v.missing).toEqual(['config field "Task Work Type"', 'workflow "Jira Work Types API"']);
    expect((await j('GET', '/app/refold/jira/work-types?space_id=20001')).status).toBe(404);
  });
});

describe('mock mode', () => {
  it('lists the mock spaces and work types, validates, saves and reads back', async () => {
    const spaces = (await j('GET', '/app/refold/jira/spaces')).body.data;
    expect(spaces.map((x: any) => x.name)).toEqual(['Hello RocketLane Jira Space (SCRUM)', 'Customer Onboarding (COM2)']);
    const wt = (await j('GET', `/app/refold/jira/work-types?space_id=${spaces[0].value}`)).body.workTypes;
    const id = (n: string) => wt.find((t: any) => t.name === n).id;
    const bad = (await j('POST', '/app/refold/jira/structure', { space_id: spaces[0].value, project: id('Epic'), phase: id('Sub-task'), task: id('Story'), subtask: 'dont_sync' })).body;
    expect(bad.valid).toBe(false);
    const ok = (await j('POST', '/app/refold/jira/structure', { space_id: spaces[0].value, project: id('Epic'), phase: 'stays_phase', task: id('Story'), subtask: id('Sub-task') })).body;
    expect(ok).toMatchObject({ valid: true, missing: [], saved: { space: spaces[0].value, project: id('Epic'), task: id('Story'), subtask: id('Sub-task') } });
    expect((await j('GET', '/app/refold/jira/structure')).body.saved).toEqual(ok.saved);
  });
});
