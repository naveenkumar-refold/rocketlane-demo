import { test, expect } from './helpers';

test('Integrations page: no Advanced Jira hero; the Jira card opens the Jira page', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations');
  await expect(page.getByTestId('rf-app-slack')).toBeVisible();
  await expect(page.getByTestId('int-jira-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Advanced Jira' })).toHaveCount(0);
  const card = page.getByTestId('rf-app-jira');
  await expect(card).toContainText('Advanced sync');
  await card.click({ position: { x: 150, y: 90 } });           // anywhere on the card
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await expect(page.getByRole('heading', { name: 'Jira', exact: true })).toBeVisible();
  await expect(page.getByTestId('jira-stepper')).toBeVisible();
  for (const t of ['Connection', 'Logs', 'Refold mapping']) await expect(page.getByRole('tab', { name: t })).toBeVisible();
});

test('Jira card is keyboard accessible and other cards do not navigate', async ({ page }) => {
  await page.goto('/settings/integrations');
  await page.getByTestId('rf-jira-open').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await page.goto('/settings/integrations');
  await page.getByTestId('rf-app-slack').getByRole('heading').click();
  await expect(page).toHaveURL(/\/settings\/integrations$/);
});

test('old advanced-jira URLs redirect, tabs included', async ({ page }) => {
  await page.goto('/settings/integrations/advanced-jira');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await page.goto('/settings/integrations/advanced-jira/logs');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira\/logs$/);
});

test('Jira page: Connect panel opens the Refold modal; Refold mapping tab degrades or renders', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations/jira');
  await expect(page.getByTestId('jira-connect-panel')).toBeVisible();
  await page.getByRole('tab', { name: 'Refold mapping' }).click();
  await expect(page).toHaveURL(/\/jira\/refold$/);
  // Either the server serves the overview (table + push) or the tab shows its empty state.
  await expect(page.getByTestId('refold-mapping').or(page.getByTestId('refold-mapping-empty'))).toBeVisible();
});

test('Refold connection on the Jira card: Disconnect is danger-coloured, Reconnect is warning-coloured', async ({ page }) => {
  await page.goto('/settings/integrations');
  const slack = page.getByTestId('rf-app-slack');
  await expect(slack.getByRole('button', { name: /^Disconnect/ })).toHaveClass(/btn-danger-outline/);
  await expect(slack.getByRole('button', { name: /^Reconnect/ })).toHaveClass(/btn-warning/);
  await expect(page.getByTestId('rf-app-salesforce').getByRole('button', { name: 'Connect' })).toHaveClass(/btn-primary/);
  await slack.getByRole('button', { name: /^Disconnect/ }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Disconnect' })).toHaveClass(/btn-danger(?!-)/);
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
