import { test, expect } from './helpers';

// Connecting Jira happens on the Jira page: "Log in to Jira" opens Refold's connect modal (Site Name), then the (mock) Atlassian popup.
test('Refold mock: log in to Jira, reconnect, then disconnect', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations/jira');
  await page.getByTestId('jira-connect-panel').getByRole('button', { name: 'Log in to Jira' }).click();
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
  await popup.getByRole('button', { name: 'Authorize' }).click();

  // Connected: the details as in the prototype, plus "How projects connect to Jira"
  const card = page.getByTestId('jira-connection-card');
  await expect(card).toContainText('mock-user@acme', { timeout: 15_000 });
  await expect(card).toContainText('Connected');
  await expect(card).toContainText('acme.atlassian.net');
  await expect(card).toContainText('Can create and edit work items in linked spaces');
  await expect(page.getByRole('heading', { name: 'How projects connect to Jira' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();   // nothing chosen yet

  // Reconnect: same modal, for the same connection
  await page.getByTestId('jira-connected').getByRole('button', { name: 'Reconnect' }).click();
  const again = page.getByRole('dialog', { name: 'Reconnect Jira' });
  await again.getByLabel('Site Name').fill('acme');
  const popup2Promise = page.waitForEvent('popup');
  await again.getByRole('button', { name: 'Reconnect' }).click();
  const popup2 = await popup2Promise;
  await popup2.waitForURL(/\/__refold\/oauth\//);
  await popup2.getByRole('button', { name: 'Authorize' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  await expect(card).toContainText('mock-user@acme');

  // Disconnect
  await page.getByTestId('jira-connected').getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog', { name: 'Disconnect Jira?' }).getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByTestId('jira-connect-panel')).toBeVisible({ timeout: 15_000 });
});

test('Refold mock: closing the authorization window stops the wait', async ({ page, admin: _admin }) => {
  await page.goto('/settings/integrations/jira');
  await page.getByTestId('jira-connect-panel').getByRole('button', { name: 'Log in to Jira' }).click();
  const modal = page.getByRole('dialog', { name: 'Connect Jira' });
  await modal.getByLabel('Site Name').fill('acme');
  const popupPromise = page.waitForEvent('popup');
  await modal.getByRole('button', { name: 'Connect' }).click();
  const popup = await popupPromise;
  await popup.waitForURL(/\/__refold\/oauth\//);
  await popup.getByRole('button', { name: 'Deny' }).click();
  await expect(popup.getByText('Authorization denied')).toBeVisible();
  await popup.close();
  await expect(modal.getByText('The authorization window was closed before finishing.')).toBeVisible({ timeout: 20_000 });
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('jira-connect-panel')).toBeVisible();
});

test('Refold: Configure drawer tests the connection and saves', async ({ page }) => {
  await page.goto('/settings/integrations');
  await page.getByTestId('refold-configure').click();
  const drawer = page.getByRole('dialog', { name: 'Configure Refold' });
  await drawer.getByRole('button', { name: 'Test connection' }).click();
  await expect(drawer.getByTestId('rf-test-result')).toContainText('apps available');
  await drawer.getByLabel('Linked account name').fill('Acme workspace');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Refold settings saved (mock mode)')).toBeVisible();
});
