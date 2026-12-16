import { test, expect, choose, jiraSettings, linkedAcme, logRow, openTask, projectJira, setPaneDueDate, taskIdOf } from './helpers';

test('UC12: disconnect pauses sync; reconnecting the same site resumes it', async ({ page, admin }) => {
  const pid = await linkedAcme(admin, 'create');
  const key = (await admin.items('SCRUM')).find((i) => i.summary === 'Security review')!.key;
  const taskId = await taskIdOf(admin, pid, 'Security review');

  await jiraSettings(page);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog', { name: 'Disconnect Jira?' }).getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByText('Jira disconnected. Mappings and project links are kept; syncing is paused.')).toBeVisible();
  await expect(page.getByText('Jira is disconnected, so syncing is paused for every project.')).toBeVisible();

  await projectJira(page, pid);
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await expect(page.getByText('Syncing is paused because Jira isn’t connected.')).toBeVisible();

  // A change while disconnected is skipped and logged.
  await openTask(page, pid, taskId);
  await setPaneDueDate(page, '2026-12-28');
  await expect.poll(async () => { await admin.settle(); return (await admin.rpc<any>('listLogs', [{ filter: 'all' }])).items.some((l: any) => l.result === 'skipped' && l.guidance === 'Reconnect Jira'); }).toBe(true);
  expect((await admin.items('SCRUM')).find((i) => i.key === key)!.dueDate).not.toBe('2026-12-28');

  // Reconnect: the banner opens the Refold reconnect modal; the fake Jira is reconnected through the provider until feature/jira-refold-backend.
  await jiraSettings(page);
  await page.locator('.jr-banner').getByRole('button', { name: 'Reconnect' }).click();
  await expect(page.getByRole('dialog', { name: 'Reconnect Jira' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await admin.rpc('reconnect');
  await jiraSettings(page);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await projectJira(page, pid);
  await expect(page.getByText('Linked', { exact: true })).toBeVisible();

  await openTask(page, pid, taskId);
  await setPaneDueDate(page, '2026-12-29');
  await expect.poll(async () => { await admin.settle(); return (await admin.items('SCRUM')).find((i) => i.key === key)!.dueDate; }).toBe('2026-12-29');
  await jiraSettings(page, 'logs');
  await expect(logRow(page, /Skipped change to task “Security review”: Jira isn’t connected/)).toContainText('Skipped');
});

test('UC12: a token error shows the Reconnect banner and Reconnect clears it', async ({ page, admin }) => {
  await linkedAcme(admin);
  await admin.tokenError();
  await jiraSettings(page);
  const banner = page.locator('.jr-banner');
  await expect(banner).toContainText('Jira access has expired or was revoked, so syncing is paused for every project.');
  await expect(page.getByTestId('jira-connection-card')).toContainText('Needs reconnect');
  await banner.getByRole('button', { name: 'Reconnect' }).click();
  await expect(page.getByRole('dialog', { name: 'Reconnect Jira' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await admin.rpc('reconnect');
  await jiraSettings(page);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.locator('.jr-banner')).toHaveCount(0);
});

test('UC12: connecting a different site needs confirmation', async ({ page, admin }) => {
  await linkedAcme(admin);
  await page.goto('/oauth/atlassian/consent?reconnect=1');
  await choose(page, 'Install app on', 'safwaan-rl-dept-2');
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('heading', { name: 'Switch to a different Jira site?' })).toBeVisible();
  await expect(page.getByText(/existing project links and mappings no longer resolve/)).toBeVisible();
  // Back keeps the old site.
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect((await admin.rpc<any>('getConnection')).site).toMatch(/safwaan-rl-jira/);
  await page.goto('/oauth/atlassian/consent?reconnect=1');
  await choose(page, 'Install app on', 'safwaan-rl-dept-2');
  await page.getByRole('button', { name: 'Accept' }).click();
  await page.getByRole('button', { name: 'Switch site' }).click();
  await expect(page).toHaveURL(/integrations\/jira/);
  await expect(page.getByText('safwaan-rl-dept-2.atlassian.net')).toBeVisible();
});
