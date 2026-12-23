import { test, expect, connectFakeJira } from './helpers';
import type { Page } from '@playwright/test';

// Field mapping (One space for all projects), after the Structure is saved on Mappings. Mock mode: the mock Refold project's "Jira Field
// Mapping Options API" returns fixed fields per level (see apps/server/src/refold/mock-field-mapping.ts) and its Validate API checks the
// payload like the live workflow.
const combo = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
const pick = async (page: Page, label: string, option: RegExp | string) => {
  await combo(page, label).click();
  await page.getByRole('option', { name: option }).click();
};
const row = (page: Page, n: number) => page.getByTestId(`jira-fm-row-${n}`);
const pill = (page: Page, name: string | RegExp) => page.getByTestId('jira-fm-tabs').getByRole('tab', { name });

async function saveStructure(page: Page, task = 'Task (level 0)') {
  await pick(page, 'Jira space', 'Hello RocketLane Jira Space (SCRUM)');
  await pick(page, 'Project work type', 'Epic (level 1)');
  await pick(page, 'Task work type', task);
  await pick(page, 'Subtask work type', 'Sub-task (level -1)');
  await page.getByTestId('jira-mappings-save').click();
  await expect(page.getByText('Jira space and structure saved.')).toBeVisible();
}
async function toFieldMapping(page: Page, admin: any) {
  await connectFakeJira(admin);
  await page.goto('/settings/integrations/jira');
  await page.getByLabel(/One space for all projects/).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/jira\/mappings$/);
  await saveStructure(page);
  await page.getByRole('tab', { name: 'Field mapping', exact: true }).click();
  await expect(page).toHaveURL(/\/jira\/field-mapping$/);
  await expect(page.getByTestId('jira-fm-table')).toBeVisible();
}
const expectRow = async (page: Page, n: number, rl: string, dir: string, jira: string) => {
  await expect(combo(page, `Rocketlane field, row ${n}`)).toHaveText(rl);
  await expect(combo(page, `Direction, row ${n}`)).toHaveText(dir);
  await expect(combo(page, `Jira field, row ${n}`)).toHaveText(jira);
};

test('Field mapping: one pill per mapped level, default rows, Both ways by default', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  await expect(page.getByTestId('jira-fm-tabs').getByRole('tab')).toHaveText(['Project ⇄ Epic', 'Task ⇄ Task', 'Subtask ⇄ Sub-task']);
  await expect(combo(page, 'Sync direction')).toContainText('Both ways');
  await expect(page.getByTestId('jira-fm-direction')).toContainText('Rocketlane creates work items in Jira, and changes on either side sync to the other.');

  // Project ⇄ Epic is first
  await expect(pill(page, 'Project ⇄ Epic')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(3);
  await expectRow(page, 1, 'Project name', 'Both ways', 'Summary');
  await expectRow(page, 2, 'Owner', 'Both ways', 'Assignee');
  await expectRow(page, 3, 'Due date', 'Both ways', 'Due date');

  await pill(page, 'Task ⇄ Task').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(6);
  await expectRow(page, 1, 'Task name', 'Both ways', 'Summary');
  await expectRow(page, 2, 'Description', 'Rocketlane → Jira', 'Description');
  await expectRow(page, 3, 'Status', 'Both ways', 'Status');
  await expectRow(page, 6, 'Start date', 'Rocketlane → Jira', 'Start date');
  await expect(page.getByTestId('jira-fm-save')).toBeEnabled();     // never saved: the defaults can be saved as they are
  await expect(page.getByTestId('jira-fm-blocker')).toHaveCount(0);

  // Sub-task has no Start date in Jira
  await pill(page, 'Subtask ⇄ Sub-task').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(5);
});

