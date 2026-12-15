import { test, expect, jiraSettings, connectFakeJira } from './helpers';

test('UC1: admin connects Jira (Connect panel opens the Refold modal) and picks a setup', async ({ page, admin }) => {
  await jiraSettings(page);
  await expect(page.getByRole('heading', { name: 'Connect Jira' })).toBeVisible();
  await expect(page.getByTestId('jira-stepper')).toContainText('Connect Jira through Refold');
  await page.getByTestId('jira-connect-panel').getByRole('button', { name: 'Connect Jira' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Jira' });
  await expect(modal.getByLabel('Site Name')).toBeVisible();
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Until feature/jira-refold-backend derives the Jira connection from Refold, connect the fake Jira directly.
  await connectFakeJira(admin);
  await jiraSettings(page);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByText('safwaan-rl-jira.atlassian.net')).toBeVisible();
  await expect(page.getByText('Can create and edit work items in linked spaces')).toBeVisible();
  await expect(page.getByText('How projects connect to Jira')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Mapping', exact: true })).toHaveCount(0);

  await page.getByLabel(/One space for all projects/).check();
  await page.getByRole('button', { name: 'Continue to Mapping' }).click();
  await expect(page).toHaveURL(/integrations\/jira\/mapping/);
  await expect(page.getByRole('heading', { name: 'Mapping' })).toBeVisible();
  expect((await admin.rpc('getConnection')).setup).toBe('single');
});

// enable after feature/jira-refold-backend: a Refold-mock Jira connect must make the Jira connection connected.
test.fixme('UC1: connecting Jira through Refold (modal + mock popup) connects the Jira integration', async ({ page }) => {
  await page.goto('/settings/integrations/jira');
  await page.getByTestId('jira-connect-panel').getByRole('button', { name: 'Connect Jira' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Jira' });
  await modal.getByLabel('Site Name').fill('acme');
  const popupPromise = page.waitForEvent('popup');
  await modal.getByRole('button', { name: 'Connect' }).click();
  const popup = await popupPromise;
  await popup.waitForURL(/\/__refold\/oauth\//);
  await popup.getByRole('button', { name: 'Authorize' }).click();
  await expect(page.getByTestId('jira-refold-connections')).toContainText('mock-user@acme', { timeout: 15_000 });
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('How projects connect to Jira')).toBeVisible();
});
