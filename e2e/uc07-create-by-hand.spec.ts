import { test, expect, linkedAcme, moreActions, openTask, taskIdOf } from './helpers';

test('UC7: create a Jira work item by hand for a task the rules do not catch', async ({ page, admin }) => {
  const pid = await linkedAcme(admin);
  const taskId = await taskIdOf(admin, pid, 'Import customer data');
  await openTask(page, pid, taskId);

  const section = page.getByTestId('jira-pane-section');
  await expect(section).toContainText('Not linked');
  await moreActions(page, 'Create Jira Story');

  // Pre-filled from the mapping: space, parent Epic, work type and summary.
  const dialog = page.getByRole('dialog', { name: 'Create Jira Story' });
  await expect(dialog.getByText('Create Jira Story')).toBeVisible();
  await expect(dialog.getByText('[SCRUM] Hello RocketLane Jira Space')).toBeVisible();
  await expect(dialog.getByText('Acme Onboarding', { exact: false }).first()).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: /^Summary/ })).toHaveValue('Import customer data');
  await expect(dialog.getByRole('combobox')).toContainText('Story');

  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText(/SCRUM-\d+ \(Story\) created and linked\./)).toBeVisible();

  await expect(section).toContainText('Synced');
  await expect(section.locator('dd', { hasText: 'Story' })).toBeVisible();
  const items = await admin.items('SCRUM');
  const created = items.find((i) => i.summary === 'Import customer data' && i.parentKey && items.find((e) => e.key === i.parentKey)?.summary === 'Acme Onboarding')!;
  expect(created).toBeTruthy();
  await expect(section).toContainText(created.key);
  expect(created.description).toMatch(/Created from Rocketlane by Shrey J\./);

  // The chip shows up in the project list.
  await page.goto(`/projects/${pid}/list`);
  await expect(page.locator('tr', { hasText: 'Import customer data' }).first().getByText(created.key)).toBeVisible();
});
