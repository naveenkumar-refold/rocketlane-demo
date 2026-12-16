import { test, expect, connectFakeJira } from './helpers';

// One space for all projects: the Mappings tab shows the fields of the workspace's Refold config, resolved (stored, existing or created)
// by the server. Mock mode: the mock project "Rocketlane - Jira Integration" declares Setup Mode, Jira Space, ..., Sync comments.
test('Mappings: saving "One space for all projects" opens the Refold config’s fields, which save and persist', async ({ page, admin }) => {
  await connectFakeJira(admin);
  await page.goto('/settings/integrations/jira');
  await page.getByLabel(/One space for all projects/).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/jira\/mappings$/);

  const tab = page.getByTestId('jira-mappings');
  const cfgLine = page.getByTestId('jira-mapping-config-id');
  await expect(cfgLine).toContainText('Config ID');
  const configId = (await cfgLine.locator('code').innerText()).trim();
  expect(configId.length).toBeGreaterThan(0);

  const fields = tab.locator('[data-testid="rf-project-field"]');
  await expect(fields).toHaveCount(7);
  await expect(tab.getByTestId('rf-managed-badge')).toHaveCount(0);   // every field is editable here

  const save = page.getByTestId('jira-mappings-save');
  await expect(save).toBeDisabled();
  const space = tab.locator('[data-testid="rf-project-field"][data-field="Jira Space"]').locator('input, textarea').first();
  await space.fill('SCRUM');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Mapping saved.')).toBeVisible();

  // Reload: the same config id is reused (stored), and the value came back from Refold
  await page.reload();
  await expect(page.getByTestId('jira-mapping-config-id').locator('code')).toHaveText(configId);
  await expect(page.locator('[data-testid="rf-project-field"][data-field="Jira Space"]').locator('input, textarea').first()).toHaveValue('SCRUM');
});

test('Mappings: the tab only exists for "One space for all projects"', async ({ page, admin }) => {
  await connectFakeJira(admin);
  await page.goto('/settings/integrations/jira/mappings');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await expect(page.getByRole('tab', { name: 'Mappings' })).toHaveCount(0);
});
