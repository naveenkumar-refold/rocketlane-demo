import { test, expect } from './helpers';

const CARDS = ['Zapier', 'Jira', 'Salesforce', 'Slack', 'Workato', 'HubSpot', 'NetSuite'];

test('Integrations page: the design’s seven cards; only Jira opens a page', async ({ page }) => {
  await page.goto('/settings/integrations');
  const cards = page.getByTestId('int-cards');
  for (const n of CARDS) await expect(cards.getByRole('heading', { name: n, exact: true })).toBeVisible();
  await expect(cards.locator('[data-testid^="int-card-"]')).toHaveCount(7);
  await expect(cards.getByRole('link')).toHaveCount(1);                    // the dummies are not links
  await expect(page.getByTestId('rf-project-header')).toHaveCount(0);       // no Refold project contents here any more
  await page.getByTestId('int-card-salesforce').click();
  await expect(page).toHaveURL(/\/settings\/integrations$/);
  await page.getByTestId('int-card-jira').click();
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await expect(page.getByRole('heading', { name: 'Jira', exact: true })).toBeVisible();
  for (const t of ['Connection', 'Logs']) await expect(page.getByRole('tab', { name: t })).toBeVisible();
});

test('Jira card is keyboard accessible', async ({ page }) => {
  await page.goto('/settings/integrations');
  await page.getByTestId('int-card-jira').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
});

test('old advanced-jira URLs redirect, tabs included', async ({ page }) => {
  await page.goto('/settings/integrations/advanced-jira');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await page.goto('/settings/integrations/advanced-jira/logs');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira\/logs$/);
});

test('old Jira tab URLs land on the page; Mappings needs the one-space setup', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations/jira/refold');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);   // not connected: no Mappings tab, back to Connection
  await expect(page.getByTestId('jira-connect-panel')).toBeVisible();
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
