import { expect, test, type Page } from '@playwright/test';

async function clickNavLink(page: Page, name: string | RegExp): Promise<void> {
  const link = page.getByRole('link', { name }).filter({ visible: true }).first();
  await link.click();
}

test('adding a split expense, viewing both summaries, backup/restore, and offline reload', async ({
  page,
  context,
}) => {
  await page.goto('/');

  // 0. Login page shows first on fresh visit; choose offline mode for local E2E flow
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue offline on this device' }).click();

  // 1. Add a credit card in Settings
  await clickNavLink(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  await page.getByLabel('Nickname').fill('RuPay Coral');
  await page.getByLabel('Statement day (1–31)').fill('14');
  await page.getByLabel('Due day (1–31)').fill('2');
  await page.getByRole('button', { name: 'Add source' }).click();
  await expect(page.getByText('RuPay Coral')).toBeVisible();

  // Set monthly budget to ₹20,000
  await page.getByLabel('Monthly budget (₹)').fill('20000');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();

  // 2. Add a ₹1,000 split expense (₹600 shared -> my expense ₹700, collect ₹300)
  await clickNavLink(page, /Add transaction/i);
  await page.getByLabel('Amount in rupees').fill('1000');
  await page.getByLabel('Merchant').fill('Zepto');
  await page.getByRole('button', { name: 'Google Pay' }).click();
  await page.getByRole('button', { name: 'RuPay Coral' }).click();
  await page.getByRole('button', { name: 'Part of it' }).click();
  await page.getByLabel('Shared amount S (₹)').fill('600');

  await expect(page.getByText('My expense: ₹700')).toBeVisible();
  await expect(page.getByText(/owes ₹300/i)).toBeVisible();

  await page.getByRole('button', { name: 'Save transaction' }).click();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await expect(page.getByText('Zepto')).toBeVisible();

  // Verify Home reflects exact spend and flatmate balance
  await clickNavLink(page, 'Home');
  await expect(page.getByText('₹700').first()).toBeVisible();
  await expect(page.getByText(/owes ₹300/i)).toBeVisible();
  await expect(page.getByText('RuPay Coral')).toBeVisible();

  // 3. Verify Calendar month summary
  await clickNavLink(page, 'Summary');
  await expect(page.getByText('Total paid by me')).toBeVisible();
  await expect(page.getByText('₹1,000').first()).toBeVisible();
  await expect(page.getByText('₹700').first()).toBeVisible();

  // 4. Verify Card statement summary
  await page.getByRole('button', { name: 'Card statement' }).click();
  await expect(page.getByText(/RuPay Coral · Statement/i)).toBeVisible();
  await expect(page.getByText('₹1,000').first()).toBeVisible();
  await expect(page.getByText('Zepto')).toBeVisible();

  // 5. Backup & restore flow
  await clickNavLink(page, 'Settings');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup (JSON)' }).click();
  const download = await downloadPromise;
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();

  // Delete all data
  await page.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(page.getByText('All local data cleared')).toBeVisible();

  // Confirm History is empty
  await clickNavLink(page, 'History');
  await expect(page.getByText('No transactions found')).toBeVisible();

  // Restore backup from downloaded file
  await clickNavLink(page, 'Settings');
  await page.getByLabel('Choose backup JSON file').setInputFiles(backupPath!);
  await expect(page.getByText('Overwrite local data with this backup?')).toBeVisible();
  await expect(page.getByText(/1 transactions/i)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm overwrite & restore' }).click();
  await expect(page.getByText('Backup restored successfully')).toBeVisible();

  // Confirm data returned
  await clickNavLink(page, 'History');
  await expect(page.getByText('Zepto')).toBeVisible();

  // 6. Wait for service worker to register & control, then verify offline reload keeps data
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.ready;
    }
  });
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Zepto')).toBeVisible();
  await context.setOffline(false);
});
