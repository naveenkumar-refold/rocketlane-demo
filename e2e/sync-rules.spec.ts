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
  await expect(rp.getByTestId('jr-rules-help')).toContainText('Records already linked keep syncing, even if they stop matching.');
  await expect(rp.getByTestId('jr-rules-save')).toBeDisabled();
  await shot(page, '1-empty');

  // Rule (a task rule): Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee is rachel@acme.example)
  await rp.getByTestId('jr-rule-add').click();
  const rule = rp.getByTestId('jr-rule').first();
  await rule.getByRole('textbox', { name: 'Rule 1 name' }).fill('Engineering tasks');
  await expect(rule.getByRole('combobox', { name: 'Rule 1 work item' })).toHaveText(/Task/);
  await pickIn(leaf(page, 0), page, 'Field', 'Phase');
  await pickIn(leaf(page, 0), page, 'Value', 'Engineering setup');
  await rule.getByRole('button', { name: '+ Add condition group' }).first().click();
  // The new group's first condition, then And/Or for the outer group
  await pickIn(rule, page, 'And or Or, for this whole group', 'Or');
  const g = rule.getByTestId('jr-rule-group');
  await pickIn(g.getByTestId('jr-rule-leaf').first(), page, 'Field', 'Status');
  await pickIn(g.getByTestId('jr-rule-leaf').first(), page, 'Operator', 'is any of');
  // Status has values: "is any of" picks them from a list
  await pickIn(g.getByTestId('jr-multi-pick'), page, 'Add a value', 'To do');
  await pickIn(g.getByTestId('jr-multi-pick'), page, 'Add a value', 'In progress');
  await g.getByRole('button', { name: '+ Add condition', exact: true }).click();
  // The inner group's own And/Or (its second row)
  await pickIn(g, page, 'And or Or, for this whole group', 'And');
  await pickIn(g.getByTestId('jr-rule-leaf').nth(1), page, 'Field', 'Assignee');
  // A person field offers the operators Refold lists for it (no "contains")
  await g.getByTestId('jr-rule-leaf').nth(1).getByRole('combobox', { name: 'Operator' }).click();
  await expect(page.getByRole('option', { name: 'contains' })).toHaveCount(0);
  await page.getByRole('option', { name: 'is', exact: true }).click();
  await pickIn(g.getByTestId('jr-rule-leaf').nth(1), page, 'Value', 'Rachel K. (rachel@acme.example)');
  await expect(rule.getByTestId('jr-rule-summary')).toHaveText('Task: Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee is rachel@acme.example)');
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
  await expect(rp.getByTestId('jr-rules-preview')).toContainText('2 of 5 tasks would sync, and 1 of 2 sub-tasks');
  // Skipped: three tasks, and the sub-task of a skipped task (it follows its parent)
  await expect(rp.getByTestId('jr-rules-preview').locator('tr.is-skip')).toHaveCount(4);
  await expect(rp.getByTestId('jr-rules-preview').locator('tr[data-item="subtask"].is-skip')).toContainText('Skipped: its parent task didn’t match');
  await shot(page, '4-preview');

  await rp.getByTestId('jr-rules-save').click();
  await expect(page.getByText(/The workspace rules for Rocketlane → Jira are saved/)).toBeVisible();
  await page.reload();
  await expect(rp.getByTestId('jr-rule')).toHaveCount(1);
  await expect(rp.getByTestId('jr-rule-summary')).toHaveText('Task: Phase is Engineering setup OR (Status is any of To do, In progress AND Assignee is rachel@acme.example)');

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

test('Sync rules: each rule is about one work item; a project or phase rule stops the records below it', async ({ page, admin }) => {
  await toSyncRules(page, admin);
  const rp = panel(page);
  await rp.getByTestId('jr-rule-add').click();
  const rule = rp.getByTestId('jr-rule').first();
  await rule.getByRole('textbox', { name: 'Rule 1 name' }).fill('Active phases');
  // The work item picker: phases stay in Rocketlane here, so a phase rule picks which phases' tasks sync
  await rule.getByRole('combobox', { name: 'Rule 1 work item' }).click();
  await expect(page.getByRole('option', { name: /^Phase/ })).toContainText('a phase rule chooses which phases’ tasks sync');
  await page.getByRole('option', { name: /^Phase/ }).click();
  // The task condition was replaced: the phase has its own fields
  await pickIn(leaf(page, 0), page, 'Field', 'Status');
  await pickIn(leaf(page, 0), page, 'Value', 'In progress');
  await expect(rule.getByTestId('jr-rule-summary')).toHaveText('Phase: Status is In progress');
  await shot(page, '6-phase-rule');

  await rp.getByTestId('jr-rules-preview-run').click();
  const pv = rp.getByTestId('jr-rules-preview');
  // Only "Engineering setup" is in progress: its two tasks and their sub-task sync
  await expect(pv).toContainText('2 of 5 tasks would sync, and 1 of 2 sub-tasks');
  await expect(pv.locator('tr[data-item="task"].is-skip').first()).toContainText('Skipped: its phase didn’t match');
  await expect(pv.locator('tr[data-item="phase"].is-sync')).toHaveCount(1);
  await shot(page, '7-phase-preview');

  // A project rule on a project field (a custom field from Refold): the project doesn't match, so nothing syncs
  await rp.getByTestId('jr-rule-add').click();
  const r2 = rp.getByTestId('jr-rule').nth(1);
  await r2.getByRole('combobox', { name: 'Rule 2 work item' }).click();
  await page.getByRole('option', { name: /^Project/ }).click();
  await pickIn(r2.getByTestId('jr-rule-leaf').first(), page, 'Field', 'Customer Tier');
  await pickIn(r2.getByTestId('jr-rule-leaf').first(), page, 'Value', 'Platinum');
  await rp.getByTestId('jr-rules-preview-run').click();
  await expect(pv).toContainText('0 of 5 tasks would sync, and 0 of 2 sub-tasks');
  await expect(pv.locator('tr[data-item="project"]')).toContainText('Skipped: no_rule_matched');
  await expect(pv.locator('tr[data-item="task"]').first()).toContainText('Skipped: its project didn’t match');

  await rp.getByTestId('jr-rules-save').click();
  await expect(page.getByText(/The workspace rules for Rocketlane → Jira are saved/)).toBeVisible();
  const saved = await (await page.request.get('/app/refold/jira/sync-rules')).json();
  expect(saved.settings.rl_to_jira.value.default.rules.map((r: any) => [r.work_item, r.condition.children[0]])).toEqual([
    ['phase', { field: 'status.label', operator: 'eq', value: 'In progress' }],
    ['project', { field: 'fields.cf_tier', operator: 'eq', value: 'Platinum' }],
  ]);
});
