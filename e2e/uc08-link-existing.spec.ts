import { test, expect, linkedAcme, moreActions, openTask, taskIdOf } from './helpers';

test('UC8: link an existing Jira work item (same space, same level only)', async ({ page, admin }) => {
  const pid = await linkedAcme(admin);
  const taskId = await taskIdOf(admin, pid, 'Security review');
  await openTask(page, pid, taskId);
  await moreActions(page, 'Link existing Jira Story');

  const dialog = page.getByRole('dialog', { name: 'Link existing Jira Story' });
  await expect(dialog.getByText('Only work items in SCRUM are listed.')).toBeVisible();
  // A Sub-task is on another level: listed but not pickable; other spaces are not searched.
  await dialog.getByLabel('Search work items').fill('Verify SAML');
  const sub = dialog.getByRole('option', { name: /SCRUM-56/ });
  await expect(sub).toBeDisabled();
  await expect(sub).toContainText('only Story / Task / Bug can be picked here');
  await dialog.getByLabel('Search work items').fill('Provision sandbox');
  await expect(dialog.getByText('No work items found in SCRUM.')).toBeVisible();

  await dialog.getByLabel('Search work items').fill('SSO setup');
  await dialog.getByRole('option', { name: /SCRUM-49/ }).click();
  await dialog.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(page.getByText('Linked to SCRUM-49. Mapped fields now sync.')).toBeVisible();

  const section = page.getByTestId('jira-pane-section');
  await expect(section).toContainText('SCRUM-49');
  await expect(section).toContainText('SSO setup checklist');

  // One work item links to one object: a second task cannot take it.
  const other = await taskIdOf(admin, pid, 'Cutover plan');
  await openTask(page, pid, other);
  await moreActions(page, 'Link existing Jira Story');
  const d2 = page.getByRole('dialog', { name: 'Link existing Jira Story' });
  await d2.getByLabel('Search work items').fill('SSO setup');
  await d2.getByRole('option', { name: /SCRUM-49/ }).click();
  await d2.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(d2.getByText(/SCRUM-49 is already linked to another task\./)).toBeVisible();
});
