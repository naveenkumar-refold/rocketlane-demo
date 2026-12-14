import { test, expect } from './helpers';

test('Refold mock: browse the catalog, connect an app through the hosted page, then disconnect it', async ({ page }) => {
  await page.goto('/settings/integrations');
  await expect(page.getByTestId('int-jira-card')).toBeVisible();            // Advanced Jira hero stays on top
  await expect(page.getByTestId('refold-panel')).toContainText('Mock');
  const catalog = page.getByRole('region', { name: 'Integration catalog' });
  await expect(catalog.locator('[data-testid^="rf-app-"]')).toHaveCount(8);

  // Filters and search
  await catalog.getByRole('button', { name: /^Connected/ }).click();
  await expect(catalog.locator('[data-testid^="rf-app-"]')).toHaveCount(2);
  await expect(page.getByTestId('rf-app-slack')).toBeVisible();
  await catalog.getByRole('button', { name: /^Not connected/ }).click();
  await expect(catalog.locator('[data-testid^="rf-app-"]')).toHaveCount(6);
  await expect(page.getByTestId('rf-app-slack')).toHaveCount(0);
  await catalog.getByRole('button', { name: /^All/ }).click();
  await catalog.getByLabel('Search integrations').fill('sales');
  await expect(catalog.locator('[data-testid^="rf-app-"]')).toHaveCount(1);
  await catalog.getByLabel('Search integrations').fill('');

  // Connect Zendesk: hosted page -> Authorize -> back with a toast
  await page.getByTestId('rf-app-zendesk').getByRole('button', { name: 'Connect' }).click();
  await expect(page).toHaveURL(/\/__refold\/connect\//);
  const hosted = page.url();
  await expect(page.getByTestId('mock-hosted-page')).toContainText('Connect Zendesk');
  await page.getByRole('button', { name: 'Authorize' }).click();
  await expect(page).toHaveURL(/\/settings\/integrations$/);
  await expect(page.getByText('Zendesk connected')).toBeVisible();
  const zendesk = page.getByTestId('rf-app-zendesk');
  await expect(zendesk).toHaveAttribute('data-connected', 'true');
  await expect(zendesk.getByText('Connected', { exact: true })).toBeVisible();

  // The link is single-use
  await page.goto(hosted);
  await expect(page.getByTestId('mock-hosted-expired')).toBeVisible();

  // Filter Connected now shows 3; disconnect Zendesk
  await page.goto('/settings/integrations');
  await page.getByRole('region', { name: 'Integration catalog' }).getByRole('button', { name: /^Connected/ }).click();
  await expect(page.locator('[data-testid^="rf-app-"]')).toHaveCount(3);
  await page.getByTestId('rf-app-zendesk').getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog', { name: 'Disconnect Zendesk?' }).getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByText('Zendesk disconnected')).toBeVisible();
  await expect(page.getByTestId('rf-app-zendesk')).toHaveCount(0);   // filtered out of "Connected"
  await page.getByRole('region', { name: 'Integration catalog' }).getByRole('button', { name: /^Not connected/ }).click();
  await expect(page.getByTestId('rf-app-zendesk')).toHaveAttribute('data-connected', 'false');
});

test('Refold: Configure drawer tests the connection and saves', async ({ page }) => {
  await page.goto('/settings/integrations');
  await page.getByRole('button', { name: 'Configure' }).click();
  const drawer = page.getByRole('dialog', { name: 'Configure Refold' });
  await drawer.getByRole('button', { name: 'Test connection' }).click();
  await expect(drawer.getByTestId('rf-test-result')).toContainText('8 apps available');
  await drawer.getByLabel('Linked account name').fill('Acme workspace');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Refold settings saved (mock mode)')).toBeVisible();
  await expect(page.getByTestId('refold-panel')).toContainText('Acme workspace');
});