test('Field mapping: live rules on the rows', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  await pill(page, 'Task ⇄ Task').click();

  // Only compatible Jira fields; Summary is Required
  await combo(page, 'Jira field, row 1').click();
  await expect(page.getByRole('option')).toHaveCount(2);
  await expect(page.getByRole('option').nth(0)).toHaveText(/^Summary\s*Required/);
  await expect(page.getByRole('option').nth(1)).toHaveText('Labels');
  await page.keyboard.press('Escape');

  // Custom fields are grouped; a Rocketlane field of another type clears the Jira field
  await combo(page, 'Rocketlane field, row 6').click();
  await expect(page.getByRole('listbox')).toContainText('Custom fields');
  await page.getByRole('option', { name: 'Effort (minutes)' }).click();
  await expect(combo(page, 'Jira field, row 6')).toHaveText('Choose a field');
  await expect(page.getByTestId('jira-fm-blocker')).toHaveText('Row 6: choose a Jira field.');
  await expect(page.getByTestId('jira-fm-save')).toBeDisabled();
  await page.getByRole('button', { name: 'Delete row 6' }).click();
  await expect(page.getByTestId('jira-fm-blocker')).toHaveCount(0);

  // A new row: a Jira field another row writes to is greyed out; a read-only Jira field locks the direction to Jira → Rocketlane
  await page.getByTestId('jira-fm-add-row').click();
  await expect(page.getByTestId('jira-fm-blocker')).toHaveText('Row 6: choose a Rocketlane field.');
  await pick(page, 'Rocketlane field, row 6', 'Assignee');
  await combo(page, 'Jira field, row 6').click();
  const assignee = page.getByRole('option', { name: /^Assignee/ });
  await expect(assignee).toHaveAttribute('aria-disabled', 'true');
  await expect(assignee).toContainText('Used by row 4');
  await page.getByRole('option', { name: 'Reporter' }).click();
  await expect(combo(page, 'Direction, row 6')).toHaveText('Jira → Rocketlane');
  await expect(combo(page, 'Direction, row 6')).toBeDisabled();
  await expect(row(page, 6)).toContainText('Read-only in Jira');

  // No row writes Summary: it needs a default value, and Save waits for it
  await page.getByRole('button', { name: 'Delete row 1' }).click();
  const def = page.getByTestId('jira-fm-default-summary');
  await expect(def).toBeVisible();
  await expect(page.getByTestId('jira-fm-defaults')).toContainText('Summary Required');
  await expect(page.getByTestId('jira-fm-blocker')).toHaveText('Summary is required in Jira: map it or set a default value.');
  await expect(page.getByTestId('jira-fm-save')).toBeDisabled();
  await def.fill('New from Rocketlane');
  await expect(page.getByTestId('jira-fm-blocker')).toHaveCount(0);
  await expect(page.getByTestId('jira-fm-save')).toBeEnabled();

  // One-way sync: rows can only go that way (or not sync); the read-only row can't sync at all
  await pick(page, 'Sync direction', /Rocketlane → Jira/);
  await expect(page.getByTestId('jira-fm-direction')).toContainText('Changes in Jira don’t come back.');
  await expect(combo(page, 'Direction, row 1')).toHaveText('Rocketlane → Jira');          // Description, was Rocketlane → Jira
  await expect(combo(page, 'Direction, row 2')).toHaveText('Rocketlane → Jira');          // Status, was Both ways
  await expect(combo(page, 'Direction, row 5')).toHaveText('Don’t sync');                 // Reporter is read-only
  await combo(page, 'Direction, row 2').click();
  await expect(page.getByRole('option')).toHaveText([/^Rocketlane → Jira/, /^Don’t sync/]);
  await page.keyboard.press('Escape');

  // Edits survive switching pills
  await pill(page, 'Project ⇄ Epic').click();
  await expectRow(page, 1, 'Project name', 'Rocketlane → Jira', 'Summary');
  await pill(page, 'Task ⇄ Task').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(5);
  await expect(def).toHaveValue('New from Rocketlane');

  // Discard restores the starting rows and the saved direction
  await page.getByTestId('jira-fm-discard').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(6);
  await expect(combo(page, 'Sync direction')).toContainText('Both ways');
});

