import { test, expect, jiraSettings, linkedAcme, logRow, openTask, projectJira, taskIdOf } from './helpers';

test('UC11: unlink a task and then the project; nothing is deleted in Jira', async ({ page, admin }) => {
  const pid = await linkedAcme(admin, 'create');
  const before = await admin.items('SCRUM');
  const taskId = await taskIdOf(admin, pid, 'Provision sandbox environment');
  const key = before.find((i) => i.summary === 'Provision sandbox environment')!.key;

  // Task level.
  await openTask(page, pid, taskId);
  const section = page.getByTestId('jira-pane-section');
  await expect(section).toContainText(key);
  await section.getByRole('button', { name: 'Unlink' }).click();
  const dlg = page.getByRole('dialog', { name: `Unlink this task from ${key}?` });
  await expect(dlg).toContainText('Syncing stops for this task. Both stay as they are; nothing is deleted in Jira.');
  await dlg.getByRole('button', { name: 'Unlink' }).click();
  await expect(page.getByText('Unlinked. Nothing was deleted in Jira.')).toBeVisible();
  await expect(section).toContainText('Not linked');
  await page.goto(`/projects/${pid}/list`);
  await expect(page.locator('tr', { hasText: 'Provision sandbox environment' }).first()).toBeVisible();
  await expect(page.locator('tr', { hasText: 'Provision sandbox environment' }).first().getByText(key)).toHaveCount(0);
  expect((await admin.items('SCRUM')).some((i) => i.key === key)).toBe(true);

  // Project level.
  await projectJira(page, pid);
  await expect(page.getByText('Linked', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Unlink' }).click();
  const pd = page.getByRole('dialog', { name: 'Unlink this project from Jira?' });
  await expect(pd).toContainText('Nothing is deleted in Jira.');
  await pd.getByRole('button', { name: 'Unlink' }).click();
  await expect(page.getByText('Not linked to Jira')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Link to Jira' })).toBeVisible();
  expect((await admin.items('SCRUM')).length).toBe(before.length);

  await jiraSettings(page, 'logs');
  await expect(logRow(page, `Unlinked task “Provision sandbox environment” from ${key}. Nothing was deleted in Jira`)).toBeVisible();
  await expect(logRow(page, 'Unlinked project “Acme Onboarding” from SCRUM. Nothing was deleted in Jira')).toBeVisible();
});
