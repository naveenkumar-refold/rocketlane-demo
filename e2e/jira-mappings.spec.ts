import { test, expect, connectFakeJira } from './helpers';
import type { Page } from '@playwright/test';

// One space for all projects: the Mappings tab is Jira Space + Structure. Mock mode: the mock Refold project's workflows return two spaces
// (SCRUM: Initiative 2 · Epic, Customer Implementation 1 · Story, Task, Bug 0 · Sub-task -1; COM2: Epic 1 · Task 0 · Subtask -1).
const pick = async (page: Page, label: string, option: RegExp | string) => {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option }).click();
};
const toMappings = async (page: Page, admin: any) => {
  await connectFakeJira(admin);
  await page.goto('/settings/integrations/jira');
  await page.getByLabel(/One space for all projects/).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/jira\/mappings$/);
};

test('Mappings: pick a space, map the structure, save, and it reloads as saved', async ({ page, admin }) => {
  await toMappings(page, admin);
  await expect(page.getByTestId('jira-mapping-config-id')).toContainText('Config ID');
  const save = page.getByTestId('jira-mappings-save');
  await expect(save).toBeDisabled();
  await expect(page.getByTestId('jira-structure-section')).toContainText('Choose a Jira space first.');

  await pick(page, 'Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  const types = page.getByTestId('jira-work-types');
  await expect(types).toContainText('Work types in Hello RocketLane Jira Space (SCRUM), read live from Jira');
  await expect(types).toContainText('Level 2Initiative');
  await expect(types).toContainText('Level -1Sub-task');

  // Defaults: Phase stays a phase, Subtask not synced. Project: level >= 0, highest first.
  await expect(page.getByRole('combobox', { name: 'Phase work type', exact: true })).toHaveText('Stays a phase');
  await expect(page.getByRole('combobox', { name: 'Subtask work type', exact: true })).toHaveText('Don’t sync subtasks');
  await page.getByRole('combobox', { name: 'Project work type', exact: true }).click();
  await expect(page.getByRole('option')).toHaveText(['No work item', 'Initiative (level 2)', 'Customer Implementation (level 1)', 'Epic (level 1)', 'Bug (level 0)', 'Story (level 0)', 'Task (level 0)']);
  await page.getByRole('option', { name: 'Epic (level 1)' }).click();

  // Task: one below Project (Phase stays a phase). Subtask: one below Task.
  await page.getByRole('combobox', { name: 'Task work type', exact: true }).click();
  await expect(page.getByRole('option')).toHaveText(['Bug (level 0)', 'Story (level 0)', 'Task (level 0)']);
  await page.getByRole('option', { name: 'Story (level 0)' }).click();
  await pick(page, 'Subtask work type', 'Sub-task (level -1)');
  await expect(page.getByTestId('jira-structure-project')).toContainText('One Epic per project.');

  // A type used by one row is greyed out in the others
  await page.getByRole('combobox', { name: 'Project work type', exact: true }).click();
  await expect(page.getByRole('option', { name: /^Story \(level 0\)/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('option', { name: /^Story \(level 0\)/ })).toContainText('Used by Task');
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Project, phase, task and subtask' }).click();

  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Jira space and structure saved.')).toBeVisible();
  await expect(save).toBeDisabled();

  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Jira space', exact: true })).toHaveText('Hello RocketLane Jira Space (SCRUM)');
  await expect(page.getByRole('combobox', { name: 'Project work type', exact: true })).toHaveText('Epic (level 1)');
  await expect(page.getByRole('combobox', { name: 'Task work type', exact: true })).toHaveText('Story (level 0)');
  await expect(page.getByRole('combobox', { name: 'Subtask work type', exact: true })).toHaveText('Sub-task (level -1)');
});

test('Mappings: a change above clears choices that no longer fit ("Please re-select"); a new space starts over', async ({ page, admin }) => {
  await toMappings(page, admin);
  await pick(page, 'Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  await pick(page, 'Project work type', 'Epic (level 1)');
  await pick(page, 'Task work type', 'Story (level 0)');
  await pick(page, 'Subtask work type', 'Sub-task (level -1)');

  // Project -> Task (level 0): Task must now be level -1, so Story is cleared, and so is Subtask
  await pick(page, 'Project work type', 'Task (level 0)');
  await expect(page.getByTestId('jira-reselect-task')).toHaveText('Please re-select');
  await expect(page.getByTestId('jira-reselect-subtask')).toHaveText('Please re-select');
  await expect(page.getByRole('combobox', { name: 'Task work type', exact: true })).toHaveText('Select…');
  await expect(page.getByTestId('jira-mappings-save')).toBeDisabled();
  await pick(page, 'Task work type', 'Sub-task (level -1)');
  await expect(page.getByTestId('jira-reselect-task')).toHaveCount(0);

  // Changing the space reloads the work types and clears the structure
  await pick(page, 'Jira space', 'Customer Onboarding (COM2)');
  await expect(page.getByTestId('jira-work-types')).toContainText('Work types in Customer Onboarding (COM2)');
  await expect(page.getByRole('combobox', { name: 'Project work type', exact: true })).toHaveText('Select…');
  await expect(page.getByRole('combobox', { name: 'Task work type', exact: true })).toHaveText('Select…');
  await expect(page.getByTestId('jira-reselect-task')).toHaveCount(0);
});

test('Mappings: the tab only exists for "One space for all projects"', async ({ page, admin }) => {
  await connectFakeJira(admin);
  await page.goto('/settings/integrations/jira/mappings');
  await expect(page).toHaveURL(/\/settings\/integrations\/jira$/);
  await expect(page.getByRole('tab', { name: 'Mappings' })).toHaveCount(0);
});

test('Mappings: below the Project row, how each project gets its Epic; "One Epic for all projects" picks the shared Epic', async ({ page, admin }) => {
  await toMappings(page, admin);
  const item = page.getByTestId('jira-project-item');
  await pick(page, 'Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  await pick(page, 'Project work type', 'Epic (level 1)');
  await pick(page, 'Task work type', 'Task (level 0)');

  // Worded with the Project work type; create_per_project when nothing is saved
  await expect(item).toContainText('Which Epic');
  await expect(page.getByRole('combobox', { name: 'Which Epic', exact: true })).toHaveText(/Create a new Epic for each project/);
  await page.getByRole('combobox', { name: 'Which Epic', exact: true }).click();
  await expect(page.getByRole('option')).toHaveText([/^Create a new Epic for each project/, /^Project owner links an existing Epic/, /^Project owner decides/, /^One Epic for all projects/]);
  await page.getByRole('option', { name: /^One Epic for all projects/ }).click();
  // The search uses the saved space: not saved yet. Save space saves just the space, and the structure on screen stays.
  await expect(page.getByTestId('jira-shared-item-unavailable')).toHaveText('Save the Jira space above (Save space), then choose the Epic.');
  await expect(page.getByTestId('jira-mappings-save')).toBeDisabled();
  await page.getByTestId('jira-space-save').click();
  await expect(page.getByText('Jira space saved: Hello RocketLane Jira Space (SCRUM).')).toBeVisible();
  await expect(page.getByTestId('jira-space-save')).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Task work type', exact: true })).toHaveText('Task (level 0)');
  await expect(page.getByRole('combobox', { name: 'Which Epic', exact: true })).toHaveText(/One Epic for all projects/);

  // Now the shared Epic can be searched and picked
  const picker = page.getByTestId('jira-shared-item-picker');
  await expect(picker.getByRole('option')).toHaveCount(3);
  await expect(page.getByTestId('jira-shared-item-why')).toHaveText('Choose the Epic all projects share.');
  await expect(page.getByTestId('jira-mappings-save')).toBeDisabled();
  await page.getByLabel('Search Epic work items').fill('acme');
  await expect(picker.getByRole('option')).toHaveCount(2);
  await picker.getByRole('option', { name: /SCRUM-12/ }).click();
  await expect(page.getByTestId('jira-shared-item-chosen')).toHaveText('Chosen: SCRUM-12 — Acme onboarding');
  await expect(page.getByTestId('jira-structure-project')).toContainText('All projects share one Epic.');
  await page.getByTestId('jira-mappings-save').click();
  await expect(page.getByText('Jira space and structure saved.').last()).toBeVisible();
  await expect(page.getByTestId('jira-mappings-save')).toBeDisabled();

  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Which Epic', exact: true })).toHaveText(/One Epic for all projects/);
  await expect(page.getByTestId('jira-shared-item-chosen')).toHaveText('Chosen: SCRUM-12 — Acme onboarding');

  // Another Project work type: worded with it, and the shared item is cleared; No work item hides the choice
  await pick(page, 'Project work type', 'Customer Implementation (level 1)');
  await expect(item).toContainText('Which Customer Implementation');
  await expect(page.getByTestId('jira-shared-item-chosen')).toHaveText('Choose the Customer Implementation all projects share.');
  await pick(page, 'Project work type', 'No work item');
  await expect(item).toHaveCount(0);
});

test('Mappings: Save space saves only the space; a new space clears the saved work types', async ({ page, admin }) => {
  await toMappings(page, admin);
  await expect(page.getByTestId('jira-space-save')).toBeDisabled();
  await pick(page, 'Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  await pick(page, 'Project work type', 'Epic (level 1)');
  await pick(page, 'Task work type', 'Task (level 0)');
  await page.getByTestId('jira-mappings-save').click();
  await expect(page.getByText('Jira space and structure saved.')).toBeVisible();

  await pick(page, 'Jira space', 'Customer Onboarding (COM2)');
  await expect(page.getByTestId('jira-space-change-note')).toContainText('clears the saved work types');
  await page.getByTestId('jira-space-save').click();
  await expect(page.getByText('Jira space saved: Customer Onboarding (COM2).')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Jira space', exact: true })).toHaveText('Customer Onboarding (COM2)');
  await expect(page.getByRole('combobox', { name: 'Task work type', exact: true })).toHaveText('Select…');
  await expect(page.getByTestId('jira-mappings-save')).toBeDisabled();
  await pick(page, 'Project work type', 'Epic (level 1)');
  await pick(page, 'Task work type', 'Task (level 0)');
  await page.getByTestId('jira-mappings-save').click();
  await expect(page.getByText('Jira space and structure saved.')).toBeVisible();
});
