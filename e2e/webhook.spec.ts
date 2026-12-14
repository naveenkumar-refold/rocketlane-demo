import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, choose, openTask, taskIdOf } from './helpers';

test('Webhook: UI-created webhook + automation delivers TASK_UPDATED with the right changeLog', async ({ page, admin }) => {
  const got: any[] = [];
  const receiver = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c)).on('end', () => { got.push({ headers: req.headers, body: JSON.parse(b) }); res.statusCode = 200; res.end('ok'); });
  });
  await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
  try {
    // Webhook.
    await page.goto('/settings/webhooks');
    await page.getByRole('button', { name: 'Add webhook' }).first().click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('E2E receiver');
    await page.getByRole('textbox', { name: 'URL', exact: true }).fill(url);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Webhook created')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Webhooks' })).toContainText('E2E receiver');

    // Automation: Task updated -> that webhook.
    await page.goto('/settings/automations');
    await page.getByRole('button', { name: /New automation/ }).first().click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Task updates');
    await choose(page, 'Trigger', 'Task updated');
    await choose(page, 'Webhook', /E2E receiver/);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Automation saved')).toBeVisible();

    // Edit a task in the pane.
    const pid = await admin.projectId('Acme Onboarding');
    const taskId = await taskIdOf(admin, pid, 'Security review');
    await openTask(page, pid, taskId);
    const name = page.getByRole('textbox', { name: 'Task name' });
    await name.fill('Security review (E2E)');
    await name.press('Enter');

    await expect.poll(() => got.length).toBeGreaterThan(0);
    const evt = got.find((g) => g.body.eventType === 'TASK_UPDATED')!.body;
    expect(evt).toMatchObject({
      resourceType: 'TASK', eventType: 'TASK_UPDATED', version: '1.0',
      changeLog: { changedFields: ['taskName'], from: { taskName: 'Security review' }, to: { taskName: 'Security review (E2E)' } },
      source: { webhook: { webhookName: 'E2E receiver' } },
    });
    expect(evt.data.task.taskId).toBe(taskId);

    // The Delivery log lists it.
    await page.goto('/settings/webhooks');
    await page.getByRole('tab', { name: 'Delivery log' }).click();
    const row = page.getByRole('table', { name: 'Webhook deliveries' }).getByRole('row', { name: /TASK_UPDATED/ });
    await expect(row).toContainText('E2E receiver');
    await row.click();
    const drawer = page.getByRole('dialog', { name: 'Delivery details' });
    await expect(drawer).toContainText(`POST ${url}`);
    await expect(drawer).toContainText('"changedFields"');
    await expect(drawer).toContainText('Security review (E2E)');
  } finally {
    receiver.closeAllConnections();
    await new Promise((r) => receiver.close(r));
  }
});
