import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { validateBody, validateObjectIdParam } from '../middleware/validate.js';
import { projectInvitationCreateSchema } from '../validators/domain.js';

const requesterId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const recipientId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const projectId = 'cccccccccccccccccccccccc';
const invitationId = 'dddddddddddddddddddddddd';
const organizationId = 'eeeeeeeeeeeeeeeeeeeeeeee';

const mongooseMock = { startSession: jest.fn() };
const senderMembership = { role: 'Member', status: 'active' };
const recipientMembership = { role: 'Member', status: 'active' };
const recipient = { id: recipientId, name: 'Taylor Member', email: 'taylor@example.test', status: 'active' };
const modelMocks = {
  OrganizationMembership: { findOne: jest.fn() },
  User: { findOne: jest.fn() },
  ActivityLog: { create: jest.fn() },
  Notification: { create: jest.fn() },
  Project: { findOne: jest.fn() },
  ProjectInvitation: { updateMany: jest.fn(), exists: jest.fn(), create: jest.fn(), findOne: jest.fn(), find: jest.fn() }
};
const serviceMocks = {
  legacyId: value => {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    if (typeof value.toHexString === 'function') return value.toHexString();
    if (typeof value.id === 'string') return value.id;
    if (value._id != null) return serviceMocks.legacyId(value._id);
    return String(value);
  },
  requireProject: jest.fn()
};

jest.unstable_mockModule('mongoose', () => ({ default: mongooseMock }));
jest.unstable_mockModule('../models/identity.js', () => ({
  Organization: {},
  OrganizationMembership: modelMocks.OrganizationMembership,
  User: modelMocks.User
}));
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
jest.unstable_mockModule('../models/projectInvitation.js', () => ({ ProjectInvitation: modelMocks.ProjectInvitation }));
jest.unstable_mockModule('../services/domainService.js', () => serviceMocks);

const invitations = await import('../controllers/projectInvitationController.js');

function query(value) {
  return {
    session: jest.fn().mockResolvedValue(value),
    select: jest.fn().mockReturnThis(),
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); }
  };
}

function listQuery(value) {
  return {
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); }
  };
}

function invitationRecord(status = 'pending') {
  return {
    id: invitationId,
    _id: invitationId,
    project: projectId,
    organization: organizationId,
    inviter: requesterId,
    recipient: recipientId,
    proposedRole: 'Developer',
    status,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    save: jest.fn().mockImplementation(async function save() { return this; })
  };
}

let project;
let session;
let app;

beforeEach(() => {
  jest.clearAllMocks();
  project = {
    id: projectId,
    _id: projectId,
    organization: organizationId,
    name: 'Invitation tests',
    owner: requesterId,
    members: [{ user: requesterId, role: 'Project Manager' }],
    save: jest.fn().mockResolvedValue(undefined)
  };
  session = { withTransaction: jest.fn(async operation => operation()), endSession: jest.fn() };
  mongooseMock.startSession.mockResolvedValue(session);
  serviceMocks.requireProject.mockResolvedValue({ project, membership: { role: 'Member' }, projectMember: project.members[0] });
  modelMocks.Project.findOne.mockReturnValue(query(project));
  modelMocks.User.findOne.mockReturnValue(query(recipient));
  modelMocks.OrganizationMembership.findOne.mockImplementation(({ user }) =>
    query(String(user) === recipientId ? recipientMembership : senderMembership)
  );
  modelMocks.ProjectInvitation.updateMany.mockResolvedValue({ modifiedCount: 0 });
  modelMocks.ProjectInvitation.exists.mockReturnValue(query(null));
  modelMocks.ProjectInvitation.create.mockImplementation(async ([document]) => [Object.assign(invitationRecord(), document)]);
  modelMocks.ProjectInvitation.findOne.mockReturnValue(query(invitationRecord()));
  modelMocks.ProjectInvitation.find.mockReturnValue(listQuery([invitationRecord()]));
  modelMocks.ActivityLog.create.mockResolvedValue([]);
  modelMocks.Notification.create.mockResolvedValue([]);

  app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const id = req.get('x-user-id') || requesterId;
    req.user = { id, name: id === recipientId ? recipient.name : 'Morgan Manager' };
    next();
  });
  app.post(
    '/projects/:projectId/invitations',
    validateObjectIdParam('projectId'),
    validateBody(projectInvitationCreateSchema),
    invitations.createProjectInvitation
  );
  app.get('/invitations', invitations.listRecipientInvitations);
  app.post('/invitations/:invitationId/accept', validateObjectIdParam('invitationId'), invitations.acceptProjectInvitation);
  app.post('/invitations/:invitationId/decline', validateObjectIdParam('invitationId'), invitations.declineProjectInvitation);
  app.delete('/invitations/:invitationId', validateObjectIdParam('invitationId'), invitations.cancelProjectInvitation);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ code: error.code, message: error.message }));
});

