import { test, expect, choose, jiraSettings } from './helpers';

test('UC6: a labelled Jira work item comes back as a Rocketlane task', async ({ page, admin }) => {
  await admin.preset('setup1-mapped');
  const pid = await admin.projectId('Acme Onboarding');

  // Admin: Sync rules -> Jira to Rocketlane, label contains "customer-visible".
  await jiraSettings(page, 'mapping');
  await page.getByRole('tab', { name: 'Sync rules' }).click();
  await page.getByRole('switch', { name: 'Create Rocketlane tasks from Jira work items' }).click();
  await choose(page, 'Inbound rule', 'a work item that meets conditions');
  const inbound = page.locator('#jr-inbound');
  await inbound.getByRole('button', { name: '+ Add condition' }).click();
  await inbound.getByRole('combobox', { name: 'Field', exact: true }).click();
  await page.getByRole('option', { name: 'Labels' }).click();
  await inbound.getByLabel('Value').fill('customer-visible');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Mapping saved.')).toBeVisible();

  await admin.rpc('linkProject', [pid, { existingTasks: 'skip' }]);
  const epic = (await admin.items('SCRUM')).find((i) => i.type === 'Epic' && i.summary === 'Acme Onboarding')!;

  // Engineering raises two Stories under the Epic; only the labelled one qualifies.
  await admin.jiraCreate({ space: 'SCRUM', type: 'Story', summary: 'Customer asked for audit export', parentKey: epic.key, labels: ['customer-visible'] });
  await admin.jiraCreate({ space: 'SCRUM', type: 'Story', summary: 'Internal refactor', parentKey: epic.key, labels: ['internal'] });
  await admin.settle();

  await page.goto(`/projects/${pid}/list`);
  const row = page.locator('tr', { hasText: 'Customer asked for audit export' }).first();
  await expect(row).toBeVisible();
  await expect(row.getByText(/SCRUM-\d+/)).toBeVisible();
  await expect(page.locator('tr', { hasText: 'Internal refactor' })).toHaveCount(0);

  // The log says where it came from.
  await jiraSettings(page, 'logs');
  await expect(page.locator('table.jr-logs tbody tr', { hasText: /Created task “Customer asked for audit export” from SCRUM-\d+/ })).toContainText('Synced');

  // And it keeps syncing: a Jira rename shows up on the task.
  const created = (await admin.items('SCRUM')).find((i) => i.summary === 'Customer asked for audit export')!;
  await admin.jiraEdit(created.key, { summary: 'Customer asked for audit export (CSV)' });
  await admin.settle();
  await page.goto(`/projects/${pid}/list`);
  await expect(page.locator('tr', { hasText: 'Customer asked for audit export (CSV)' }).first()).toBeVisible();
});
