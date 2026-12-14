import { test, expect, projectJira, jiraSettings, setPaneDueDate } from './helpers';

test('UC2: link a project in the shared space; Epic + Stories; two-way sync; rename', async ({ page, admin }) => {
  await admin.preset('setup1-mapped');
  const pid = await admin.projectId('Acme Onboarding');

  await projectJira(page, pid);
  await expect(page.getByText('Not linked to Jira')).toBeVisible();
  await expect(page.getByText(/Links to SCRUM, creates the Epic “Acme Onboarding”\. Its 24 existing tasks will be created as work items if they meet sync rules\./)).toBeVisible();
  await page.getByRole('button', { name: 'Link to Jira' }).click();

  await expect(page.getByText(/Linked to SCRUM, SCRUM-\d+\./)).toBeVisible();
  await expect(page.getByText('Linked', { exact: true })).toBeVisible();
  await expect(page.getByText('[SCRUM] Hello RocketLane Jira Space')).toBeVisible();
  await admin.settle();

  // Jira side: one Epic named after the project, Stories under it only for tasks that meet the rules.
  const items = await admin.items('SCRUM');
  const epic = items.find((i) => i.type === 'Epic' && i.summary === 'Acme Onboarding')!;
  expect(epic).toBeTruthy();
  const stories = items.filter((i) => i.type === 'Story' && i.parentKey === epic.key);
  const names = stories.map((s) => s.summary);
  expect(names).toEqual(expect.arrayContaining(['Configure SSO', 'Provision sandbox environment', 'Build webhook receiver']));
  expect(names).not.toContain('Kickoff call');
  await expect(page.getByText(epic.key, { exact: true }).first()).toBeVisible();

  // Logs show the link and the batch creation.
  await jiraSettings(page, 'logs');
  const logs = page.locator('table.jr-logs');
  await expect(logs.getByText(/Linked project “Acme Onboarding” to SCRUM and created Epic “Acme Onboarding”/)).toBeVisible();
  await expect(logs.getByText(/Created \d+ of \d+ work items for Acme Onboarding/)).toBeVisible();

  // Chips on the project list.
  await page.goto(`/projects/${pid}/list`);
  const sso = stories.find((s) => s.summary === 'Configure SSO')!;
  await expect(page.locator('tr', { hasText: 'Configure SSO' }).first().getByText(sso.key)).toBeVisible();

  // Jira -> Rocketlane: the engineer moves the Story to Done; the task shows Completed through value mapping.
  const tasks = await admin.tasks(pid);
  const ssoTask = tasks.find((t) => t.taskName === 'Configure SSO')!;
  await admin.jiraEdit(sso.key, { status: 'Done' });
  await admin.settle();
  await page.goto(`/projects/${pid}/list?task=${ssoTask.taskId}`);
  await expect(page.locator('.pane-fields').getByText('Completed', { exact: true })).toBeVisible();
  const section = page.getByTestId('jira-pane-section');
  await expect(section).toContainText(sso.key);
  await expect(section.locator('dd', { hasText: 'Done' })).toBeVisible();

  // Rocketlane -> Jira: the CSM changes the due date in the pane.
  await setPaneDueDate(page, '2026-12-30');
  await expect.poll(async () => { await admin.settle(); return (await admin.items('SCRUM')).find((i) => i.key === sso.key)!.dueDate; }).toBe('2026-12-30');

  // Renaming the project renames the Epic.
  await page.goto(`/projects/${pid}/settings/general`);
  await page.getByLabel('Project name').fill('Acme Onboarding (renamed)');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(async () => { await admin.settle(); return (await admin.items('SCRUM')).find((i) => i.key === epic.key)!.summary; }).toBe('Acme Onboarding (renamed)');
});
