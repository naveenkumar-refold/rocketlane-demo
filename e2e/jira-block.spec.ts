import { test, expect } from './helpers';

test('Integrations page: no Advanced Jira hero; the Jira app opens the Jira page', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations');
  await expect(page.getByTestId('int-jira-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Advanced Jira' })).toHaveCount(0);
  const card = page.locator('[data-testid="rf-project-app"][data-app="jira"]');
  await expect(card).toContainText('Advanced sync');
  await card.getByTestId('rf-jira-open').click();
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await expect(page.getByRole('heading', { name: 'Jira', exact: true })).toBeVisible();
  await expect(page.getByTestId('jira-stepper')).toBeVisible();
  for (const t of ['Connection', 'Logs', 'Refold mapping']) await expect(page.getByRole('tab', { name: t })).toBeVisible();
});

test('Jira “Set up sync” is keyboard accessible and other app cards do not navigate', async ({ page }) => {
  await page.goto('/settings/integrations');
  await page.getByTestId('rf-jira-open').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await page.goto('/settings/integrations');
  await page.locator('[data-testid="rf-project-app"][data-app="salesforce"]').click({ position: { x: 20, y: 20 } });
  await expect(page).toHaveURL(/\/settings\/integrations$/);
});

test('old advanced-jira URLs redirect, tabs included', async ({ page }) => {
  await page.goto('/settings/integrations/advanced-jira');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await page.goto('/settings/integrations/advanced-jira/logs');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira\/logs$/);
});

test('Jira page: Connect panel opens the Refold modal; Refold mapping tab renders', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations/jira');
  await expect(page.getByTestId('jira-connect-panel')).toBeVisible();
  await page.getByRole('tab', { name: 'Refold mapping' }).click();
  await expect(page).toHaveURL(/\/jira\/refold$/);
  await expect(page.getByTestId('refold-mapping')).toBeVisible();
  await expect(page.getByTestId('rf-project-header')).toHaveCount(0);   // the project itself lives on Settings → Integrations
});

test('project app buttons are colour coded: Connect primary, Reconnect warning, Disconnect danger', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations');
  const bob = page.locator('[data-testid="rf-project-app"][data-app="hibob"]');
  await expect(bob.getByRole('button', { name: 'Connect' })).toHaveClass(/btn-primary/);
  await bob.getByRole('button', { name: 'Connect' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect HiBob' });
  await modal.getByLabel('Service User ID').fill('svc-1');
  await modal.getByLabel('Token').fill('fake-token-value');
  await modal.getByRole('button', { name: 'Connect' }).click();
  await expect(bob).toHaveAttribute('data-connected', 'true');
  await expect(bob.getByRole('button', { name: 'Disconnect' })).toHaveClass(/btn-danger-outline/);
  await expect(bob.getByRole('button', { name: 'Reconnect' })).toHaveClass(/btn-warning/);
  await bob.getByRole('button', { name: 'Disconnect' }).click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Disconnect' });
  await expect(confirm).toHaveClass(/btn-danger(?!-)/);
  await confirm.click();                                        // leave the mock as it was
  await expect(bob).toHaveAttribute('data-connected', 'false');
});

test('settings navigation collapses to an icon rail and the choice persists', async ({ page }) => {
  await page.goto('/settings/integrations');
  const nav = page.getByTestId('settings-nav');
  const toggle = page.getByTestId('settings-nav-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByText('Webhooks')).toBeVisible();
  const wide = (await nav.boundingBox())!.width;
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByText('Webhooks')).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Webhooks' })).toHaveAttribute('title', 'Webhooks');
  await expect.poll(async () => (await nav.boundingBox())!.width).toBeLessThan(70);
  expect(wide).toBeGreaterThan(200);
  expect(await page.evaluate(() => localStorage.getItem('rl.settingsNavCollapsed'))).toBe('true');
  await page.reload();
  await expect(page.getByTestId('settings-nav-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('settings-nav').getByRole('link', { name: 'Webhooks' }).click();   // icon links still navigate
  await expect(page).toHaveURL(/settings\/webhooks/);
  await page.getByTestId('settings-nav-toggle').click();
  await expect(page.getByTestId('settings-nav').getByText('Webhooks')).toBeVisible();
});
