import { test, expect, choose, projectJira } from './helpers';

test('UC10: space and structure are locked while linked; unlink and relink into another space', async ({ page, admin }) => {
  await admin.preset('setup2');
  const pid = await admin.projectId('Globex Rollout');
  const m = await admin.rpc('defaultMapping', ['project', 'GLX']);
  await admin.rpc('saveProjectMapping', [pid, { ...m, projectId: pid }]);
  await admin.rpc('linkProject', [pid, { existingTasks: 'skip' }]);
  await admin.settle();
  expect((await admin.items('GLX')).filter((i) => i.type === 'Epic')).toHaveLength(4);

  await projectJira(page, pid);
  await expect(page.getByText('Linked', { exact: true })).toBeVisible();
  await expect(page.getByText('The space and structure can’t be changed while the project is linked.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Jira space' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Unlink' }).click();
  await page.getByRole('dialog', { name: 'Unlink this project from Jira?' }).getByRole('button', { name: 'Unlink' }).click();
  await expect(page.getByText('Unlinked. You can change the space or structure and link again. Nothing was deleted in Jira.')).toBeVisible();
  expect((await admin.items('GLX')).filter((i) => i.type === 'Epic')).toHaveLength(4);

  await choose(page, 'Jira space', /\[INI\]/);
  await page.getByRole('radio', { name: /Don’t sync existing tasks/ }).check();
  await page.getByRole('button', { name: 'Link to Jira' }).click();
  await expect(page.getByText(/Linked to INI\./)).toBeVisible();
  await admin.settle();
  expect((await admin.items('INI')).filter((i) => i.type === 'Epic').map((e) => e.summary).sort()).toEqual(['Configuration', 'Discovery', 'Go-live', 'Integration build']);
  await expect(page.getByText(/\[INI\]/).first()).toBeVisible();
});
