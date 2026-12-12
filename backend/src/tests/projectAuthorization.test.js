import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import mongoose from 'mongoose';

const identityMocks = {
  OrganizationMembership: { findOne: jest.fn() }
};
const workMocks = {
  Project: { findById: jest.fn() },
  Task: {}
};

jest.unstable_mockModule('../models/identity.js', () => identityMocks);
jest.unstable_mockModule('../models/work.js', () => workMocks);
jest.unstable_mockModule('../models/collaboration.js', () => ({
  ActivityLog: {},
  Notification: {}
}));

const { requireProject } = await import('../services/domainService.js');

describe('project authorization and resolution', () => {
  let projectId;
  let organizationId;
  let ownerId;
  let requesterId;
  let project;

  beforeEach(() => {
    jest.clearAllMocks();
    projectId = new mongoose.Types.ObjectId();
    organizationId = new mongoose.Types.ObjectId();
    ownerId = new mongoose.Types.ObjectId();
    requesterId = new mongoose.Types.ObjectId();
    project = {
      _id: projectId,
      organization: organizationId,
      owner: ownerId,
      visibility: 'Team',
      archivedAt: null,
      members: []
    };
    workMocks.Project.findById.mockResolvedValue(project);
    identityMocks.OrganizationMembership.findOne.mockResolvedValue({
      organization: organizationId,
      user: requesterId,
      role: 'Owner',
      status: 'active'
    });
  });

  test('validates the Mongo ObjectId before querying', async () => {
    await expect(requireProject('not-an-object-id', requesterId, { manage: true }))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_ID' });
    expect(workMocks.Project.findById).not.toHaveBeenCalled();
  });

  test('reports a valid but nonexistent project as not found', async () => {
    workMocks.Project.findById.mockResolvedValue(null);

    await expect(requireProject(projectId, requesterId, { manage: true }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(identityMocks.OrganizationMembership.findOne).not.toHaveBeenCalled();
  });

  test('allows an active organization owner to manage a team project they do not own or belong to', async () => {
    const result = await requireProject(projectId, requesterId, { write: true, manage: true });

    expect(workMocks.Project.findById).toHaveBeenCalledWith(projectId);
    expect(identityMocks.OrganizationMembership.findOne).toHaveBeenCalledWith({
      organization: organizationId,
      user: requesterId,
      status: 'active'
    });
    expect(result).toMatchObject({
      project,
      membership: { role: 'Owner' },
      projectMember: undefined
    });
  });

  test('rejects an active organization member who is not authorized to manage the project', async () => {
    identityMocks.OrganizationMembership.findOne.mockResolvedValue({
      organization: organizationId,
      user: requesterId,
      role: 'Member',
      status: 'active'
    });

    await expect(requireProject(projectId, requesterId, { manage: true }))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  test('does not disclose a project to a requester without active membership in its organization', async () => {
    identityMocks.OrganizationMembership.findOne.mockResolvedValue(null);

    await expect(requireProject(projectId, requesterId, { manage: true }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  test('continues to permit a project manager who is an active project member', async () => {
    identityMocks.OrganizationMembership.findOne.mockResolvedValue({
      organization: organizationId,
      user: requesterId,
      role: 'Member',
      status: 'active'
    });
    project.members.push({ user: requesterId, role: 'Project Manager' });

    const result = await requireProject(projectId, requesterId, { write: true, manage: true });

    expect(result.projectMember).toEqual({ user: requesterId, role: 'Project Manager' });
  });
});
