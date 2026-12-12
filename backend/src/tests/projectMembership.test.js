import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { memberAddSchema } from '../validators/domain.js';

const mongooseMock = { startSession: jest.fn() };
const modelMocks = {
  Organization: { findById: jest.fn() },
  OrganizationMembership: { findOne: jest.fn(), create: jest.fn() },
  User: { findOne: jest.fn() },
  ActivityLog: { create: jest.fn() },
  Notification: { create: jest.fn() },
  Project: { findOne: jest.fn() }
};
const serviceMocks = {
  activeMembership: jest.fn(),
  legacyActivity: jest.fn(),
  legacyComment: jest.fn(),
  legacyFile: jest.fn(),
  legacyId: value => String(value?.id || value?._id || value || ''),
  legacyNotification: jest.fn(),
  legacyProject: jest.fn(),
  legacySprint: jest.fn(),
  legacyTask: jest.fn(),
  legacyUser: jest.fn((user, role) => ({ id: String(user.id), name: user.name, email: user.email, role })),
  recordActivity: jest.fn(),
  requireOrganization: jest.fn(),
  requireProject: jest.fn()
};

jest.unstable_mockModule('../models/identity.js', () => modelMocks);
jest.unstable_mockModule('mongoose', () => ({ default: mongooseMock }));
jest.unstable_mockModule('../models/collaboration.js', () => ({
  ActivityLog: modelMocks.ActivityLog,
  Comment: {},
  Notification: modelMocks.Notification,
  ProjectFile: {}
}));
jest.unstable_mockModule('../models/work.js', () => ({
  Project: modelMocks.Project,
  Sprint: {},
  Task: {},
  Team: {}
}));
jest.unstable_mockModule('../services/domainService.js', () => serviceMocks);

const { addProjectMember, acceptOrganizationInvitation } = await import('../controllers/workspaceController.js');

const organizationId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const projectId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const requesterId = 'cccccccccccccccccccccccc';
const targetId = 'dddddddddddddddddddddddd';
const targetUser = { id: targetId, name: 'Taylor Member', email: 'taylor@example.test', status: 'active' };

function responseHarness() {
  const res = {
    status: jest.fn(),
    json: jest.fn()
  };
  res.status.mockReturnValue(res);
  return { res, next: jest.fn() };
}

function requestHarness(email = targetUser.email, role = 'Developer') {
  return {
    params: { projectId, organizationId },
    user: { id: requesterId, name: 'Project Admin' },
    validatedBody: { email, role }
  };
}

let project;
let session;

beforeEach(() => {
  jest.clearAllMocks();
  project = {
    _id: projectId,
    id: projectId,
    organization: organizationId,
    name: 'Membership tests',
    members: [],
    save: jest.fn().mockResolvedValue(undefined),
    populate: jest.fn(async function populateMembers() {
      this.members = this.members.map(member => ({ ...member, user: targetUser }));
      return this;
    })
  };
  serviceMocks.requireProject.mockResolvedValue({ project, membership: { role: 'Admin' } });
  serviceMocks.activeMembership.mockResolvedValue({ status: 'active' });
  session = { withTransaction: jest.fn(async operation => operation()), endSession: jest.fn() };
  mongooseMock.startSession.mockResolvedValue(session);
  modelMocks.Project.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(project) });
  modelMocks.User.findOne.mockResolvedValue(targetUser);
  modelMocks.OrganizationMembership.findOne.mockResolvedValue(null);
  modelMocks.OrganizationMembership.create.mockResolvedValue({});
  modelMocks.ActivityLog.create.mockResolvedValue({});
  modelMocks.Notification.create.mockResolvedValue({});
});

afterEach(() => jest.clearAllMocks());

