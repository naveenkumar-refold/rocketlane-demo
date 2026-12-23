import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// The Rocketlane app's Jira settings screen, in the harness page (apps/web/rl-app.html, `npm run dev:rl-app -w apps/web`). Every request
// goes through POST /app/rl-app/invoke → the app's jiraApi server action, which the server only registers outside production, so the
// default e2e servers (npm start) can't serve it. Run it against a harness by hand, e.g.:
//   NODE_ENV=test PORT=4095 DATABASE_URL=file:/tmp/x.db INTEGRATION_PROVIDER=fake npx tsx apps/server/src/index.ts
//   API_TARGET=http://localhost:4095 npm run dev:rl-app -w apps/web -- --port 5215
//   RL_APP_HARNESS_URL=http://localhost:5215 npx playwright test e2e/rl-app-harness.spec.ts
// RL_APP_SHOTS=<dir> also saves a screenshot of each tab.
const HARNESS = process.env.RL_APP_HARNESS_URL;
const SHOTS = process.env.RL_APP_SHOTS;
test.skip(!HARNESS, 'Set RL_APP_HARNESS_URL to a running rl-app harness (npm run dev:rl-app -w apps/web)');
// The project-tab test uses the Jira connection the first test makes.
test.describe.configure({ mode: 'serial' });