test('Field mapping: Map values on a custom choice field, saved with the row', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  await pill(page, 'Task ⇄ Task').click();
  await page.getByTestId('jira-fm-add-row').click();
  await pick(page, 'Rocketlane field, row 7', 'Task Risk');
  await pick(page, 'Jira field, row 7', 'Severity');
  await expect(page.getByTestId('jira-fm-map-values-7')).toHaveText('Map values (0)');
  await expect(page.getByTestId('jira-fm-map-values-3')).toHaveText('Map values (0)');   // Status: its values come from "Jira Status Values API"

  await page.getByTestId('jira-fm-map-values-7').click();
  const dialog = page.getByRole('dialog', { name: 'Map Task Risk values' });
  await expect(dialog).toContainText('Several values can map to one.');
  await expect(dialog.getByTestId('jira-fm-vm-j2r')).toContainText('Jira → Rocketlane');
  await expect(dialog.getByTestId('jira-fm-vm-r2j')).toContainText('Rocketlane → Jira');
  await pick(page, 'Rocketlane Task Risk for S1', 'High');
  await pick(page, 'Jira Severity for High', 'S1');
  await pick(page, 'Jira Severity for Medium', 'S2');
  await pick(page, 'Jira Severity for Low', 'S2');                              // several values can map to one
  await combo(page, 'Jira Severity for Low').click();
  await page.getByRole('option', { name: 'Don’t change' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('jira-fm-map-values-7')).toHaveText('Map values (3)');

  // One way: only that direction's table, and only its values count
  await pick(page, 'Direction, row 7', /^Rocketlane → Jira/);
  await expect(page.getByTestId('jira-fm-map-values-7')).toHaveText('Map values (2)');
  await page.getByTestId('jira-fm-map-values-7').click();
  await expect(dialog.getByTestId('jira-fm-vm-j2r')).toHaveCount(0);
  await expect(combo(page, 'Jira Severity for High')).toHaveText('S1');
  await dialog.getByRole('button', { name: 'Done' }).click();

  await page.getByTestId('jira-fm-save').click();
  // Never saved before: Save config saves every pill, the defaults included
  await expect(page.getByText('Field mapping saved for Project ⇄ Epic, Task ⇄ Task, Subtask ⇄ Sub-task.')).toBeVisible();
  await page.reload();
  await pill(page, 'Task ⇄ Task').click();
  await expectRow(page, 7, 'Task Risk', 'Rocketlane → Jira', 'Severity');
  await expect(page.getByTestId('jira-fm-map-values-7')).toHaveText('Map values (2)');
});

test('Field mapping: Map values on Status: both status lists, category defaults, ids saved in the row', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  await pill(page, 'Task ⇄ Task').click();
  await expectRow(page, 3, 'Status', 'Both ways', 'Status');
  await page.getByTestId('jira-fm-map-values-3').click();
  const dialog = page.getByRole('dialog', { name: 'Map Status values' });
  const r2j = dialog.getByTestId('jira-fm-status-r2j');
  const j2r = dialog.getByTestId('jira-fm-status-j2r');
  // Mock "Jira Status Values API": Rocketlane 1–5 (5 has no category), Jira To Do / In Progress / In Review / Done / Won’t Do
  await expect(r2j.getByTestId('jira-fm-status-r2j-row')).toHaveCount(5);
  await expect(j2r.getByTestId('jira-fm-status-j2r-row')).toHaveCount(5);
  await expect(r2j).toContainText('Jira moves a work item only along its workflow’s transitions');
  // Every row starts on its category default
  await expect(combo(page, 'Jira status for Blocked')).toHaveText('Default (by category): In Progress');
  await expect(combo(page, 'Jira status for Completed')).toHaveText('Default (by category): Done');
  await expect(combo(page, 'Jira status for Waiting on customer')).toHaveText('Default (by category): no change');
  await expect(combo(page, 'Rocketlane status for In Review')).toHaveText('Default (by category): In progress');
  await expect(combo(page, 'Rocketlane status for Won’t Do')).toHaveText('Default (by category): Completed');

  await pick(page, 'Jira status for Blocked', /^In Review/);
  await pick(page, 'Jira status for Waiting on customer', /^In Review/);           // several statuses can map to one
  await pick(page, 'Rocketlane status for In Review', /^Blocked/);
  await pick(page, 'Rocketlane status for Done', /^Completed/);
  await combo(page, 'Rocketlane status for Done').click();                          // back to the default: left out
  await page.getByRole('option', { name: /^Default \(by category\)/ }).click();
  if (process.env.FM_SHOTS) await page.screenshot({ path: `${process.env.FM_SHOTS}/status-map.png`, fullPage: true });
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('jira-fm-map-values-3')).toHaveText('Map values (3)');

  // One way: only that direction's table
  await pick(page, 'Direction, row 3', /^Jira → Rocketlane/);
  await expect(page.getByTestId('jira-fm-map-values-3')).toHaveText('Map values (1)');
  await page.getByTestId('jira-fm-map-values-3').click();
  await expect(dialog.getByTestId('jira-fm-status-r2j')).toHaveCount(0);
  await expect(dialog).toContainText('This row only syncs Jira → Rocketlane.');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await pick(page, 'Direction, row 3', /^Both ways/);

  await page.getByTestId('jira-fm-save').click();
  await expect(page.getByText('Field mapping saved for Project ⇄ Epic, Task ⇄ Task, Subtask ⇄ Sub-task.')).toBeVisible();
  // Saved in the row: Rocketlane numbers and Jira status ids, the row's other keys kept
  const saved = await (await page.request.get('/app/refold/jira/field-mapping')).json();
  expect(saved.saved.task.rows.find((r: { rl: string }) => r.rl === 'status')).toEqual({
    rl: 'status', jira: 'status', direction: 'both', values: 'by_category',
    value_map: { rl_to_jira: { 4: '10002', 5: '10002' }, jira_to_rl: { 10002: '4' } },
  });
  await page.reload();
  await pill(page, 'Task ⇄ Task').click();
  await expect(page.getByTestId('jira-fm-map-values-3')).toHaveText('Map values (3)');
});