describe('project membership lifecycle', () => {
  test('adds an existing active organization member, persists the role, and returns the updated team', async () => {
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(project.save).toHaveBeenCalledTimes(1);
    expect(project.save).toHaveBeenCalledWith({ session });
    expect(modelMocks.Project.findOne).toHaveBeenCalledWith({
      _id: project._id,
      organization: organizationId,
      archivedAt: null
    });
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
    expect(modelMocks.ActivityLog.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'member_added', actor: requesterId })],
      { session }
    );
    expect(modelMocks.Notification.create).toHaveBeenCalledWith(
      [expect.objectContaining({ recipient: targetId, relatedProject: projectId })],
      { session }
    );
    expect(project.members).toEqual([{ user: targetUser, role: 'Developer' }]);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0]).toMatchObject({
      success: true,
      message: 'Project member added.',
      data: [{ user: { id: targetId, role: 'Developer' }, role: 'Developer' }]
    });
    expect(serviceMocks.activeMembership).toHaveBeenCalledWith(organizationId, targetId);
  });

  test('records an invitation instead of granting project access to an inactive organization user', async () => {
    serviceMocks.activeMembership.mockResolvedValue(null);
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(modelMocks.OrganizationMembership.create).toHaveBeenCalledWith({
      organization: organizationId,
      user: targetId,
      role: 'Member',
      status: 'invited',
      invitedBy: requesterId,
      joinedAt: null
    });
    expect(project.save).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(202);
    expect(res.json.mock.calls[0][0].data).toMatchObject({
      userId: targetId,
      status: 'invited',
      message: expect.stringMatching(/sign in and accept/i)
    });
  });

  test('does not create another organization invitation when one is already pending', async () => {
    serviceMocks.activeMembership.mockResolvedValue(null);
    modelMocks.OrganizationMembership.findOne.mockResolvedValue({ status: 'invited' });
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ status: 409, code: 'INVITATION_PENDING' });
    expect(modelMocks.OrganizationMembership.create).not.toHaveBeenCalled();
    expect(project.save).not.toHaveBeenCalled();
  });

  test('returns an actionable error for an email without a Karyon account', async () => {
    modelMocks.User.findOne.mockResolvedValue(null);
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness('new@example.test'), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' });
    expect(next.mock.calls[0][0].message).toMatch(/register/i);
    expect(project.save).not.toHaveBeenCalled();
  });

  test('rejects duplicate project membership without writing another member', async () => {
    project.members.push({ user: targetId, role: 'Developer' });
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ status: 409, code: 'ALREADY_MEMBER' });
    expect(project.save).not.toHaveBeenCalled();
  });

  test('reports a project that disappears between authorization and transactional write as a conflict', async () => {
    modelMocks.Project.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(null) });
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ status: 409, code: 'PROJECT_CHANGED' });
    expect(project.save).not.toHaveBeenCalled();
    expect(modelMocks.ActivityLog.create).not.toHaveBeenCalled();
    expect(modelMocks.Notification.create).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  test('rejects a requester who cannot manage the project', async () => {
    serviceMocks.requireProject.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' }));
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(modelMocks.User.findOne).not.toHaveBeenCalled();
  });

  test('rejects invalid project roles at request validation', () => {
    expect(memberAddSchema.safeParse({ email: targetUser.email, role: 'Organization Owner' }).success).toBe(false);
  });

  test('prevents a non-admin project manager from assigning project manager privileges', async () => {
    serviceMocks.requireProject.mockResolvedValue({ project, membership: { role: 'Member' } });
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(targetUser.email, 'Project Manager'), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(project.save).not.toHaveBeenCalled();
  });

  test('does not grant cross-organization users project access or let a non-admin invite them', async () => {
    serviceMocks.activeMembership.mockResolvedValue(null);
    serviceMocks.requireProject.mockResolvedValue({ project, membership: { role: 'Member' } });
    const { res, next } = responseHarness();

    await addProjectMember(requestHarness(), res, next);

    expect(serviceMocks.activeMembership).toHaveBeenCalledWith(organizationId, targetId);
    expect(next.mock.calls[0][0]).toMatchObject({ status: 403, code: 'ORGANIZATION_ADMIN_REQUIRED' });
    expect(modelMocks.OrganizationMembership.create).not.toHaveBeenCalled();
    expect(project.save).not.toHaveBeenCalled();
  });

  test('activates only the signed-in invitee when they accept an organization invitation', async () => {
    const invitedMembership = {
      status: 'invited',
      role: 'Admin',
      joinedAt: null,
      save: jest.fn().mockResolvedValue(undefined)
    };
    modelMocks.OrganizationMembership.findOne.mockResolvedValue(invitedMembership);
    modelMocks.Organization.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ name: 'Karyon Labs' }) });
    const req = { params: { organizationId }, user: { id: targetId } };
    const { res, next } = responseHarness();

    await acceptOrganizationInvitation(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(modelMocks.OrganizationMembership.findOne).toHaveBeenCalledWith({
      organization: organizationId,
      user: targetId,
      status: 'invited'
    });
    expect(invitedMembership.status).toBe('active');
    expect(invitedMembership.role).toBe('Member');
    expect(invitedMembership.joinedAt).toBeInstanceOf(Date);
    expect(invitedMembership.save).toHaveBeenCalledTimes(1);
    expect(res.json.mock.calls[0][0].data).toEqual({
      organizationId,
      organizationName: 'Karyon Labs'
    });
  });
});
