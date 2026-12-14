import { test, expect } from './helpers';

test('Dev panel presets set up Fake Jira in one click', async ({ page, admin }) => {
  await page.goto('/__dev');
  const jira = page.getByTestId('dev-fake-jira');
  await jira.getByRole('button', { name: 'Preset: connected, setup 1 mapped' }).click();
  await expect(page.getByText('Preset applied: connected, setup 1 mapped')).toBeVisible();
  expect(await admin.rpc('getConnection')).toMatchObject({ status: 'connected', setup: 'single' });
  expect((await admin.rpc<any>('getWorkspaceMapping')).spaceKey).toBe('SCRUM');

  await jira.getByRole('button', { name: 'Preset: connected, setup 2' }).click();
  await expect(page.getByText('Preset applied: connected, setup 2')).toBeVisible();
  expect(await admin.rpc('getConnection')).toMatchObject({ status: 'connected', setup: 'per_project' });
  expect(await admin.rpc('getWorkspaceMapping')).toBeNull();
});
