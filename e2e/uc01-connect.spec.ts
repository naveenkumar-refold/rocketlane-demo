import { test, expect, jiraSettings, connectFakeJira } from './helpers';

test('UC1: admin connects Jira (Connect panel opens the Refold modal) and picks a setup', async ({ page, admin }) => {
  await jiraSettings(page);
  await expect(page.getByRole('heading', { name: 'Connect to Jira' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Mappings' })).toHaveCount(0);
  await page.getByTestId('jira-connect-panel').getByRole('button', { name: 'Log in to Jira' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Jira' });
  await expect(modal.getByLabel('Site Name')).toBeVisible();
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The Refold popup path is covered by the next test; here connect the fake Jira directly to test setup choice.
  await connectFakeJira(admin);
  await jiraSettings(page);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByText('safwaan-rl-jira.atlassian.net')).toBeVisible();
  await expect(page.getByText('Can create and edit work items in linked spaces')).toBeVisible();
  await expect(page.getByText('How projects connect to Jira')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Mappings' })).toHaveCount(0);

  // "Each project connects to its own space": saving ends here, no Mappings tab.
  await page.getByLabel(/Each project connects to its own space/).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved. Project owners can now set up Jira on their project’s Jira page.')).toBeVisible();
  await expect(page).toHaveURL(/integrations\/jira\/?$/);
  await expect(page.getByRole('tab', { name: 'Mappings' })).toHaveCount(0);
  expect((await admin.rpc('getConnection')).setup).toBe('per_project');

  // "One space for all projects": the Mappings tab opens with the Refold config's fields.
  await page.getByLabel(/One space for all projects/).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/integrations\/jira\/mappings$/);
  await expect(page.getByRole('tab', { name: 'Mappings' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Mappings' })).toBeVisible();
  await expect(page.getByTestId('jira-mapping-config-id')).toContainText('Config ID');
  expect((await admin.rpc('getConnection')).setup).toBe('single');
});

test('UC1: connecting Jira through Refold (modal + mock popup) connects the Jira integration', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations/jira');
  await page.getByTestId('jira-connect-panel').getByRole('button', { name: 'Log in to Jira' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Jira' });
  await modal.getByLabel('Site Name').fill('acme');
  const popupPromise = page.waitForEvent('popup');
  await modal.getByRole('button', { name: 'Connect' }).click();
  const popup = await popupPromise;
  await popup.waitForURL(/\/__refold\/oauth\//);
  await popup.getByRole('button', { name: 'Authorize' }).click();
  await expect(page.getByTestId('jira-connection-card')).toContainText('mock-user@acme', { timeout: 15_000 });
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('How projects connect to Jira')).toBeVisible();
});
