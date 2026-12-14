import { test, expect, choose, jiraSettings, projectJira } from './helpers';

test('UC3: the project owner links an existing Epic; nothing is created at project level', async ({ page, admin }) => {
  await admin.preset('setup1-mapped');
  const pid = await admin.projectId('Acme Onboarding');
  const epicsBefore = (await admin.items('SCRUM')).filter((i) => i.type === 'Epic').length;

  await jiraSettings(page, 'mapping');
  await choose(page, 'Which Epic', 'Project owner links an existing Epic');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Mapping saved.')).toBeVisible();

  await projectJira(page, pid);
  // The owner has to pick the Epic.
  const link = page.getByRole('button', { name: 'Link to Jira' });
  await expect(link).toBeDisabled();
  await page.getByLabel('Search work items').fill('Acme');
  await page.getByRole('option', { name: /SCRUM-12/ }).click();
  await expect(page.getByText('Chosen:')).toContainText('SCRUM-12');
  await link.click();
  await expect(page.getByText('Linked to SCRUM, SCRUM-12.')).toBeVisible();
  await admin.settle();

  const items = await admin.items('SCRUM');
  expect(items.filter((i) => i.type === 'Epic')).toHaveLength(epicsBefore);
  expect(items.find((i) => i.key === 'SCRUM-12')!.summary).toBe('Acme onboarding');
  expect(items.filter((i) => i.type === 'Story' && i.parentKey === 'SCRUM-12' && i.summary === 'Configure SSO')).toHaveLength(1);
  await expect(page.getByText('Project’s Epic')).toBeVisible();
  await expect(page.getByText('SCRUM-12').first()).toBeVisible();
});

test('UC4: one Epic for all projects', async ({ page, admin }) => {
  await admin.preset('setup1-mapped');
  const acme = await admin.projectId('Acme Onboarding');
  const globex = await admin.projectId('Globex Rollout');

  await jiraSettings(page, 'mapping');
  await choose(page, 'Which Epic', 'One Epic for all projects');
  // Saving is blocked until the Epic is chosen.
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.getByLabel('Search work items').fill('Acme');
  await page.getByRole('option', { name: /SCRUM-12/ }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Mapping saved.')).toBeVisible();

  for (const [pid, count] of [[acme, 24], [globex, 14]] as const) {
    await projectJira(page, pid);
    await expect(page.getByText(new RegExp(`Links to SCRUM, puts its work under the Epic SCRUM-12 “Acme onboarding”\\. Its ${count} existing tasks`))).toBeVisible();
    await page.getByRole('button', { name: 'Link to Jira' }).click();
    await expect(page.getByText(/Linked to SCRUM, SCRUM-12\./)).toBeVisible();
  }
  await admin.settle();
  const items = await admin.items('SCRUM');
  expect(items.filter((i) => i.type === 'Epic' && /Acme Onboarding|Globex Rollout/.test(i.summary))).toHaveLength(0);
  expect(items.find((i) => i.type === 'Story' && i.summary === 'Configure SSO' && i.parentKey === 'SCRUM-12')).toBeTruthy();
});
