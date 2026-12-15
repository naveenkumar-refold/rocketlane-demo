import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = 'http://localhost:4090';
const ADMIN = { 'x-admin-token': 'dev-admin-token' };
const KEY = { 'api-key': 'rl-mock-dev-key' };

export interface JiraItem { key: string; type: string; summary: string; status: string; assigneeEmail: string | null; parentKey: string | null; spaceKey: string; labels: string[]; dueDate: string | null; description: string | null }

/** Server-side helpers for setup and for simulating Jira-side changes. The UI is what the specs assert on. */
export class Admin {
  constructor(private r: APIRequestContext) {}
  private async ok<T>(p: Promise<{ ok(): boolean; status(): number; text(): Promise<string>; json(): Promise<any> }>): Promise<T> {
    const res = await p;
    if (!res.ok()) throw new Error(`${res.status()} ${await res.text()}`);
    return res.json();
  }
  reset() { return this.ok(this.r.post(`${API}/__admin/reset`, { headers: ADMIN })); }
  preset(name: 'setup1-mapped' | 'setup2') { return this.ok(this.r.post(`${API}/__admin/jira/preset/${name}`, { headers: ADMIN })); }
  syncNow() { return this.ok(this.r.post(`${API}/__admin/jira/sync-now`, { headers: ADMIN })); }
  /** Settle the sync: outbound jobs, then inbound changes, then anything those caused. */
  async settle() { for (let i = 0; i < 3; i++) await this.syncNow(); }
  async items(space?: string): Promise<JiraItem[]> { return (await this.ok<{ items: JiraItem[] }>(this.r.get(`${API}/__admin/jira/items${space ? `?space=${space}` : ''}`, { headers: ADMIN }))).items; }
  jiraEdit(key: string, patch: Record<string, unknown>) { return this.ok<JiraItem>(this.r.post(`${API}/__admin/jira/items/${key}`, { headers: ADMIN, data: patch })); }
  jiraCreate(body: Record<string, unknown>) { return this.ok<JiraItem>(this.r.post(`${API}/__admin/jira/items`, { headers: ADMIN, data: body })); }
  tokenError() { return this.ok(this.r.post(`${API}/__admin/jira/token-error`, { headers: ADMIN })); }
  removeWorkType(space: string, name: string) { return this.ok(this.r.post(`${API}/__admin/jira/spaces/${space}/work-types/${encodeURIComponent(name)}/remove`, { headers: ADMIN })); }
  restoreWorkType(space: string, name: string) { return this.ok(this.r.post(`${API}/__admin/jira/spaces/${space}/work-types/${encodeURIComponent(name)}/restore`, { headers: ADMIN })); }
  async projects(): Promise<Array<{ projectId: number; projectName: string }>> { return (await this.ok<any>(this.r.get(`${API}/api/1.0/projects?pageSize=100`, { headers: KEY }))).data ?? []; }
  async projectId(name: string) { const p = (await this.projects()).find((x) => x.projectName === name); if (!p) throw new Error(`no project ${name}`); return p.projectId; }
  async tasks(projectId: number): Promise<Array<{ taskId: number; taskName: string; status: { value: number; label: string }; dueDate?: string; phase?: { phaseId: number; phaseName: string } }>> {
    return (await this.ok<any>(this.r.get(`${API}/api/1.0/tasks?projectId.eq=${projectId}&pageSize=100`, { headers: KEY }))).data ?? [];
  }
  rpc<T = any>(method: string, args: unknown[] = []) { return this.ok<{ result: T }>(this.r.post(`${API}/app/jira/rpc/${method}`, { data: { args } })).then((x) => x.result); }
}

export const test = base.extend<{ admin: Admin }>({
  admin: async ({ request }, use) => {
    const admin = new Admin(request);
    await admin.reset();
    await use(admin);
  },
});
export { expect };

export const jiraSettings = (page: Page, tab = '') => page.goto(`/settings/integrations/jira/${tab}`);
/** Connects the fake Jira directly through the provider (fast path for UCs that aren't about connecting; the Refold connect path is covered by uc01). */
export async function connectFakeJira(admin: Admin, siteMatch = /safwaan-rl-jira/) {
  const sites = await admin.rpc<Array<{ id: string; url: string }>>('listSites');
  await admin.rpc('completeConnect', [sites.find((s) => siteMatch.test(s.url))!.id]);
}
export const projectJira = (page: Page, projectId: number) => page.goto(`/projects/${projectId}/settings/jira`);

/** Sets the due date in the open task pane (the date popover's "Due" input). */
export async function setPaneDueDate(page: Page, iso: string) {
  await page.getByRole('button', { name: 'Due date', exact: true }).click();
  await page.getByLabel('Due', { exact: true }).fill(iso);
}

/** Opens a custom Select (role=combobox) by its accessible name and picks an option. */
export async function choose(page: Page, comboName: string | RegExp, option: string | RegExp) {
  await page.getByRole('combobox', { name: comboName, exact: typeof comboName === 'string' }).click();
  await page.getByRole('option', { name: option }).click();
}

/** Rows of a Logs table whose event text matches. */
export const logRow = (page: Page, text: string | RegExp) => page.locator('table.jr-logs tbody tr', { hasText: text });

/** Setup 1 preset, then Acme Onboarding linked through the API (UCs that don't test linking itself). */
export async function linkedAcme(admin: Admin, existingTasks: 'create' | 'skip' = 'skip') {
  await admin.preset('setup1-mapped');
  const pid = await admin.projectId('Acme Onboarding');
  await admin.rpc('linkProject', [pid, { existingTasks }]);
  await admin.settle();
  return pid;
}
export const taskIdOf = async (admin: Admin, pid: number, name: string) => (await admin.tasks(pid)).find((t) => t.taskName === name)!.taskId;
export const openTask = (page: Page, pid: number, taskId: number) => page.goto(`/projects/${pid}/list?task=${taskId}`);
export const moreActions = async (page: Page, item: string | RegExp) => {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: item }).click();
};
