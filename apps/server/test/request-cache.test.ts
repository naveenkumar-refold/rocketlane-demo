import { describe, expect, it } from 'vitest';
import type { RefoldStore } from '../src/refold/env.js';
import { forgetLookups, LOOKUP_TTL_MS, LOOKUPS_KEY, onceClient, requestClient } from '../src/refold/request-cache.js';
import type { RefoldBackend } from '../src/refold/types.js';

/** A backend that counts its calls; each answer names the call, so shared answers can be told apart. */
function counting() {
  const calls: string[] = [];
  let n = 0;
  const answer = (name: string) => async (...args: unknown[]) => { calls.push(name); await Promise.resolve(); return { name, args, n: ++n }; };
  const b = {
    listProjects: answer('listProjects'), getProject: answer('getProject'), listProjectWorkflows: answer('listProjectWorkflows'),
    getProjectConfig: answer('getProjectConfig'), putProjectConfig: answer('putProjectConfig'),
    executeWorkflow: answer('executeWorkflow'), getExecution: answer('getExecution'),
  } as unknown as RefoldBackend;
  return { b, calls, count: (name: string) => calls.filter((c) => c === name).length };
}
function memStore(init: Record<string, unknown> = {}): RefoldStore & { data: Map<string, unknown>; sets: number } {
  const data = new Map(Object.entries(init));
  const s = { data, sets: 0, get: async <T,>(k: string) => (data.get(k) as T) ?? null, set: async (k: string, v: unknown) => { s.sets++; data.set(k, JSON.parse(JSON.stringify(v))); } };
  return s;
}

describe('requestClient: one request shares its Refold reads', () => {
  it('the same read, at the same time or later, is one call; other arguments are another call', async () => {
    const { b, count } = counting();
    const c = requestClient(b);
    const [x, y] = await Promise.all([c.getProjectConfig('a', 'p', 'cfg'), c.getProjectConfig('a', 'p', 'cfg')]);
    expect(x).toBe(y);
    await c.getProjectConfig('a', 'p', 'cfg');
    expect(count('getProjectConfig')).toBe(1);
    await c.getProjectConfig('a', 'p', 'other');
    expect(count('getProjectConfig')).toBe(2);
  });

  it('a write forgets what was read, so the next read sees the change', async () => {
    const { b, count } = counting();
    const c = requestClient(b);
    await c.getProjectConfig('a', 'p', 'cfg');
    await c.putProjectConfig('a', {} as never);
    await c.getProjectConfig('a', 'p', 'cfg');
    expect(count('getProjectConfig')).toBe(2);
  });

  it('workflow runs and executions are never shared', async () => {
    const { b, count } = counting();
    const c = requestClient(b);
    await c.executeWorkflow('a', 'p', 'w', {});
    await c.executeWorkflow('a', 'p', 'w', {});
    await c.getExecution('a', 'x');
    await c.getExecution('a', 'x');
    expect([count('executeWorkflow'), count('getExecution')]).toEqual([2, 2]);
  });

  it('a failed read is tried again by the next caller', async () => {
    let fail = true;
    const b = { getProjectConfig: async () => { if (fail) { fail = false; throw new Error('down'); } return { ok: true }; } } as unknown as RefoldBackend;
    const c = requestClient(b);
    await expect(c.getProjectConfig('a', 'p')).rejects.toThrow('down');
    await expect(c.getProjectConfig('a', 'p')).resolves.toEqual({ ok: true });
  });

  it('onceClient: env.client() is the same client all request long, and null without a backend', () => {
    const { b } = counting();
    let made = 0;
    const client = onceClient(() => { made++; return b; });
    expect(client()).toBe(client());
    expect(made).toBe(1);
    expect(onceClient(() => null)()).toBeNull();
  });
});

describe('requestClient: the project and its workflow list are kept between requests', () => {
  const scope = 'https://refold.test|rl-1';

  it('the next request reads them from the store; config values are always read fresh', async () => {
    const { b, count } = counting();
    const store = memStore();
    const first = requestClient(b, { store, scope });
    await Promise.all([first.listProjects('a', { search: 'x' }), first.listProjectWorkflows('a', 'p'), first.getProjectConfig('a', 'p')]);
    expect(store.data.get(LOOKUPS_KEY)).toMatchObject({ v: 1, scope });

    const next = requestClient(b, { store, scope, prefetched: store.get(LOOKUPS_KEY) });
    expect(await next.listProjects('a', { search: 'x' })).toMatchObject({ name: 'listProjects' });
    await next.listProjectWorkflows('a', 'p');
    await next.getProjectConfig('a', 'p');
    expect([count('listProjects'), count('listProjectWorkflows'), count('getProjectConfig')]).toEqual([1, 1, 2]);
  });

  it('after LOOKUP_TTL_MS, for another Refold or linked account, or once forgotten, they are read again', async () => {
    const { b, count } = counting();
    const store = memStore();
    let t = 1_000_000;
    await requestClient(b, { store, scope, now: () => t }).getProject('a', 'p');
    t += LOOKUP_TTL_MS - 1;
    await requestClient(b, { store, scope, now: () => t }).getProject('a', 'p');
    expect(count('getProject')).toBe(1);
    t += 2;
    await requestClient(b, { store, scope, now: () => t }).getProject('a', 'p');
    expect(count('getProject')).toBe(2);

    const c = requestClient(b, { store, scope, now: () => t });
    await forgetLookups(c);
    expect(store.data.get(LOOKUPS_KEY)).toBeNull();
    await requestClient(b, { store, scope, now: () => t }).getProject('a', 'p');
    expect(count('getProject')).toBe(3);

    // The store holds one installation's lookups: another Refold or linked account doesn't use them.
    await requestClient(b, { store, scope: 'https://other|rl-1', now: () => t }).getProject('a', 'p');
    expect(count('getProject')).toBe(4);
  });

  it('a store that fails only costs the lookup: the request goes on', async () => {
    const { b, count } = counting();
    const broken: RefoldStore = { get: async () => { throw new Error('kv down'); }, set: async () => { throw new Error('kv down'); } };
    const c = requestClient(b, { store: broken, scope });
    await expect(c.getProject('a', 'p')).resolves.toMatchObject({ name: 'getProject' });
    expect(count('getProject')).toBe(1);
  });
});
