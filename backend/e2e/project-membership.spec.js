import { expect, test } from '@playwright/test';
import { createProject, registerAccount, uniqueEmail } from './helpers.js';

async function postProjectMember(page, projectId, email, role = 'Developer') {
  return page.evaluate(async ({ projectId, email, role }) => {
    const cookie = document.cookie.split('; ').find(item => item.startsWith('karyon_csrf='));
    const csrf = cookie ? decodeURIComponent(cookie.slice('karyon_csrf='.length)) : '';
    const projectPath = projectId ? `${encodeURIComponent(projectId)}` : '';
    const response = await fetch(`/api/v1/projects/${projectPath}/members`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ email, role })
    });
    return { status: response.status, body: await response.json() };
  }, { projectId, email, role });
}

test('organization invite must be accepted before project access and membership is granted', async ({ browser }) => {
  const ownerContext = await browser.newContext();
  const inviteeContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const inviteePage = await inviteeContext.newPage();
  const inviteeEmail = uniqueEmail();

  try {
    await registerAccount(ownerPage, {
      name: 'QA Project Owner',
      organization: `Owner Org ${Date.now()}`
    });
    const timestamp = Date.now();
    const otherProjectName = `Other QA Project ${timestamp}`;
    const projectName = `Invite QA Project ${timestamp}`;
    await createProject(ownerPage, otherProjectName);
    const otherProjectId = await ownerPage.evaluate(name => DB.getProjects().find(project => project.name === name).id, otherProjectName);
    await createProject(ownerPage, projectName);
    const projectIdentity = await ownerPage.evaluate(name => {
      const project = DB.getProjects().find(item => item.name === name);
      return { id: project.id, organizationId: project.orgId };
    }, projectName);
    const projectId = projectIdentity.id;
    expect(projectId).toMatch(/^[a-f\d]{24}$/i);
    expect(otherProjectId).not.toBe(projectId);
    const ownerOrganizationId = await ownerPage.evaluate(() => DB.getOrgs()[0].id);
    expect(projectIdentity.organizationId).toBe(ownerOrganizationId);

    await registerAccount(inviteePage, {
      name: 'QA Invitee',
      email: inviteeEmail,
      organization: `Invitee Org ${Date.now()}`
    });
    const otherOrgProjectName = `Invitee Private Project ${timestamp}`;
    await createProject(inviteePage, otherOrgProjectName);
    const otherOrgProjectId = await inviteePage.evaluate(name => DB.getProjects().find(project => project.name === name).id, otherOrgProjectName);

    const missingProject = await postProjectMember(ownerPage, '', inviteeEmail);
    expect(missingProject).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
    const invalidProject = await postProjectMember(ownerPage, 'not-an-object-id', inviteeEmail);
    expect(invalidProject).toMatchObject({ status: 400, body: { error: { code: 'INVALID_ID' } } });
    const nonexistentProject = await postProjectMember(ownerPage, '000000000000000000000000', inviteeEmail);
    expect(nonexistentProject).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
    const crossOrganizationProject = await postProjectMember(ownerPage, otherOrgProjectId, inviteeEmail);
    expect(crossOrganizationProject).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });

    const deniedBeforeInvitation = await postProjectMember(inviteePage, projectId, inviteeEmail);
    expect(deniedBeforeInvitation).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });

    await ownerPage.locator('#sidebar-project-list a').filter({ hasText: otherProjectName }).click();
    await ownerPage.locator('#sidebar-project-list a').filter({ hasText: projectName }).click();
    await ownerPage.locator('#pd-manage-team-btn').click();
    await ownerPage.locator('#team-add-email').fill(inviteeEmail);
    await ownerPage.locator('#team-add-role').selectOption('Developer');
    const pendingRequestPromise = ownerPage.waitForRequest(request =>
      request.method() === 'POST' && request.url().endsWith(`/api/v1/projects/${projectId}/members`)
    );
    const pendingResponsePromise = ownerPage.waitForResponse(response =>
      response.request().method() === 'POST' && response.url().endsWith(`/api/v1/projects/${projectId}/members`)
    );
    await ownerPage.locator('#team-add-btn').click();
    const pendingRequest = await pendingRequestPromise;
    const pendingResponse = await pendingResponsePromise;
    expect(JSON.parse(pendingRequest.postData())).toEqual({ email: inviteeEmail, role: 'Developer' });
    expect(pendingResponse.status()).toBe(202);
    await expect(ownerPage.locator('#team-add-error')).toContainText('must sign in and accept');
    await expect(ownerPage.locator('#team-current-list')).not.toContainText(inviteeEmail);

    await inviteePage.reload();
    await expect(inviteePage.locator('#organization-invitations')).toBeVisible();
    await inviteePage.locator('[data-accept-organization]').click();
    await expect(inviteePage.locator('#organization-invitations')).toBeHidden();
    const acceptedMembership = await inviteePage.evaluate(async organizationId => {
      const response = await fetch(`/api/v1/organizations/${organizationId}/members`, { credentials: 'include' });
      return { status: response.status, members: (await response.json()).data };
    }, ownerOrganizationId);
    expect(acceptedMembership.status).toBe(200);
    expect(acceptedMembership.members).toContainEqual(expect.objectContaining({
      user: expect.objectContaining({ email: inviteeEmail }),
      role: 'Member',
      status: 'active'
    }));

    const ownerEmail = await ownerPage.evaluate(() => DB.currentUser().email);
    const deniedUntilProjectAdd = await postProjectMember(inviteePage, projectId, ownerEmail);
    expect(deniedUntilProjectAdd).toMatchObject({ status: 403, body: { error: { code: 'FORBIDDEN' } } });

    const addRequestPromise = ownerPage.waitForRequest(request =>
      request.method() === 'POST' && request.url().endsWith(`/api/v1/projects/${projectId}/members`)
    );
    const addResponsePromise = ownerPage.waitForResponse(response =>
      response.request().method() === 'POST' && response.url().endsWith(`/api/v1/projects/${projectId}/members`)
    );
    await ownerPage.locator('#team-add-btn').click();
    const addRequest = await addRequestPromise;
    const addResponse = await addResponsePromise;
    expect(JSON.parse(addRequest.postData())).toEqual({ email: inviteeEmail, role: 'Developer' });
    expect(addResponse.status()).toBe(201);
    const addedMembers = (await addResponse.json()).data;
    expect(addedMembers).toContainEqual(expect.objectContaining({
      user: expect.objectContaining({ email: inviteeEmail }),
      role: 'Developer'
    }));
    await expect(ownerPage.locator('#team-current-list')).toContainText(inviteeEmail);

    const targetProjectMembers = await postProjectMember(ownerPage, projectId, inviteeEmail);
    expect(targetProjectMembers).toMatchObject({ status: 409, body: { error: { code: 'ALREADY_MEMBER' } } });

    await ownerPage.reload();
    await expect(ownerPage.locator('#sidebar-project-list')).toContainText(projectName);
    await ownerPage.locator('#sidebar-project-list a').filter({ hasText: projectName }).click();
    await ownerPage.locator('#pd-manage-team-btn').click();
    await expect(ownerPage.locator('#team-current-list')).toContainText(inviteeEmail);

    const unchangedOtherProject = await ownerPage.evaluate(async otherProjectId => {
      const response = await fetch(`/api/v1/projects/${otherProjectId}/members`, { credentials: 'include' });
      return { status: response.status, members: (await response.json()).data };
    }, otherProjectId);
    expect(unchangedOtherProject.status).toBe(200);
    expect(unchangedOtherProject.members.some(member => member.user.email === inviteeEmail)).toBe(false);
    const persistedMembership = await ownerPage.evaluate(async projectId => {
      const response = await fetch(`/api/v1/projects/${projectId}/members`, { credentials: 'include' });
      return { status: response.status, members: (await response.json()).data };
    }, projectId);
    expect(persistedMembership.status).toBe(200);
    expect(persistedMembership.members).toContainEqual(expect.objectContaining({
      user: expect.objectContaining({ email: inviteeEmail }),
      role: 'Developer'
    }));

    await inviteePage.reload();
    await expect(inviteePage.locator('#sidebar-project-list')).toContainText(projectName);
    await inviteePage.locator('#sidebar-project-list a').filter({ hasText: projectName }).click();
    await ownerPage.reload();
    await ownerPage.locator('#sidebar-project-list a').filter({ hasText: projectName }).click();
    await ownerPage.locator('#pd-manage-team-btn').click();
    await ownerPage.locator('#team-add-email').fill(inviteeEmail);
    await ownerPage.locator('#team-add-btn').click();
    await expect(ownerPage.locator('#team-add-error')).toContainText('already on this project');
  } finally {
    await ownerContext.close();
    await inviteeContext.close();
  }
});
