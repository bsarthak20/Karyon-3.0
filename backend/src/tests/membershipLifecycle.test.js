import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { validateBody, validateObjectIdParam } from '../middleware/validate.js';
import { organizationLeaveSchema, projectLeaveSchema } from '../validators/domain.js';

const userId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const managerId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const projectId = 'cccccccccccccccccccccccc';
const organizationId = 'dddddddddddddddddddddddd';
const organizationMock = { findById: jest.fn() };
const membershipsMock = { findOne: jest.fn(), countDocuments: jest.fn() };
const activityMock = { create: jest.fn() };
const projectMock = { findOne: jest.fn(), find: jest.fn() };
const invitationMock = { updateMany: jest.fn() };
const teamMock = { updateMany: jest.fn() };
const mongooseMock = {
  Types: { ObjectId: { isValid: value => /^[a-f\d]{24}$/i.test(String(value)) } },
  startSession: jest.fn()
};
const serviceMocks = { requireOrganization: jest.fn(), requireProject: jest.fn() };

jest.unstable_mockModule('mongoose', () => ({ default: mongooseMock }));
jest.unstable_mockModule('../models/identity.js', () => ({
  Organization: organizationMock,
  OrganizationMembership: membershipsMock
}));
jest.unstable_mockModule('../models/collaboration.js', () => ({ ActivityLog: activityMock }));
jest.unstable_mockModule('../models/work.js', () => ({ Project: projectMock, Team: teamMock }));
jest.unstable_mockModule('../models/projectInvitation.js', () => ({ ProjectInvitation: invitationMock }));
jest.unstable_mockModule('../services/domainService.js', () => serviceMocks);

const membership = await import('../controllers/membershipController.js');

function query(value) {
  return {
    session: jest.fn().mockResolvedValue(value),
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); }
  };
}

function makeProject(members = [
  { user: userId, role: 'Developer' },
  { user: managerId, role: 'Project Manager' }
]) {
  return {
    id: projectId,
    _id: projectId,
    organization: organizationId,
    owner: managerId,
    members,
    save: jest.fn().mockResolvedValue(undefined)
  };
}

function makeMembership(id, role = 'Member') {
  return { user: id, role, status: 'active', save: jest.fn().mockResolvedValue(undefined) };
}

let project;
let organization;
let memberships;
let session;
let app;

beforeEach(() => {
  jest.clearAllMocks();
  project = makeProject();
  organization = {
    id: organizationId,
    owner: managerId,
    save: jest.fn().mockResolvedValue(undefined)
  };
  memberships = new Map([
    [userId, makeMembership(userId)],
    [managerId, makeMembership(managerId, 'Member')]
  ]);
  session = { withTransaction: jest.fn(async operation => operation()), endSession: jest.fn() };
  mongooseMock.startSession.mockResolvedValue(session);
  projectMock.findOne.mockReturnValue(query(project));
  projectMock.find.mockReturnValue(query([project]));
  organizationMock.findById.mockReturnValue(query(organization));
  membershipsMock.findOne.mockImplementation(filter => query(memberships.get(String(filter.user)) || null));
  membershipsMock.countDocuments.mockReturnValue(query(1));
  serviceMocks.requireProject.mockImplementation(async (id, actorId, options) => {
    if (options?.manage && String(actorId) !== String(project.owner) &&
      !project.members.some(item => String(item.user) === String(actorId) && item.role === 'Project Manager')) {
      throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' });
    }
    return { project, membership: memberships.get(String(actorId)), projectMember: project.members.find(item => String(item.user) === String(actorId)) };
  });
  serviceMocks.requireOrganization.mockImplementation(async () => memberships.get(userId));
  activityMock.create.mockResolvedValue([]);
  invitationMock.updateMany.mockResolvedValue({ modifiedCount: 0 });
  teamMock.updateMany.mockResolvedValue({ modifiedCount: 0 });

  app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = { id: req.get('x-user-id') || userId };
    req.validatedBody = req.body;
    next();
  });
  app.post('/projects/:projectId/leave', validateObjectIdParam('projectId'), validateBody(projectLeaveSchema), membership.leaveProject);
  app.delete('/projects/:projectId/members/:userId', validateObjectIdParam('projectId'), validateObjectIdParam('userId'), membership.removeProjectMember);
  app.post('/organizations/:organizationId/leave', validateObjectIdParam('organizationId'), validateBody(organizationLeaveSchema), membership.leaveOrganization);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ code: error.code, message: error.message }));
});

