import { test, expect, openTask, projectJira, setPaneDueDate, taskIdOf } from './helpers';

test('UC9: "Don\'t sync existing tasks" creates nothing at link time but evaluates later changes', async ({ page, admin }) => {
  await admin.preset('setup1-mapped');
  const pid = await admin.projectId('Acme Onboarding');
  await projectJira(page, pid);
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByText('24 in this project')).toBeVisible();
  await page.getByRole('radio', { name: /Don’t sync existing tasks/ }).check();
  await page.getByRole('button', { name: 'Link to Jira' }).click();
  await expect(page.getByText(/Linked to SCRUM, SCRUM-\d+\./)).toBeVisible();
  await admin.settle();

  let items = await admin.items('SCRUM');
  const epic = items.find((i) => i.type === 'Epic' && i.summary === 'Acme Onboarding')!;
  expect(items.filter((i) => i.parentKey === epic.key)).toHaveLength(0);
  await expect(page.getByText('None yet')).toBeVisible();

  // A later change to a task that meets the rules creates its Story.
  const taskId = await taskIdOf(admin, pid, 'Security review');
  await openTask(page, pid, taskId);
  await expect(page.getByTestId('jira-pane-section')).toContainText('Not linked');
  await setPaneDueDate(page, '2026-12-22');
  await expect(page.getByTestId('jira-pane-section')).toContainText('Not linked');
  await expect.poll(async () => { await admin.settle(); return (await admin.items('SCRUM')).filter((i) => i.parentKey === epic.key).map((i) => i.summary); }).toEqual(['Security review']);
  await page.reload();
  await expect(page.getByTestId('jira-pane-section')).toContainText('Synced');
});