/** Toasts dismissed and the tab underline settled, so the picture shows the page. */
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  for (const x of await page.locator('.toast-x').all()) await x.click({ timeout: 1000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const combo = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
const pick = async (page: Page, label: string, option: RegExp | string) => {
  await combo(page, label).click();
  await page.getByRole('option', { name: option }).click();
};
const invoke = (page: Page, method: string, path: string, body?: unknown) =>
  page.request.post(`${HARNESS}/app/rl-app/invoke`, { data: { action: 'jiraApi', payload: { method, path, ...(body !== undefined ? { body } : {}) } } });

test('Rocketlane app: log in to Jira, choose one space for all projects, map the structure and the fields', async ({ page }) => {
  // Start disconnected, whatever an earlier run left behind
  const before = await (await invoke(page, 'GET', '/app/rl/connection')).json();
  if (before.body?.jira?.status !== 'not_connected') expect((await invoke(page, 'DELETE', '/app/refold/applications/jira/connections')).ok()).toBeTruthy();
  // The setup can't be cleared, only changed: start from "One space for all projects" so switching to per-project is a change.
  expect((await (await invoke(page, 'PUT', '/app/rl/setup', { setup: 'single' })).json()).status).toBe(200);

  await page.goto(`${HARNESS}/rl-app.html`);
  const app = page.getByTestId('rl-app-jira');
  await expect(app.getByRole('heading', { name: 'Jira', level: 1 })).toBeVisible();
  await expect(app.getByRole('tab')).toHaveText(['Connection']);
  const connect = page.getByTestId('jira-connect-panel');
  await expect(connect.getByRole('button', { name: 'Log in to Jira' })).toBeEnabled();
  await shot(page, '1-connection-not-connected');

  // Refold connect: Site Name, then the (mock) Atlassian popup
  await connect.getByRole('button', { name: 'Log in to Jira' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Jira' });
  await modal.getByLabel('Site Name').fill('acme');
  const popupPromise = page.waitForEvent('popup');
  await modal.getByRole('button', { name: 'Connect' }).click();
  const popup = await popupPromise;
  await popup.waitForURL(/\/__refold\/oauth\//);
  await popup.getByRole('button', { name: 'Authorize' }).click();

  const card = page.getByTestId('jira-connection-card');
  await expect(card).toContainText('Connected', { timeout: 15_000 });
  await expect(card).toContainText('acme.atlassian.net');
  await expect(page.getByRole('heading', { name: 'How projects connect to Jira' })).toBeVisible();

  // Each project on its own space: saved, with the note that it is set up per project
  await page.getByLabel(/Each project connects to its own space/).check();
  await expect(page.getByTestId('rl-app-per-project-note')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await expect(app.getByRole('tab')).toHaveText(['Connection']);

  await page.getByLabel(/One space for all projects/).check();
  await shot(page, '2-connection-connected');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(app.getByRole('tab')).toHaveText(['Connection', 'Mappings', 'Field mapping', 'Sync rules']);
  await expect(app.getByRole('tab', { name: 'Mappings' })).toHaveAttribute('aria-selected', 'true');

  // Mappings: the shared tab, through the server action
  await pick(page, 'Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  await pick(page, 'Project work type', 'Epic (level 1)');
  await pick(page, 'Task work type', 'Task (level 0)');
  await pick(page, 'Subtask work type', 'Sub-task (level -1)');
  const save = page.getByTestId('jira-mappings-save');
  if (await save.isEnabled()) {   // an earlier run against the same harness may have saved exactly this already
    await save.click();
    await expect(page.getByText('Jira space and structure saved.')).toBeVisible();
  }
  await expect(save).toBeDisabled();
  await expect(combo(page, 'Project work type')).toHaveText('Epic (level 1)');
  await shot(page, '3-mappings');

  // Field mapping
  await app.getByRole('tab', { name: 'Field mapping', exact: true }).click();
  await expect(page.getByTestId('jira-fm-table')).toBeVisible();
  await shot(page, '4-field-mapping');
});

test('Rocketlane app, project tab: each project links to its own space and has its own mapping', async ({ page }) => {
  const P = String(Date.now());  // a project that has never been linked
  const NAME = 'Globex Rollout';
  const tab = `${HARNESS}/rl-app.html?project=${P}&projectName=${encodeURIComponent(NAME)}`;
  const workspaceBefore = (await (await invoke(page, 'GET', '/app/refold/jira/structure')).json()).body;

  // One space for all projects: nothing to set up in the project
  expect((await (await invoke(page, 'PUT', '/app/rl/setup', { setup: 'single' })).json()).status).toBe(200);
  await page.goto(tab);
  const app = page.getByTestId('rl-app-project-jira');
  await expect(app.getByRole('heading', { name: 'Jira', level: 1 })).toBeVisible();
  await expect(page.getByTestId('rl-project-shared')).toContainText('one Jira space for all projects');
  await shot(page, '5-project-shared');

  // Each project its own space: Link to Jira, then its own Mappings
  expect((await (await invoke(page, 'PUT', '/app/rl/setup', { setup: 'per_project' })).json()).status).toBe(200);
  await page.reload();
  const gate = page.getByTestId('rl-project-link');
  await expect(gate).toContainText(`Link ${NAME} to Jira`);
  await expect(gate).toContainText('acme.atlassian.net');
  await shot(page, '6-project-link');
  await gate.getByRole('button', { name: 'Link to Jira' }).click();

  await expect(app.getByRole('tab')).toHaveText(['Jira link', 'Mappings', 'Field mapping', 'Sync rules']);
  await expect(app.getByRole('tab', { name: 'Mappings' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('jira-mappings')).toContainText(`How ${NAME} maps to Jira`);
  await expect(page.getByTestId('jira-mapping-config-id')).toContainText(`-project-${P}`);
  await pick(page, 'Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  await pick(page, 'Task work type', 'Task (level 0)');
  await page.getByTestId('jira-mappings-save').click();
  await expect(page.getByText('Jira space and structure saved.')).toBeVisible();
  await shot(page, '7-project-mappings');

  await app.getByRole('tab', { name: 'Field mapping', exact: true }).click();
  await expect(page.getByTestId('jira-fm-direction')).toContainText(NAME);
  await shot(page, '8-project-field-mapping');

  await app.getByRole('tab', { name: 'Jira link', exact: true }).click();
  await expect(page.getByTestId('rl-project-link-card')).toContainText(`-project-${P}`);

  // The workspace mapping is untouched
  const workspaceAfter = (await (await invoke(page, 'GET', '/app/refold/jira/structure')).json()).body;
  expect(workspaceAfter.configId).toBe(workspaceBefore.configId);
  expect(workspaceAfter.saved).toEqual(workspaceBefore.saved);
});

// One space for all projects, the project owner's side: a seeded project of the harness server's database (its "Jira Work Item ID").
const OWNER_PROJECT = process.env.RL_APP_PROJECT_ID ?? '343';
test('Project tab, one space for all projects: the owner links, changes and unlinks the project\'s Epic', async ({ page }) => {
  expect((await (await invoke(page, 'PUT', '/app/rl/setup', { setup: 'single' })).json()).status).toBe(200);
  const structure = (mode: string) => invoke(page, 'POST', '/app/refold/jira/structure', { space_id: '10000', project: '10101', phase: 'stays_phase', task: '10104', subtask: 'dont_sync', project_item_mode: mode });
  expect((await (await structure('link_existing')).json()).body.valid).toBe(true);
  await invoke(page, 'PUT', `/app/rl/project/work-item?rl_project=${OWNER_PROJECT}`, { id: null });

  const tab = `${HARNESS}/rl-app.html?project=${OWNER_PROJECT}&projectName=${encodeURIComponent('Acme onboarding')}`;
  await page.goto(tab);
  const card = page.getByTestId('rl-project-work-item');
  await expect(page.getByTestId('rl-project-shared')).toContainText('one Jira space for all projects');
  await expect(card).toContainText('each project links an existing Epic');
  await expect(page.getByTestId('rl-project-work-item-status')).toContainText('Not linked · not syncing');
  const picker = page.getByTestId('jira-shared-item-picker');
  await expect(picker.getByRole('option')).toHaveCount(3);
  await page.getByLabel('Search Epic work items').fill('acme');
  await picker.getByRole('option', { name: /SCRUM-12/ }).click();
  await page.getByTestId('rl-project-work-item-save').click();
  await expect(page.getByText('Acme onboarding is linked to SCRUM-12 — Acme onboarding.')).toBeVisible();
  await expect(page.getByTestId('rl-project-work-item-status')).toContainText('Linked to SCRUM-12 — Acme onboarding');
  await shot(page, '9-project-owner-linked');

  // Owner decides: unlink means a new Epic is created; Change offers create or link
  await structure('owner_decides');
  await page.reload();
  await expect(page.getByTestId('rl-project-work-item-status')).toContainText('Linked to SCRUM-12 — Acme onboarding');
  await page.getByTestId('rl-project-work-item-unlink').click();
  await expect(page.getByTestId('rl-project-work-item-status')).toContainText('A new Epic is created when Acme onboarding syncs');
  await page.getByTestId('rl-project-work-item-change').click();
  await page.getByRole('radio', { name: /Link an existing Epic/ }).check();
  await picker.getByRole('option', { name: /SCRUM-7/ }).click();
  await shot(page, '10-project-owner-decides');
  await page.getByTestId('rl-project-work-item-save').click();
  await expect(page.getByTestId('rl-project-work-item-status')).toContainText('Linked to SCRUM-7 — All customers');
  const saved = await (await invoke(page, 'GET', `/app/rl/project/work-item?rl_project=${OWNER_PROJECT}`)).json();
  expect(saved.body.linkedId).toBe('10046');

  // Create a new Epic for each project: nothing for the owner to choose
  await structure('create_per_project');
  await page.reload();
  await expect(page.getByTestId('rl-project-work-item-info')).toContainText('A new Epic is created for Acme onboarding when it syncs');
  await expect(card).toHaveCount(0);
});
