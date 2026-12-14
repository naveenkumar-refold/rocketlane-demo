import { test, expect, choose, projectJira } from './helpers';

test('UC5: each project its own space, phases as Epics (setup 2)', async ({ page, admin }) => {
  await admin.preset('setup2');
  const pid = await admin.projectId('Globex Rollout');

  await projectJira(page, pid);
  await expect(page.getByText('Not linked to Jira')).toBeVisible();
  await page.getByRole('button', { name: 'Set up Jira' }).click();
  await choose(page, 'Jira space', /\[GLX\]/);
  // Defaults: Phase -> Epic, Task -> Story, Subtask -> Sub-task.
  await expect(page.getByRole('combobox', { name: 'Phase work type', exact: true })).toContainText('Epic');
  await expect(page.getByRole('combobox', { name: 'Task work type', exact: true })).toContainText('Story');

  // Sync rules: every task qualifies.
  await page.getByRole('tab', { name: 'Sync rules' }).click();
  await choose(page, 'Outbound rule', 'any task');
  await page.getByRole('tab', { name: 'Structure' }).click();
  await page.getByRole('button', { name: 'Link to Jira' }).click();

  await expect(page.getByText(/Linked to GLX\./)).toBeVisible();
  await admin.settle();
  await expect(page.getByText('Linked', { exact: true })).toBeVisible();
  // Locked structure once linked.
  await expect(page.getByText('The space and structure can’t be changed while the project is linked.')).toBeVisible();

  const items = await admin.items('GLX');
  const epics = items.filter((i) => i.type === 'Epic');
  expect(epics.map((e) => e.summary).sort()).toEqual(['Configuration', 'Discovery', 'Go-live', 'Integration build']);
  const cfg = epics.find((e) => e.summary === 'Configuration')!;
  const sso = items.find((i) => i.type === 'Story' && i.summary === 'Configure SSO')!;
  expect(sso.parentKey).toBe(cfg.key);

  // The phase pane shows its Epic.
  const links = await admin.rpc<Record<string, string>>('listProjectObjectLinks', [pid]);
  const cfgPhaseId = Number(Object.entries(links).find(([k, v]) => k.startsWith('PHASE:') && v === cfg.key)![0].split(':')[1]);
  await page.goto(`/projects/${pid}/list?phase=${cfgPhaseId}`);
  const sec = page.getByTestId('jira-pane-section');
  await expect(sec).toContainText('Jira Epic');
  await expect(sec).toContainText(cfg.key);

  // The task pane shows its Story under that Epic; moving the task moves the Story.
  const task = (await admin.tasks(pid)).find((t) => t.taskName === 'Configure SSO')!;
  await page.goto(`/projects/${pid}/list?task=${task.taskId}`);
  await expect(page.getByTestId('jira-pane-section')).toContainText(`${cfg.key} · Configuration`);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Move to a phase' }).click();
  await page.getByRole('menuitem', { name: 'Go-live' }).click();
  const goLive = epics.find((e) => e.summary === 'Go-live')!;
  await expect.poll(async () => { await admin.settle(); return (await admin.items('GLX')).find((i) => i.key === sso.key)!.parentKey; }).toBe(goLive.key);
  await page.reload();
  await expect(page.getByTestId('jira-pane-section')).toContainText(`${goLive.key} · Go-live`);
});