test('Field mapping: Refold rejects a mapping with a field that is no longer available, and nothing is saved', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  // The saved Task mapping points to a Rocketlane field the options no longer list
  await page.route('**/app/refold/jira/field-mapping/screen', async (route) => {
    const res = await route.fetch();
    const screen = await res.json();
    const view = screen.view;
    const t = view.tabs.find((x: { level: string }) => x.level === 'task');
    view.saved.task = {
      version: 1, level: 'task', space_id: view.spaceId, work_type_id: t.workTypeId, mapping_direction: 'both', defaults_for_unmapped: {},
      rows: [{ rl: 'taskName', jira: 'summary', direction: 'both' }, { rl: 'cf_gone', jira: 'description', direction: 'rl_to_jira' }],
    };
    await route.fulfill({ response: res, json: screen });
  });
  await page.reload();
  await pill(page, 'Task ⇄ Task').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(2);
  await expect(combo(page, 'Rocketlane field, row 2')).toHaveText('cf_gone');
  await expect(page.getByTestId('jira-fm-missing-2')).toHaveText('Field no longer available: cf_gone');
  await expect(page.getByTestId('jira-fm-blocker')).toHaveCount(0);           // not blocked here: Refold's check decides

  await pick(page, 'Direction, row 1', /^Rocketlane → Jira/);
  await page.getByTestId('jira-fm-save').click();
  const errors = page.getByTestId('jira-fm-errors');
  await expect(errors).toContainText('Refold rejected this field mapping, so nothing was saved');
  await expect(errors).toContainText('Rocketlane field \'cf_gone\' is no longer available');
  await expect(page.getByText('Nothing was saved: Refold rejected the field mapping for Task ⇄ Task.')).toBeVisible();
  await expect(page.getByText(/^Field mapping saved for/)).toHaveCount(0);

  // Still the defaults in Refold
  await page.unroute('**/app/refold/jira/field-mapping/screen');
  await page.reload();
  await pill(page, 'Task ⇄ Task').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(6);
  await expect(page.getByTestId('jira-fm-missing-2')).toHaveCount(0);
});

