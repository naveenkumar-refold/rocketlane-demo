import { test, expect } from './helpers';

// Mock mode: the in-process Refold has one project, "Rocketlane - Jira Integration", with apps jira, rocketlane, salesforce and hibob,
// six config fields the Jira mapping manages, one unmanaged "Sync comments" boolean and two workflows.
// The project is shown directly on Settings → Integrations; the Jira page keeps only the "Refold mapping" tab.
const NAME = 'Rocketlane - Jira Integration';
const MANAGED = ['Setup Mode', 'Jira Space', 'Structure Mapping', 'Field Mappings', 'Value Mappings', 'Rocketlane Project ID'];
const projectTab = (page: import('@playwright/test').Page) => page.goto('/settings/integrations');

test('Integrations page shows the Refold project itself: header, apps, no catalog', async ({ page }) => {
  await page.goto('/settings/integrations');
  await expect(page.getByRole('region', { name: 'Integration catalog' })).toHaveCount(0);
  await expect(page.getByTestId('rf-project-summary')).toHaveCount(0);
  await expect(page.getByTestId('refold-panel')).not.toContainText('Base URL');

  const head = page.getByTestId('rf-project-header');
  await expect(head).toContainText(NAME);
  await expect(head.getByTestId('rf-config-default')).toBeVisible();
  await expect(head.getByRole('combobox', { name: 'Config' })).toBeVisible();

  const apps = page.getByTestId('rf-project-app');
  await expect(apps).toHaveCount(4);
  for (const slug of ['jira', 'rocketlane', 'salesforce', 'hibob']) await expect(page.locator(`[data-testid="rf-project-app"][data-app="${slug}"]`)).toBeVisible();
  // Not connected yet in a fresh mock: Connect is the primary action
  await expect(page.locator('[data-testid="rf-project-app"][data-app="jira"]').getByRole('button', { name: 'Connect' })).toHaveClass(/btn-primary/);
  await expect(page.locator('[data-testid="rf-project-app"][data-app="jira"]')).toContainText('Advanced sync');
});

test('old project tab URLs land on the Jira page’s Refold mapping tab', async ({ page }) => {
  await page.goto('/settings/integrations/jira/project');
  await expect(page).toHaveURL(/\/jira\/refold$/);
  await expect(page.getByRole('tab', { name: 'Refold mapping' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('rf-project-pointer')).toContainText(NAME);
  await page.getByTestId('rf-project-pointer').getByRole('link').click();
  await expect(page).toHaveURL(/\/settings\/integrations$/);
});

test('Integrations page: config fields, managed ones are read-only, unmanaged ones save', async ({ page }) => {
  await projectTab(page);
  const fields = page.locator('[data-testid="rf-project-field"][data-scope="project"]');
  await expect(fields).toHaveCount(7);
  for (const n of MANAGED) {
    await expect(page.locator(`[data-testid="rf-project-field"][data-scope="project"][data-field="${n}"]`)).toContainText('Managed by Jira mapping');
  }
  // 6 project fields + the "Rules" field of each of the 2 workflows
  await expect(page.getByTestId('rf-managed-badge')).toHaveCount(MANAGED.length + 2);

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

test('Integrations page: workflows toggle; their mapped fields are read-only', async ({ page }) => {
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

  // Workflow field "Rules" holds the Jira mapping's sync rules, so it is read-only here
  const rules = inn.locator('[data-field="Rules"]');
  await expect(rules).toBeVisible();
  await expect(rules).toContainText('Managed by Jira mapping');
});

test('Jira page Refold mapping tab: every prototype concept is bound in mock mode', async ({ page }) => {
  await page.goto('/settings/integrations/jira/refold');
  const rows = page.getByTestId('rf-binding-row');
  // 13 concepts in the table; the 6 that live in the project config (8 fields / workflows) are all bound in the mock
  await expect(rows).toHaveCount(13);
  await expect(page.locator('[data-testid="rf-binding-row"][data-bound="true"]')).toHaveCount(6);
  await expect(page.getByTestId('rf-binding-bound')).toHaveCount(8);
  await expect(page.getByTestId('rf-binding-missing')).toHaveCount(0);
  await expect(page.locator('[data-testid="rf-binding-row"][data-key="field_mappings"]')).toContainText('Bound');
  await expect(page.getByRole('button', { name: 'Push to Refold' })).toBeVisible();
});
