import { test, expect } from './helpers';

// Mock mode: the in-process Refold has one project, "Rocketlane - Jira Integration", with apps jira + rocketlane,
// six config fields the Jira mapping manages, one unmanaged "Sync comments" boolean and two workflows.
const NAME = 'Rocketlane - Jira Integration';
const MANAGED = ['Setup Mode', 'Jira Space', 'Structure Mapping', 'Field Mappings', 'Value Mappings', 'Rocketlane Project ID'];
const projectTab = (page: import('@playwright/test').Page) => page.goto('/settings/integrations/jira/project');

test('Refold project tab: header, apps and the old tab URL', async ({ page }) => {
  await page.goto('/settings/integrations/jira/refold');
  await expect(page).toHaveURL(/\/jira\/project$/);
  await expect(page.getByRole('tab', { name: 'Refold project' })).toHaveAttribute('aria-selected', 'true');

  const head = page.getByTestId('rf-project-header');
  await expect(head).toContainText(NAME);
  await expect(head.getByTestId('rf-config-default')).toBeVisible();
  await expect(head.getByRole('combobox', { name: 'Config' })).toBeVisible();

  const apps = page.getByTestId('rf-project-app');
  await expect(apps).toHaveCount(2);
  await expect(page.locator('[data-testid="rf-project-app"][data-app="jira"]')).toBeVisible();
  await expect(page.locator('[data-testid="rf-project-app"][data-app="rocketlane"]')).toBeVisible();
  // Not connected yet in a fresh mock: Connect is the primary action
  await expect(page.locator('[data-testid="rf-project-app"][data-app="jira"]').getByRole('button', { name: 'Connect' })).toHaveClass(/btn-primary/);
});

test('Refold project tab: config fields, managed ones are read-only, unmanaged ones save', async ({ page }) => {
  await projectTab(page);
  const fields = page.locator('[data-testid="rf-project-field"][data-scope="project"]');
  await expect(fields).toHaveCount(7);
  for (const n of MANAGED) {
    await expect(page.locator(`[data-testid="rf-project-field"][data-scope="project"][data-field="${n}"]`)).toContainText('Managed by Jira mapping');
  }
  await expect(page.getByTestId('rf-managed-badge')).toHaveCount(MANAGED.length);

  const save = page.getByTestId('rf-project-save');
  await expect(save).toBeDisabled();
  await expect(save).toHaveClass(/btn-primary/);

  const sync = page.locator('[data-testid="rf-project-field"][data-field="Sync comments"]');
  const sw = sync.getByRole('switch');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(save).toBeEnabled();

  // Discard puts it back
  await page.getByTestId('rf-project-discard').click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(save).toBeDisabled();

  await sw.click();
  await save.click();
  await expect(page.getByText('Saved to the Refold project')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.reload();
  await expect(page.locator('[data-testid="rf-project-field"][data-field="Sync comments"]').getByRole('switch')).toHaveAttribute('aria-checked', 'true');
});

test('Refold project tab: workflows toggle and edit their fields', async ({ page }) => {
  await projectTab(page);
  const wfs = page.getByTestId('rf-project-workflow');
  await expect(wfs).toHaveCount(2);
  const out = page.locator('[data-testid="rf-project-workflow"][data-workflow="Rocketlane to Jira"]');
  const inn = page.locator('[data-testid="rf-project-workflow"][data-workflow="Jira to Rocketlane"]');
  await expect(out).toBeVisible();
  await expect(inn).toBeVisible();

  const sw = out.getByRole('switch', { name: 'Enable Rocketlane to Jira' });
  const before = await sw.getAttribute('aria-checked');
  await sw.click();
  await expect(sw).not.toHaveAttribute('aria-checked', before!);
  await page.reload();
  await expect(page.locator('[data-testid="rf-project-workflow"][data-workflow="Rocketlane to Jira"]').getByRole('switch')).not.toHaveAttribute('aria-checked', before!);

  // Workflow field "Rules" is editable and saved through the same Save button
  const rules = inn.locator('[data-field="Rules"]');
  await expect(rules).toBeVisible();
  const input = rules.locator('input, textarea').first();
  await input.fill('[]');
  await page.getByTestId('rf-project-save').click();
  await expect(page.getByText('Saved to the Refold project')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-testid="rf-project-workflow"][data-workflow="Jira to Rocketlane"] [data-field="Rules"]').locator('input, textarea').first()).toHaveValue('[]');
});

test('Refold project tab: every prototype concept is bound in mock mode', async ({ page }) => {
  await projectTab(page);
  const rows = page.getByTestId('rf-binding-row');
  await expect(rows).toHaveCount(8);
  await expect(page.locator('[data-testid="rf-binding-row"][data-bound="true"]')).toHaveCount(8);
  await expect(page.getByTestId('rf-binding-missing')).toHaveCount(0);
  await expect(rows.first()).toContainText('Bound');
  await expect(page.getByRole('button', { name: 'Push to Refold' })).toBeVisible();
});

test('Integrations page summarises the project and links to its tab', async ({ page }) => {
  await page.goto('/settings/integrations');
  const line = page.getByTestId('rf-project-summary');
  await expect(line).toContainText(`Project: ${NAME} · 2 apps · 7 config fields · 2 workflows`);
  await line.getByRole('link').click();
  await expect(page).toHaveURL(/\/settings\/integrations\/jira\/project$/);
});