test('Field mapping: warnings need "Save anyway"; the saved rows and direction come back after a reload', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  await pill(page, 'Task ⇄ Task').click();
  await pick(page, 'Sync direction', /Rocketlane → Jira/);
  await page.getByTestId('jira-fm-add-row').click();
  await pick(page, 'Rocketlane field, row 7', 'Task name');
  await pick(page, 'Jira field, row 7', 'Labels');
  await expect(combo(page, 'Direction, row 7')).toHaveText('Rocketlane → Jira');

  await page.getByTestId('jira-fm-save').click();
  const warn = page.getByTestId('jira-fm-save-warnings');
  await expect(warn).toContainText('Labels: spaces in values are replaced with hyphens');
  await expect(page.getByText(/^Field mapping saved for/)).toHaveCount(0);
  await page.getByTestId('jira-fm-save-anyway').click();
  await expect(page.getByText(/^Field mapping saved for .*Task ⇄ Task/)).toBeVisible();
  await expect(warn).toHaveCount(0);
  await expect(page.getByTestId('jira-fm-save')).toBeDisabled();               // nothing left to save

  await page.reload();
  await expect(combo(page, 'Sync direction')).toContainText('Rocketlane → Jira');
  await pill(page, 'Task ⇄ Task').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(7);
  await expectRow(page, 1, 'Task name', 'Rocketlane → Jira', 'Summary');
  await expectRow(page, 7, 'Task name', 'Rocketlane → Jira', 'Labels');
});

test('Field mapping: a new Task work type marks the pill "Needs re-mapping" and starts from the defaults', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  await pill(page, 'Task ⇄ Task').click();
  await page.getByRole('button', { name: 'Delete row 2' }).click();
  await page.getByTestId('jira-fm-save').click();
  await expect(page.getByText(/^Field mapping saved for .*Task ⇄ Task/)).toBeVisible();

  await page.getByRole('tab', { name: 'Mappings', exact: true }).click();
  await pick(page, 'Task work type', 'Story (level 0)');
  await page.getByTestId('jira-mappings-save').click();
  await expect(page.getByText('Jira space and structure saved.')).toBeVisible();

  await page.getByRole('tab', { name: 'Field mapping', exact: true }).click();
  await expect(page.getByTestId('jira-fm-tabs').getByRole('tab')).toHaveText(['Project ⇄ Epic', 'Task ⇄ StoryNeeds re-mapping', 'Subtask ⇄ Sub-task']);
  await pill(page, /^Task ⇄ Story/).click();
  await expect(page.getByTestId('jira-fm-needs-remap')).toBeVisible();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(6);      // the defaults again
  await expectRow(page, 2, 'Description', 'Rocketlane → Jira', 'Description');

  await page.getByTestId('jira-fm-save').click();
  await expect(page.getByText('Field mapping saved for Task ⇄ Story.')).toBeVisible();
  await expect(page.getByTestId('jira-fm-needs-remap')).toHaveCount(0);
  await expect(pill(page, 'Task ⇄ Story')).toHaveText('Task ⇄ Story');
});

test('Field mapping: Save config saves the edits on several pills with one click', async ({ page, admin }) => {
  await toFieldMapping(page, admin);
  await page.getByTestId('jira-fm-save').click();                               // the defaults, so the next save has only real edits
  await expect(page.getByText('Field mapping saved for Project ⇄ Epic, Task ⇄ Task, Subtask ⇄ Sub-task.')).toBeVisible();
  await expect(page.getByTestId('jira-fm-save')).toBeDisabled();

  await page.getByRole('button', { name: 'Delete row 3' }).click();             // Project ⇄ Epic: Due date
  await pill(page, 'Subtask ⇄ Sub-task').click();
  await page.getByRole('button', { name: 'Delete row 2' }).click();
  await expect(pill(page, 'Project ⇄ Epic').getByLabel('Unsaved changes')).toBeVisible();
  await expect(pill(page, 'Task ⇄ Task').getByLabel('Unsaved changes')).toHaveCount(0);

  // A pill that can't be saved holds the whole save, and says which one
  await pill(page, 'Task ⇄ Task').click();
  await page.getByTestId('jira-fm-add-row').click();
  await expect(page.getByTestId('jira-fm-save')).toBeDisabled();
  await expect(page.getByTestId('jira-fm-save-blocked')).toHaveText('Task ⇄ Task: Row 7: choose a Rocketlane field.');
  await page.getByRole('button', { name: 'Delete row 7' }).click();

  await page.getByTestId('jira-fm-save').click();
  await expect(page.getByText('Field mapping saved for Project ⇄ Epic, Subtask ⇄ Sub-task.')).toBeVisible();
  await expect(page.getByTestId('jira-fm-save')).toBeDisabled();
  await page.reload();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(2);
  await pill(page, 'Subtask ⇄ Sub-task').click();
  await expect(page.getByTestId('jira-fm-table').locator('tbody tr')).toHaveCount(4);
});
