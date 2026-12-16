import { test, expect } from './helpers';

test('Refold mock: the Integrations page lists the project’s apps (no org-wide catalog)', async ({ page }) => {
  await page.goto('/settings/integrations');
  await expect(page.getByTestId('int-jira-card')).toHaveCount(0);           // the Advanced Jira hero is gone
  await expect(page.getByTestId('refold-panel')).toContainText('Mock');
  await expect(page.getByTestId('rf-project-app')).toHaveCount(4);
  await expect(page.locator('[data-testid^="rf-app-"]')).toHaveCount(0);   // old catalog cards
  await expect(page.locator('[data-testid="rf-project-app"][data-app="slack"]')).toHaveCount(0);   // org app outside the project
});

test('Refold mock: connect Jira through the in-app modal and its OAuth popup', async ({ page }) => {
  await page.goto('/settings/integrations');
  const jira = page.locator('[data-testid="rf-project-app"][data-app="jira"]');
  await jira.getByRole('button', { name: 'Connect' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Jira' });
  await expect(modal.getByLabel('Site Name')).toHaveAttribute('placeholder', 'Please enter the site name');

  // The required field is checked before anything opens
  await modal.getByRole('button', { name: 'Connect' }).click();
  await expect(modal.getByText('Site Name is required')).toBeVisible();

  await modal.getByLabel('Site Name').fill('acme');
  const popupPromise = page.waitForEvent('popup');
  await modal.getByRole('button', { name: 'Connect' }).click();
  const popup = await popupPromise;
  await expect(modal.getByTestId('rf-waiting')).toContainText('Waiting for authorization in the other window');
  await popup.waitForURL(/\/__refold\/oauth\//);
  await expect(popup.getByTestId('mock-oauth-consent')).toContainText('acme');
  const closed = popup.waitForEvent('close');
  await popup.getByRole('button', { name: 'Authorize' }).click();
  await closed;

  // The modal notices on its next poll, closes, toasts and the card lists the connection
  await expect(page.getByText('Jira connected')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(jira).toHaveAttribute('data-connected', 'true');
  await expect(jira).toContainText('mock-user@acme');
  await expect(jira).toContainText('Jira shared profile');

  // Reconnect the same connection: same flow with the connection's id
  await jira.getByRole('button', { name: 'Reconnect' }).click();
  const again = page.getByRole('dialog', { name: 'Reconnect Jira' });
  await again.getByLabel('Site Name').fill('acme');
  const popup2Promise = page.waitForEvent('popup');
  await again.getByRole('button', { name: 'Reconnect' }).click();
  const popup2 = await popup2Promise;
  await popup2.waitForURL(/\/__refold\/oauth\//);
  await popup2.getByRole('button', { name: 'Authorize' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  await expect(jira.getByTestId('rf-project-app-conn')).toHaveCount(1);   // refreshed in place, not duplicated
  await expect(jira.getByRole('combobox')).toHaveCount(0);                // still one connection, so no picker

  // Disconnect
  await jira.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog', { name: 'Disconnect Jira?' }).getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByText('Jira disconnected')).toBeVisible();
  await expect(jira).toHaveAttribute('data-connected', 'false');
});

test('Refold mock: closing the authorization window stops the wait; denying connects nothing', async ({ page }) => {
  await page.goto('/settings/integrations');
  const sf = page.locator('[data-testid="rf-project-app"][data-app="salesforce"]');
  await sf.getByRole('button', { name: 'Connect' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Salesforce' });
  await expect(modal.getByLabel('Auth profile')).toBeVisible();   // two eligible profiles -> picker
  const popupPromise = page.waitForEvent('popup');
  await modal.getByRole('button', { name: 'Connect' }).click();
  const popup = await popupPromise;
  await popup.waitForURL(/\/__refold\/oauth\//);
  await popup.getByRole('button', { name: 'Deny' }).click();
  await expect(popup.getByText('Authorization denied')).toBeVisible();
  await popup.close();
  await expect(modal.getByText('The authorization window was closed before finishing.')).toBeVisible({ timeout: 20_000 });
  await modal.getByRole('button', { name: 'Try again' }).click();
  await expect(modal.getByLabel('Auth profile')).toBeVisible();
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(sf).toHaveAttribute('data-connected', 'false');
});

test('Refold mock: a key-based app asks for its fields, masks secrets and connects without a popup', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations');
  const bob = page.locator('[data-testid="rf-project-app"][data-app="hibob"]');
  await bob.getByRole('button', { name: 'Connect', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Connect HiBob' });
  await expect(modal.getByLabel('Token')).toHaveAttribute('type', 'password');
  await modal.getByLabel('Service User ID').fill('svc-1');
  await modal.getByRole('button', { name: 'Connect' }).click();
  await expect(modal.getByText('Token is required')).toBeVisible();
  await modal.getByLabel('Token').fill('fake-token-value');
  await modal.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('HiBob connected')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(bob).toHaveAttribute('data-connected', 'true');
  await expect(bob).not.toContainText('fake-token-value');
});

test('Refold: Configure drawer tests the connection and saves', async ({ page }) => {
  await page.goto('/settings/integrations');
  await page.getByRole('button', { name: 'Configure' }).click();
  const drawer = page.getByRole('dialog', { name: 'Configure Refold' });
  await drawer.getByRole('button', { name: 'Test connection' }).click();
  await expect(drawer.getByTestId('rf-test-result')).toContainText('9 apps available');
  await drawer.getByLabel('Linked account name').fill('Acme workspace');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Refold settings saved (mock mode)')).toBeVisible();
  await expect(page.getByTestId('refold-panel')).toContainText('Acme workspace');
});
