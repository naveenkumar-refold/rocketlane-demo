import { test, expect, jiraSettings, linkedAcme, logRow, openTask, taskIdOf } from './helpers';

test('UC13: unmatched values are skipped and logged', async ({ page, admin }) => {
  await admin.preset('setup1-mapped');
  const pid = await admin.projectId('Acme Onboarding');
  await admin.rpc('linkProject', [pid, { existingTasks: 'create' }]);
  await admin.settle();
  await jiraSettings(page, 'logs');
  const row = logRow(page, 'Status of “Provision sandbox environment” not synced: “Ready for engineering” has no match in the status value mapping');
  await expect(row).toBeVisible();
  await expect(row).toContainText('Skipped');
});

test('UC13: a failed event shows guidance in Errors and Retry fixes it', async ({ page, admin }) => {
  const pid = await linkedAcme(admin, 'skip');
  await admin.removeWorkType('SCRUM', 'Story');
  const taskId = await taskIdOf(admin, pid, 'Security review');

  // Rename the task in the pane: it is in the "Engineering setup" phase, so the rule wants a Story that Jira no longer has.
  await openTask(page, pid, taskId);
  await page.getByRole('textbox', { name: 'Task name' }).fill('Security review (v2)');
  await page.getByRole('textbox', { name: 'Task name' }).press('Enter');
  await expect.poll(async () => { await admin.settle(); return (await admin.rpc<any>('listLogs', [{ filter: 'errors' }])).errorCount; }).toBeGreaterThan(0);

  await jiraSettings(page, 'logs');
  await page.getByRole('tab', { name: /Errors/ }).click();
  const failed = logRow(page, /Couldn’t create Story “Security review \(v2\)”: Story isn’t a work type in SCRUM any more/);
  await expect(failed).toBeVisible();
  await expect(failed).toContainText('Ask a Jira admin to add Story back');
  await expect(failed).toContainText('Failed');

  // A Jira admin restores the work type; Retry works.
  await admin.restoreWorkType('SCRUM', 'Story');
  await failed.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText(/^Retried: /)).toBeVisible();
  await expect(failed).toContainText('Retried');
  await admin.settle();
  expect((await admin.items('SCRUM')).some((i) => i.type === 'Story' && i.summary === 'Security review (v2)')).toBe(true);
});

test('UC13: a status change with no path in the Jira workflow is skipped', async ({ page, admin }) => {
  const pid = await linkedAcme(admin, 'create');
  const key = (await admin.items('SCRUM')).find((i) => i.summary === 'Security review')!.key;
  const taskId = await taskIdOf(admin, pid, 'Security review');
  await admin.jiraEdit(key, { status: 'Done' });
  await admin.settle();
  await openTask(page, pid, taskId);
  await expect(page.locator('.pane-fields').getByText('Completed', { exact: true })).toBeVisible();
  // Completed -> To do in Rocketlane: Jira cannot go from Done back to To Do.
  await page.locator('.pane-fields .select-trigger').last().click();
  await page.getByRole('option', { name: 'To do' }).click();
  await expect.poll(async () => { await admin.settle(); return (await admin.rpc<any>('listLogs', [{ filter: 'all' }])).items.some((l: any) => /no path in the Jira workflow from “Done” to “To Do”/.test(l.event)); }).toBe(true);
  await jiraSettings(page, 'logs');
  await expect(logRow(page, /no path in the Jira workflow from “Done” to “To Do”/)).toContainText('Skipped');
  expect((await admin.items('SCRUM')).find((i) => i.key === key)!.status).toBe('Done');
});
