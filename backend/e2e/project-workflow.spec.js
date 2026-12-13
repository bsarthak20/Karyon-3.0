import { expect, test } from '@playwright/test';
import { createProject, registerAccount } from './helpers.js';

test('project, task status, comment, and sprint data survive workspace reload', async ({ page }) => {
  await registerAccount(page, {
    name: 'Project QA',
    organization: `Project QA Org ${Date.now()}` 
  });

  const projectName = `QA Project ${Date.now()}`;
  const taskName = `Persisted task ${Date.now()}`;
  await createProject(page, projectName);

  await page.locator('#pd-new-task-btn').click();
  await page.locator('#nt-title').fill(taskName);
  await page.locator('#form-new-task button[type="submit"]').click();
  const taskCard = page.locator('.task-card').filter({ hasText: taskName });
  await expect(taskCard).toBeVisible();
  await taskCard.click();

  await page.locator('#td-comment-input').fill('QA comment persisted');
  await page.locator('#td-comment-submit').click();
  await expect(page.locator('#td-comments')).toContainText('QA comment persisted');

  await page.locator('#td-status').selectOption('Completed');
  await expect(page.locator('#modal-task-detail')).toHaveClass(/open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-task-detail')).not.toHaveClass(/open/);

  await page.getByRole('button', { name: 'Sprints' }).click();
  await page.locator('#new-sprint-btn').click();
  await page.locator('#ns-name').fill('QA sprint');
  const today = new Date();
  const start = today.toISOString().slice(0, 10);
  today.setDate(today.getDate() + 2);
  const end = today.toISOString().slice(0, 10);
  await page.locator('#ns-start').fill(start);
  await page.locator('#ns-end').fill(end);
  const taskCheckbox = page.locator('#ns-task-checklist input').first();
  await taskCheckbox.check();
  await page.locator('#form-new-sprint button[type="submit"]').click();
  await expect(page.locator('#sprint-list')).toContainText('QA sprint');

  await page.reload();
  await expect(page.locator('#sidebar-project-list')).toContainText(projectName);
  await page.locator('#sidebar-project-list a').filter({ hasText: projectName }).click();
  await expect(page.locator('#pd-name')).toHaveText(projectName);

  const workspace = await page.evaluate(async () => {
    const response = await fetch('/api/v1/workspace', { credentials: 'include' });
    return (await response.json()).data;
  });
  const task = workspace.tasks.find(item => item.title === taskName);
  expect(task).toMatchObject({ status: 'Completed' });
  expect(workspace.comments.some(item => item.text === 'QA comment persisted')).toBe(true);
  expect(workspace.sprints.some(item => item.name === 'QA sprint')).toBe(true);
});