describe('project invitation endpoints', () => {
  test('recipient can see their invitation with project, inviter, role, date and status', async () => {
    const response = await request(app)
      .get('/invitations')
      .set('x-user-id', recipientId)
      .expect(200);

    expect(modelMocks.ProjectInvitation.find).toHaveBeenCalledWith({ recipient: recipientId });
    expect(response.body.data[0]).toMatchObject({
      projectId,
      inviterId: requesterId,
      role: 'Developer',
      status: 'pending'
    });
    expect(response.body.data[0].createdAt).toBeDefined();
  });

  test('creates a pending invitation and leaves project membership unchanged', async () => {
    const response = await request(app)
      .post(`/projects/${projectId}/invitations`)
      .send({ email: recipient.email, role: 'Developer' })
      .expect(202);

    expect(response.body.data).toMatchObject({ status: 'pending', role: 'Developer', recipientId });
    expect(project.members).toHaveLength(1);
    expect(modelMocks.ProjectInvitation.create).toHaveBeenCalledWith(
      [expect.objectContaining({ status: 'pending', recipient: recipientId, recipientEmail: recipient.email, proposedRole: 'Developer' })],
      { session }
    );
    expect(modelMocks.Notification.create).toHaveBeenCalledWith(
      [expect.objectContaining({ recipient: recipientId, type: 'project_invitation' })],
      { session }
    );
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
  });

  test('rejects duplicate pending invitations', async () => {
    modelMocks.ProjectInvitation.exists.mockReturnValue(query({ id: invitationId }));

    const response = await request(app)
      .post(`/projects/${projectId}/invitations`)
      .send({ email: recipient.email, role: 'Developer' })
      .expect(409);

    expect(response.body.code).toBe('INVITATION_PENDING');
    expect(modelMocks.ProjectInvitation.create).not.toHaveBeenCalled();
  });

  test('requires an active organization membership before creating a project invitation', async () => {
    modelMocks.OrganizationMembership.findOne.mockImplementation(({ user }) =>
      query(String(user) === recipientId ? null : senderMembership)
    );

    const response = await request(app)
      .post(`/projects/${projectId}/invitations`)
      .send({ email: recipient.email, role: 'Developer' })
      .expect(409);

    expect(response.body.code).toBe('ORGANIZATION_MEMBERSHIP_REQUIRED');
    expect(modelMocks.ProjectInvitation.create).not.toHaveBeenCalled();
  });

  test('rejects project invitation creation by a non-manager', async () => {
    serviceMocks.requireProject.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' }));

    await request(app)
      .post(`/projects/${projectId}/invitations`)
      .send({ email: recipient.email, role: 'Developer' })
      .expect(403);

    expect(modelMocks.ProjectInvitation.create).not.toHaveBeenCalled();
  });

  test('accepts only for the invited recipient and adds membership transactionally', async () => {
    const invitation = invitationRecord();
    modelMocks.ProjectInvitation.findOne.mockReturnValue(query(invitation));
    app.post('/invitations/:invitationId/accept', validateObjectIdParam('invitationId'), invitations.acceptProjectInvitation);

    const response = await request(app)
      .post(`/invitations/${invitationId}/accept`)
      .set('x-user-id', recipientId)
      .send({})
      .expect(200);

    expect(response.body.data.status).toBe('accepted');
    expect(project.members).toContainEqual({ user: recipientId, role: 'Developer' });
    expect(project.save).toHaveBeenCalledWith({ session });
    expect(invitation.status).toBe('accepted');
    expect(invitation.save).toHaveBeenCalledWith({ session });
  });

  test('prevents a different user from accepting an invitation', async () => {
    modelMocks.ProjectInvitation.findOne.mockReturnValue(query(null));

    const response = await request(app)
      .post(`/invitations/${invitationId}/accept`)
      .set('x-user-id', 'ffffffffffffffffffffffff')
      .send({})
      .expect(404);

    expect(response.body.code).toBe('INVITATION_NOT_FOUND');
    expect(project.members).toHaveLength(1);
  });

  test('decline changes invitation status without creating membership', async () => {
    const invitation = invitationRecord();
    modelMocks.ProjectInvitation.findOne.mockReturnValue(query(invitation));

    await request(app)
      .post(`/invitations/${invitationId}/decline`)
      .set('x-user-id', recipientId)
      .send({})
      .expect(200);

    expect(invitation.status).toBe('declined');
    expect(project.members).toHaveLength(1);
    expect(project.save).not.toHaveBeenCalled();
  });

  test('an authorized project manager can revoke and notify the recipient', async () => {
    const invitation = invitationRecord();
    modelMocks.ProjectInvitation.findOne.mockReturnValue(query(invitation));

    const response = await request(app)
      .delete(`/invitations/${invitationId}`)
      .expect(200);

    expect(response.body.data.status).toBe('cancelled');
    expect(invitation.cancelledAt).toBeInstanceOf(Date);
    expect(invitation.revokedAt).toBeInstanceOf(Date);
    expect(invitation.revokedBy).toBe(requesterId);
    expect(invitation.save).toHaveBeenCalledWith({ session });
    expect(modelMocks.Notification.create).toHaveBeenCalledWith(
      [expect.objectContaining({ recipient: recipientId, type: 'project_invitation_cancelled' })],
      { session }
    );
  });

  test('another project member cannot revoke a pending invitation', async () => {
    modelMocks.ProjectInvitation.findOne.mockReturnValue(query(invitationRecord()));

    const response = await request(app)
      .delete(`/invitations/${invitationId}`)
      .set('x-user-id', 'ffffffffffffffffffffffff')
      .expect(403);

    expect(response.body.code).toBe('FORBIDDEN');
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
  });
});
