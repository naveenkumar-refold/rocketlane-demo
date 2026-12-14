import { test, expect, jiraSettings } from './helpers';

test('UC1: admin connects Jira and picks a setup', async ({ page, admin }) => {
  await jiraSettings(page);
  await expect(page.getByRole('heading', { name: 'Connect to Jira' })).toBeVisible();
  await page.getByRole('button', { name: /Log in to Jira/ }).click();

  await expect(page).toHaveURL(/oauth\/atlassian\/consent/);
  await expect(page.getByRole('heading', { name: /requesting access to your Atlassian account/ })).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();

  // Connection tab: site, account, status, last sync, then the two setups.
  await expect(page).toHaveURL(/advanced-jira/);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByText('safwaan-rl-jira.atlassian.net')).toBeVisible();
  await expect(page.getByText('Can create and edit work items in linked spaces')).toBeVisible();
  await expect(page.getByText('How projects connect to Jira')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Mapping' })).toHaveCount(0);

  await page.getByLabel(/One space for all projects/).check();
  await page.getByRole('button', { name: 'Continue to Mapping' }).click();
  await expect(page).toHaveURL(/advanced-jira\/mapping/);
  await expect(page.getByRole('heading', { name: 'Mapping' })).toBeVisible();
  expect((await admin.rpc('getConnection')).setup).toBe('single');
  await page.pause();
});
