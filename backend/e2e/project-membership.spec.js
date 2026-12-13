import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const password = 'qa-password-123';

async function apiRequest(page, method, path, data) {
  return page.evaluate(async ({ method, path, data }) => {
    const headers = {};
    if (!['GET', 'HEAD'].includes(method)) {
      const csrfResponse = await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const csrfBody = await csrfResponse.json();
      headers['Content-Type'] = 'application/json';
      headers['X-CSRF-Token'] = csrfBody.data.token;
    }
    const response = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'include',
      headers,
      ...(data === undefined ? {} : { body: JSON.stringify(data) })
    });
    return { status: response.status, body: await response.json() };
  }, { method, path, data });
}

async function signUp(page, name, organization, role = 'Developer') {
  const email = `qa-${randomUUID()}@example.test`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Get Started' }).first().click();
  await page.locator('#signup-name').fill(name);
  await page.locator('#signup-email').fill(email);
  await page.locator('#signup-password').fill(password);
  await page.locator('#signup-org').fill(organization);
  await page.locator('#signup-role').selectOption(role); 
  await page.locator('#signup-form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/dashboard(?:\?.*)?$/);
  return { email, name };
}

async function createProject(page, name) {
  await page.getByRole('button', { name: '+ New Project' }).first().click();
  await page.locator('input[name="name"]').fill(name);
  await page.locator('textarea[name="description"]').fill(`Description for ${name}`);
  await page.locator('select[name="visibility"]').selectOption('Team');
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
  const workspace = await apiRequest(page, 'GET', '/workspace');
  return workspace.body.data.projects.find(project => project.name === name);
}

async function inviteFromTeamUI(page, project, email) {
  await page.goto(`/dashboard/projects/${project.id}`);
  await page.getByRole('button', { name: 'Manage Team' }).click();
  await page.locator('input[name="email"]').fill(email);
  await page.locator('select[name="role"]').selectOption('Developer');
  const responsePromise = page.waitForResponse(response =>
    response.request().method() === 'POST' &&
    response.url().endsWith(`/api/v1/projects/${project.id}/invitations`)
  );
  await page.getByRole('button', { name: 'Send invitation' }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(202);
  return (await response.json()).data;
}

test('project access is granted only after accepting a pending invitation', async ({ browser }) => {
  const ownerContext = await browser.newContext();
  const inviteeContext = await browser.newContext();
  const strangerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const inviteePage = await inviteeContext.newPage();
  const strangerPage = await strangerContext.newPage();
  const timestamp = Date.now();

  try {
    const owner = await signUp(ownerPage, 'QA Project Manager', `Owner Workspace ${timestamp}`, 'Project Manager');
    const invitee = await signUp(inviteePage, 'Rohan Invitee', `Rohan Workspace ${timestamp}`);
    await signUp(strangerPage, 'Unrelated User', `Stranger Workspace ${timestamp}`);
    const ownerWorkspace = (await apiRequest(ownerPage, 'GET', '/workspace')).body.data;
    const ownerOrganization = ownerWorkspace.organizations[0];
    const projectA = await createProject(ownerPage, `Invitation acceptance ${timestamp}`);
    const projectB = await createProject(ownerPage, `Invitation decline ${timestamp}`);
    const projectC = await createProject(ownerPage, `Invitation revoke ${timestamp}`);

    const orgInvite = await apiRequest(ownerPage, 'POST', `/organizations/${ownerOrganization.id}/invitations`, { email: invitee.email });
    expect(orgInvite.status).toBe(202);
    await inviteePage.reload();
    await expect(inviteePage.getByRole('heading', { name: 'Organization invitations' })).toBeVisible();
    const orgAcceptResponsePromise = inviteePage.waitForResponse(response =>
      response.request().method() === 'POST' &&
      response.url().endsWith(`/api/v1/organizations/${ownerOrganization.id}/invitations/accept`)
    );
    await inviteePage.getByRole('button', { name: 'Accept' }).click();
    expect((await orgAcceptResponsePromise).status()).toBe(200);
    expect((await apiRequest(inviteePage, 'GET', `/organizations/${ownerOrganization.id}/members`)).body.data)
      .toEqual(expect.arrayContaining([expect.objectContaining({ user: expect.objectContaining({ email: invitee.email }), status: 'active' })]));

    const invitationA = await inviteFromTeamUI(ownerPage, projectA, invitee.email);
    expect(invitationA).toMatchObject({
      projectId: projectA.id,
      projectName: projectA.name,
      projectDescription: projectA.description,
      recipientId: expect.any(String),
      recipientEmail: invitee.email,
      inviterName: owner.name,
      role: 'Developer',
      status: 'pending'
    });
    expect(invitationA.createdAt).toBeTruthy();
    expect(invitationA.expiresAt).toBeTruthy();

    const ownerMembersBefore = (await apiRequest(ownerPage, 'GET', `/projects/${projectA.id}/members`)).body.data;
    expect(ownerMembersBefore.some(member => member.user.email === invitee.email)).toBe(false);
    const inviteeWorkspaceBefore = (await apiRequest(inviteePage, 'GET', '/workspace')).body.data;
    expect(inviteeWorkspaceBefore.projects.some(project => project.id === projectA.id)).toBe(false);
    expect((await apiRequest(inviteePage, 'GET', `/projects/${projectA.id}`)).status).toBe(404);
    const pendingForInvitee = (await apiRequest(inviteePage, 'GET', '/invitations')).body.data;
    expect(pendingForInvitee).toContainEqual(expect.objectContaining({
      id: invitationA.id,
      projectName: projectA.name,
      projectDescription: projectA.description,
      inviterName: owner.name,
      role: 'Developer',
      status: 'pending'
    }));

    await inviteePage.goto('/dashboard');
    await expect(inviteePage.getByRole('heading', { name: 'Project invitations' })).toBeVisible();
    const acceptanceRow = inviteePage.locator('.deadline-row').filter({ hasText: projectA.name });
    await expect(acceptanceRow.getByRole('button', { name: 'Accept' })).toBeVisible();
    const acceptResponsePromise = inviteePage.waitForResponse(response =>
      response.request().method() === 'POST' && response.url().endsWith(`/api/v1/invitations/${invitationA.id}/accept`)
    );
    await acceptanceRow.getByRole('button', { name: 'Accept' }).click();
    expect((await acceptResponsePromise).status()).toBe(200);

    const inviteeWorkspaceAfter = (await apiRequest(inviteePage, 'GET', '/workspace')).body.data;
    expect(inviteeWorkspaceAfter.projects.some(project => project.id === projectA.id)).toBe(true);
    const acceptedMembers = (await apiRequest(ownerPage, 'GET', `/projects/${projectA.id}/members`)).body.data;
    expect(acceptedMembers.filter(member => member.user.email === invitee.email)).toHaveLength(1);
    const acceptedInvitation = (await apiRequest(inviteePage, 'GET', '/invitations')).body.data
      .find(invitation => invitation.id === invitationA.id);
    expect(acceptedInvitation.status).toBe('accepted');
    expect((await apiRequest(inviteePage, 'POST', `/invitations/${invitationA.id}/accept`, {})).status).toBe(404);
    expect((await apiRequest(ownerPage, 'GET', `/projects/${projectA.id}/members`)).body.data
      .filter(member => member.user.email === invitee.email)).toHaveLength(1);

    await ownerPage.goto(`/dashboard/projects/${projectA.id}`);
    await ownerPage.getByRole('button', { name: 'Manage Team' }).click();
    await expect(ownerPage.locator('#team-current-list')).toContainText(invitee.email);
    await expect(ownerPage.getByRole('heading', { name: 'Invitation History' })).toBeVisible();
    await expect(ownerPage.getByText(/Status: accepted/)).toBeVisible();

    const strangerAttempt = await apiRequest(strangerPage, 'POST', `/invitations/${invitationA.id}/accept`, {});
    expect(strangerAttempt.status).toBe(404);

    const invitationB = await inviteFromTeamUI(ownerPage, projectB, invitee.email);
    const duplicateInvite = await apiRequest(ownerPage, 'POST', `/projects/${projectB.id}/invitations`, {
      email: invitee.email,
      role: 'Developer'
    });
    expect(duplicateInvite.status).toBe(409);
    await inviteePage.goto('/dashboard');
    const declineRow = inviteePage.locator('.deadline-row').filter({ hasText: projectB.name });
    const declineResponsePromise = inviteePage.waitForResponse(response =>
      response.request().method() === 'POST' && response.url().endsWith(`/api/v1/invitations/${invitationB.id}/decline`)
    );
    await declineRow.getByRole('button', { name: 'Decline' }).click();
    expect((await declineResponsePromise).status()).toBe(200);
    const declined = (await apiRequest(inviteePage, 'GET', '/invitations')).body.data
      .find(invitation => invitation.id === invitationB.id);
    expect(declined.status).toBe('declined');
    expect((await apiRequest(ownerPage, 'GET', `/projects/${projectB.id}/members`)).body.data
      .some(member => member.user.email === invitee.email)).toBe(false);

    const invitationC = await inviteFromTeamUI(ownerPage, projectC, invitee.email);
    await ownerPage.goto(`/dashboard/projects/${projectC.id}`);
    await ownerPage.getByRole('button', { name: 'Manage Team' }).click();
    const revokeRow = ownerPage.locator('.deadline-row').filter({ hasText: invitee.name });
    await revokeRow.getByRole('button', { name: 'Revoke Invitation' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Revoke Invitation' })).toBeVisible();
    const revokeResponsePromise = ownerPage.waitForResponse(response =>
      response.request().method() === 'DELETE' && response.url().endsWith(`/api/v1/invitations/${invitationC.id}`)
    , { timeout: 5000 });
    await ownerPage.getByRole('button', { name: 'Revoke Invitation' }).last().click();
    expect((await revokeResponsePromise).status()).toBe(200);
    const revoked = (await apiRequest(ownerPage, 'GET', `/projects/${projectC.id}/invitations`)).body.data
      .find(invitation => invitation.id === invitationC.id);
    expect(revoked).toMatchObject({ status: 'cancelled', revokedBy: ownerWorkspace.user.id });
    expect(revoked.revokedAt).toBeTruthy();
    expect((await apiRequest(inviteePage, 'POST', `/invitations/${invitationC.id}/accept`, {})).status).toBe(404);
    expect((await apiRequest(ownerPage, 'GET', `/projects/${projectC.id}/members`)).body.data
      .some(member => member.user.email === invitee.email)).toBe(false);
  } finally {
    await ownerContext.close();
    await inviteeContext.close();
    await strangerContext.close();
  }
});
