import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

export function uniqueEmail() {
  return `qa-${randomUUID()}@example.test`;
}

export async function registerAccount(page, { name, email = uniqueEmail(), organization }) {
  await page.goto('/');
  await page.locator('#nav-signup-btn').click();
  await page.locator('#signup-name').fill(name);
  await page.locator('#signup-email').fill(email);
  await page.locator('#signup-password').fill('qa-password-123');
  await page.locator('#signup-org').fill(organization);
  await page.locator('#signup-role').selectOption('Developer');
  await page.locator('#signup-form button[type="submit"]').click();
  await expect(page).toHaveURL(/dashboard\.html/);
  await expect(page.locator('#sidebar-user-name')).toHaveText(name);
  return email;
}

export async function createProject(page, name) {
  await page.locator('#new-project-btn').click();
  await page.locator('#np-name').fill(name);
  await page.locator('#np-desc').fill('Created by isolated browser QA.');
  await page.locator('#form-new-project button[type="submit"]').click();
  await expect(page.locator('#pd-name')).toHaveText(name);
}