describe('membership lifecycle endpoints', () => {
  test('a junior developer can leave a project while preserving its historical activity', async () => {
    const response = await request(app)
      .post(`/projects/${projectId}/leave`)
      .set('x-user-id', userId)
      .send({})
      .expect(200);

    expect(project.members.some(member => String(member.user) === userId)).toBe(false);
    expect(project.members.some(member => member.role === 'Project Manager')).toBe(true);
    expect(activityMock.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'member_left', summary: 'left the project' })],
      { session }
    );
    expect(project.save).toHaveBeenCalledWith({ session });
  });

  test('a senior project manager cannot leave without a handover', async () => {
    const response = await request(app)
      .post(`/projects/${projectId}/leave`)
      .set('x-user-id', managerId)
      .send({})
      .expect(409);

    expect(response.body.code).toBe('MANAGER_HANDOVER_REQUIRED');
    expect(response.body.message).toContain('Transfer project management responsibilities to another member before leaving.');
    expect(project.members).toHaveLength(2);
    expect(mongooseMock.startSession).not.toHaveBeenCalled();
  });

  test('a senior project manager can hand over and leave atomically', async () => {
    const response = await request(app)
      .post(`/projects/${projectId}/leave`)
      .set('x-user-id', managerId)
      .send({ managerId: userId })
      .expect(200);

    expect(response.body.success).toBe(true);
    expect(project.owner).toBe(userId);
    expect(project.members).toEqual([{ user: userId, role: 'Project Manager' }]);
    expect(project.save).toHaveBeenCalledWith({ session });
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
  });

  test('a junior developer cannot remove another project member', async () => {
    await request(app)
      .delete(`/projects/${projectId}/members/${managerId}`)
      .set('x-user-id', userId)
      .send({})
      .expect(403);

    expect(project.members).toHaveLength(2);
    expect(project.save).not.toHaveBeenCalled();
  });

  test('a senior project manager can remove a member without deleting project history', async () => {
    project.owner = managerId;
    await request(app)
      .delete(`/projects/${projectId}/members/${userId}`)
      .set('x-user-id', managerId)
      .send({})
      .expect(200);

    expect(project.members).toEqual([{ user: managerId, role: 'Project Manager' }]);
    expect(activityMock.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'member_removed' })],
      { session }
    );
    expect(project.save).toHaveBeenCalledWith({ session });
  });

  test('organization departure requires handover for every managed project', async () => {
    memberships.set(managerId, makeMembership(managerId, 'Owner'));
    organization.owner = managerId;
    project.owner = managerId;
    project.members = [{ user: managerId, role: 'Project Manager' }, { user: userId, role: 'Developer' }];
    serviceMocks.requireOrganization.mockResolvedValue(memberships.get(managerId));

    const response = await request(app)
      .post(`/organizations/${organizationId}/leave`)
      .set('x-user-id', managerId)
      .send({ ownerTransferUserId: userId })
      .expect(409);

    expect(response.body.code).toBe('PROJECT_HANDOVER_REQUIRED');
    expect(project.save).not.toHaveBeenCalled();
    expect(memberships.get(managerId).status).toBe('active');
  });

  test('a junior developer can leave the organization without deleting project history', async () => {
    const departingMember = memberships.get(userId);
    project.owner = managerId;
    project.members = [{ user: userId, role: 'Developer' }, { user: managerId, role: 'Project Manager' }];
    serviceMocks.requireOrganization.mockResolvedValue(departingMember);

    await request(app)
      .post(`/organizations/${organizationId}/leave`)
      .set('x-user-id', userId)
      .send({})
      .expect(200);

    expect(departingMember.status).toBe('removed');
    expect(project.members).toEqual([{ user: managerId, role: 'Project Manager' }]);
    expect(project.save).toHaveBeenCalledWith({ session });
    expect(teamMock.updateMany).toHaveBeenCalledWith(
      { organization: organizationId },
      { $pull: { members: userId } },
      { session }
    );
    expect(activityMock.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'member_left', summary: 'left the organization and project' })],
      { session }
    );
  });

  test('organization owner can transfer ownership and project management before leaving', async () => {
    const departingOwner = makeMembership(managerId, 'Owner');
    const nextOwner = makeMembership(userId, 'Member');
    memberships.set(managerId, departingOwner);
    memberships.set(userId, nextOwner);
    organization.owner = managerId;
    project.owner = managerId;
    project.members = [{ user: managerId, role: 'Project Manager' }, { user: userId, role: 'Developer' }];
    serviceMocks.requireOrganization.mockResolvedValue(departingOwner);

    await request(app)
      .post(`/organizations/${organizationId}/leave`)
      .set('x-user-id', managerId)
      .send({
        ownerTransferUserId: userId,
        projectTransfers: [{ projectId, managerId: userId }]
      })
      .expect(200);

    expect(organization.owner).toBe(userId);
    expect(nextOwner.role).toBe('Owner');
    expect(departingOwner.status).toBe('removed');
    expect(project.owner).toBe(userId);
    expect(project.members).toEqual([{ user: userId, role: 'Project Manager' }]);
    expect(project.save).toHaveBeenCalledWith({ session });
    expect(activityMock.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'member_left', summary: 'left the organization and project' })],
      { session }
    );
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
  });

  test('the sole organization admin cannot leave without promoting another member', async () => {
    const adminMembership = makeMembership(userId, 'Admin');
    memberships.set(userId, adminMembership);
    serviceMocks.requireOrganization.mockResolvedValue(adminMembership);
    membershipsMock.countDocuments.mockReturnValue(query(1));
    project.members = [{ user: managerId, role: 'Project Manager' }];

    const response = await request(app)
      .post(`/organizations/${organizationId}/leave`)
      .send({})
      .expect(409);

    expect(response.body.code).toBe('LAST_ADMIN_CANNOT_LEAVE');
    expect(adminMembership.status).toBe('active');
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
  });
});
