import { test, expect, connectFakeJira } from './helpers';
import type { Locator, Page } from '@playwright/test';

// Sync rules (One space for all projects), mock mode: the mock Refold project has the settings "Jira Sync Rules" and "Jira to Rocketlane
// Sync Rules" and the workflow "Jira Sync Rules Options API" (statuses, phases, people, and tasks for Preview; see refold/mock.ts).
const SHOTS = process.env.SYNC_RULES_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const pickIn = async (scope: Locator, page: Page, label: string, option: string | RegExp) => {
  await scope.getByRole('combobox', { name: label, exact: true }).click();
  // An option's name includes its description ("Phase Choice"): match the start.
  const name = typeof option === 'string' ? new RegExp(`^${option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`) : option;
  await page.getByRole('option', { name }).first().click();
};
const panel = (page: Page) => page.getByTestId('jr-rules-rl_to_jira');
const leaf = (page: Page, n: number) => panel(page).getByTestId('jr-rule-leaf').nth(n);

async function toSyncRules(page: Page, admin: any) {
  await connectFakeJira(admin);
  await page.goto('/settings/integrations/jira');
  await page.getByLabel(/One space for all projects/).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/jira\/mappings$/);
  const pick = async (label: string, option: string) => { await page.getByRole('combobox', { name: label, exact: true }).click(); await page.getByRole('option', { name: option }).click(); };
  await pick('Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  await pick('Project work type', 'Epic (level 1)');
  await pick('Task work type', 'Task (level 0)');
  await pick('Subtask work type', 'Sub-task (level -1)');
  await page.getByTestId('jira-mappings-save').click();
  await expect(page.getByText('Jira space and structure saved.')).toBeVisible();
  await page.getByRole('tab', { name: 'Sync rules', exact: true }).click();
  await expect(page).toHaveURL(/\/jira\/sync-rules$/);
  await expect(page.getByTestId('jr-rules-rl_to_jira')).toBeVisible();
}

