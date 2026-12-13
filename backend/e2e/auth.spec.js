import { expect, test } from '@playwright/test';
import { registerAccount, uniqueEmail } from './helpers.js';

test('unauthenticated dashboard access redirects to sign-in and displays form validation', async ({ page }) => {
  await page.goto('/dashboard.html');
  await expect(page).toHaveURL(/index\.html\?auth=required/);
  await expect(page.locator('#login-overlay')).toHaveClass(/open/); 

  await page.locator('#switch-to-signup').click();
  await page.locator('#signup-form button[type="submit"]').click();
  await expect(page.locator('#err-signup-email')).toHaveText('Enter an email address.');
  await expect(page.locator('#err-signup-password')).toHaveText('Password needs at least 8 characters.');
});

test('registration persists a session, logout clears it, and login restores the workspace', async ({ page }) => {
  const email = await registerAccount(page, {
    name: 'QA Account',
    organization: `QA Org ${Date.now()}`
  });
  const firstWorkspace = await page.evaluate(async () => {
    const response = await fetch('/api/v1/workspace', { credentials: 'include' });
    return { status: response.status, body: await response.json() };
  });
  expect(firstWorkspace.status).toBe(200);
  expect(firstWorkspace.body.data.user.email).toBe(email);

  await page.locator('#logout-btn').click();
  await expect(page).toHaveURL(/index\.html/);
  await page.locator('#nav-login-btn').click();
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill('wrong-password');
  await page.locator('#login-form button[type="submit"]').click();
  await expect(page.locator('#login-error')).toContainText('Email or password is incorrect.');

  await page.locator('#login-password').fill('qa-password-123');
  await page.locator('#login-form button[type="submit"]').click();
  await expect(page).toHaveURL(/dashboard\.html/);
  await expect(page.locator('#sidebar-user-name')).toHaveText('QA Account');
});