test('Sync rules: build a nested rule, save it, and preview which tasks would sync', async ({ page, admin }) => {
  await toSyncRules(page, admin);
  const rp = panel(page);
  await expect(rp.getByTestId('jr-rules-none')).toContainText('No rules: all items sync.');
  await expect(rp.getByTestId('jr-rules-help')).toContainText('Tasks already linked keep syncing, even if they stop matching.');
  await expect(rp.getByTestId('jr-rules-save')).toBeDisabled();
  await shot(page, '1-empty');

  // Rule: Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee email contains rachel@)
  await rp.getByTestId('jr-rule-add').click();
  const rule = rp.getByTestId('jr-rule').first();
  await rule.getByRole('textbox', { name: 'Rule 1 name' }).fill('Engineering tasks');
  await pickIn(leaf(page, 0), page, 'Field', 'Phase');
  await pickIn(leaf(page, 0), page, 'Value', 'Engineering setup');
  await rule.getByRole('button', { name: '+ Add condition group' }).first().click();
  // The new group's first condition, then And/Or for the outer group
  await pickIn(rule, page, 'And or Or, for this whole group', 'Or');
  const g = rule.getByTestId('jr-rule-group');
  await pickIn(g.getByTestId('jr-rule-leaf').first(), page, 'Field', 'Status');
  await pickIn(g.getByTestId('jr-rule-leaf').first(), page, 'Operator', 'is any of');
  const tags = g.getByTestId('jr-tag-input').getByRole('combobox', { name: 'Values' }).or(g.getByTestId('jr-tag-input').getByRole('textbox', { name: 'Values' }));
  await tags.fill('To do'); await tags.press('Enter');
  await tags.fill('In progress'); await tags.press('Enter');
  await g.getByRole('button', { name: '+ Add condition', exact: true }).click();
  // The inner group's own And/Or (its second row)
  await pickIn(g, page, 'And or Or, for this whole group', 'And');
  await pickIn(g.getByTestId('jr-rule-leaf').nth(1), page, 'Field', 'Assignee email');
  await pickIn(g.getByTestId('jr-rule-leaf').nth(1), page, 'Operator', 'contains');
  await g.getByTestId('jr-rule-leaf').nth(1).getByRole('textbox', { name: 'Value' }).fill('rachel@');
  await expect(rule.getByTestId('jr-rule-summary')).toHaveText('Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee email contains rachel@)');
  await shot(page, '2-rule');

  // An empty group blocks the save, with the reason on the group
  await rule.getByRole('button', { name: '+ Add condition group' }).last().click();   // the rule's own group (its buttons come last)
  const last = rule.getByTestId('jr-rule-group').last();
  await last.getByRole('button', { name: 'Remove condition' }).click();
  await expect(rule.getByText('This group is empty, so it never matches. Add a condition or remove it')).toBeVisible();
  await rp.getByTestId('jr-rules-save').click();
  await expect(page.getByText('Fix the problem marked above to save.')).toBeVisible();
  await shot(page, '3-blocked');
  await rule.getByRole('button', { name: 'Remove condition group' }).last().click();
  await expect(page.getByText('Fix the problem marked above to save.')).toHaveCount(0);

  // Preview runs the draft rules on a project's tasks
  await rp.getByTestId('jr-rules-preview-run').click();
  await expect(rp.getByTestId('jr-rules-preview')).toContainText('2 of 5 tasks would sync');
  await expect(rp.getByTestId('jr-rules-preview').locator('tr.is-skip')).toHaveCount(3);
  await shot(page, '4-preview');

  await rp.getByTestId('jr-rules-save').click();
  await expect(page.getByText(/The workspace rules for Rocketlane → Jira are saved/)).toBeVisible();
  await page.reload();
  await expect(rp.getByTestId('jr-rule')).toHaveCount(1);
  await expect(rp.getByTestId('jr-rule-summary')).toHaveText('Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee email contains rachel@)');

  // A second rule, moved to the top, then turned off
  await rp.getByTestId('jr-rule-add').click();
  await rp.getByTestId('jr-rule').nth(1).getByRole('textbox', { name: 'Rule 2 name' }).fill('Blocked work');
  await pickIn(rp.getByTestId('jr-rule').nth(1).getByTestId('jr-rule-leaf').first(), page, 'Field', 'Status');   // rule 1 is collapsed after the reload
  await pickIn(rp.getByTestId('jr-rule').nth(1).getByTestId('jr-rule-leaf').first(), page, 'Value', 'Blocked');
  await page.getByRole('button', { name: 'Move rule 2 up' }).click();
  await expect(rp.getByTestId('jr-rule').first().getByRole('textbox', { name: 'Rule 1 name' })).toHaveValue('Blocked work');
  await rp.getByTestId('jr-rule').first().getByRole('switch').click();
  await expect(rp.getByTestId('jr-rule').first()).toHaveClass(/is-off/);

  // The other direction has its own rules and fields
  await page.getByRole('tab', { name: /Jira → Rocketlane/ }).click();
  const jp = page.getByTestId('jr-rules-jira_to_rl');
  await expect(jp).toBeVisible();
  await expect(jp.getByTestId('jr-rules-none')).toBeVisible();
  await jp.getByTestId('jr-rule-add').click();
  await pickIn(jp.getByTestId('jr-rule-leaf').first(), page, 'Field', 'Labels');
  await expect(jp.getByTestId('jr-rule-leaf').first().getByRole('combobox', { name: 'Operator' })).toHaveText('contains');
  await shot(page, '5-jira');

  // Each direction keeps its unsaved changes while the other is shown
  await page.getByRole('tab', { name: /Rocketlane → Jira/ }).click();
  await expect(page.getByTestId('jr-rules-rl_to_jira').getByTestId('jr-rule')).toHaveCount(2);
  await expect(page.getByTestId('jr-rules-rl_to_jira').getByTestId('jr-rule').first()).toHaveClass(/is-off/);
});
