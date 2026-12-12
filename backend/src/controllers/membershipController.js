import mongoose from 'mongoose';
import { Organization, OrganizationMembership } from '../models/identity.js';
import { ActivityLog } from '../models/collaboration.js';
import { Project, Team } from '../models/work.js';
import { ProjectInvitation } from '../models/projectInvitation.js';
import { AppError, asyncHandler, success } from '../utils/errors.js';
import { requireOrganization, requireProject } from '../services/domainService.js';

const isSeniorProjectManager = (project, projectMember, organizationMembership, userId) =>
  String(project.owner) === String(userId) ||
  projectMember?.role === 'Project Manager' ||
  ['Owner', 'Admin'].includes(organizationMembership?.role);

const sessionTransaction = async operation => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await operation(session); });
    return result;
  } finally {
    await session.endSession();
  }
};

async function authorizeProjectManager(project, userId, session) {
  const membership = await OrganizationMembership.findOne({
    organization: project.organization,
    user: userId,
    status: 'active'
  }).session(session);
  if (!membership || membership.role === 'Viewer') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to manage this project.');
  }
  const projectMember = project.members.find(member => String(member.user) === String(userId));
  if (!isSeniorProjectManager(project, projectMember, membership, userId)) {
    throw new AppError(403, 'FORBIDDEN', 'Only project managers and organization owners or admins can manage project membership.');
  }
  return { membership, projectMember };
}

async function resolveManager(project, managerId, leavingUserId, session) {
  if (!managerId || String(managerId) === String(leavingUserId)) {
    throw new AppError(400, 'MANAGER_REQUIRED', 'Select another eligible project member to take over project management.');
  }
  const member = project.members.find(item => String(item.user) === String(managerId));
  const organizationMembership = await OrganizationMembership.findOne({
    organization: project.organization,
    user: managerId,
    status: 'active'
  }).session(session);
  if (!member || member.role === 'Viewer' || !organizationMembership || organizationMembership.role === 'Viewer') {
    throw new AppError(400, 'INVALID_MANAGER', 'The selected manager must be an eligible active member of this project and organization.');
  }
  member.role = 'Project Manager';
  return member;
}

async function recordMembershipActivity(project, actor, action, summary, session) {
  await ActivityLog.create([{
    organization: project.organization,
    project: project.id,
    actor,
    action,
    entityType: 'project',
    entityId: project.id,
    summary
  }], { session });
}

async function updatePendingInvitationsForDeparture({ projectId, userId, organizationId, session }) {
  const now = new Date();
  const scope = organizationId ? { organization: organizationId } : { project: projectId };
  await ProjectInvitation.updateMany(
    { ...scope, inviter: userId, status: 'pending' },
    { $set: { status: 'cancelled', respondedAt: now, cancelledAt: now } },
    { session }
  );
  await ProjectInvitation.updateMany(
    { ...scope, recipient: userId, status: 'pending' },
    { $set: { status: 'expired', respondedAt: now } },
    { session }
  );
}

export const transferProjectManager = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id, { manage: true, write: true });
  const updated = await sessionTransaction(async session => {
    const currentProject = await Project.findOne({
      _id: project.id,
      organization: project.organization,
      archivedAt: null
    }).session(session);
    if (!currentProject) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
    await authorizeProjectManager(currentProject, req.user.id, session);
    const manager = await resolveManager(currentProject, req.validatedBody.managerId, req.user.id, session);
    const currentMember = currentProject.members.find(item => String(item.user) === String(req.user.id));
    if (currentMember?.role === 'Project Manager') currentMember.role = 'Developer';
    if (String(currentProject.owner) === String(req.user.id)) currentProject.owner = manager.user;
    await currentProject.save({ session });
    await recordMembershipActivity(currentProject, req.user.id, 'manager_transferred', 'transferred project management responsibilities', session);
    return currentProject;
  });
  success(res, { projectId: String(updated.id), managerId: String(req.validatedBody.managerId) }, 'Project management transferred.');
});

export const removeProjectMember = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id, { manage: true, write: true });
  const userId = req.params.userId;
  if (!mongoose.Types.ObjectId.isValid(userId)) throw new AppError(400, 'INVALID_ID', 'Invalid userId.');
  await sessionTransaction(async session => {
    const currentProject = await Project.findOne({
      _id: project.id,
      organization: project.organization,
      archivedAt: null
    }).session(session);
    if (!currentProject) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
    await authorizeProjectManager(currentProject, req.user.id, session);
    const target = currentProject.members.find(member => String(member.user) === String(userId));
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Project member not found.');
    if (String(currentProject.owner) === String(userId)) {
      throw new AppError(409, 'OWNER_CANNOT_BE_REMOVED', 'Transfer project management responsibilities before removing the project owner.');
    }
    if (target.role === 'Project Manager' &&
      !currentProject.members.some(member => String(member.user) !== String(userId) && member.role === 'Project Manager') &&
      String(currentProject.owner) !== String(userId)) {
      throw new AppError(409, 'MANAGER_HANDOVER_REQUIRED', 'Transfer project management responsibilities before removing the last Project Manager.');
    }
    currentProject.members = currentProject.members.filter(member => String(member.user) !== String(userId));
    await currentProject.save({ session });
    await updatePendingInvitationsForDeparture({ projectId: currentProject.id, userId, session });
    await recordMembershipActivity(currentProject, req.user.id, 'member_removed', 'removed a member from the project', session);
  });
  success(res, null, 'Project member removed.');
});

export const leaveProject = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id, { write: true });
  const currentMember = project.members.find(member => String(member.user) === String(req.user.id));
  if (!currentMember) throw new AppError(404, 'NOT_PROJECT_MEMBER', 'You are not a member of this project.');
  const needsHandover = String(project.owner) === String(req.user.id) || currentMember.role === 'Project Manager';
  if (needsHandover && !req.validatedBody.managerId) {
    throw new AppError(
      409,
      'MANAGER_HANDOVER_REQUIRED',
      'You cannot leave this project while you are its Senior Project Manager. Transfer project management responsibilities to another member before leaving.'
    );
  }
  if (!needsHandover && req.validatedBody.managerId) {
    throw new AppError(400, 'UNEXPECTED_MANAGER', 'A handover is only required when leaving as a project manager.');
  }

  await sessionTransaction(async session => {
    const currentProject = await Project.findOne({
      _id: project.id,
      organization: project.organization,
      archivedAt: null
    }).session(session);
    if (!currentProject) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
    const member = currentProject.members.find(item => String(item.user) === String(req.user.id));
    if (!member) throw new AppError(404, 'NOT_PROJECT_MEMBER', 'You are not a member of this project.');
    const mustTransfer = String(currentProject.owner) === String(req.user.id) || member.role === 'Project Manager';
    if (mustTransfer) {
      const manager = await resolveManager(currentProject, req.validatedBody.managerId, req.user.id, session);
      if (String(currentProject.owner) === String(req.user.id)) currentProject.owner = manager.user;
    }
    currentProject.members = currentProject.members.filter(item => String(item.user) !== String(req.user.id));
    if (!currentProject.members.some(item => item.role === 'Project Manager') &&
      String(currentProject.owner) !== String(req.user.id)) {
      throw new AppError(409, 'MANAGER_HANDOVER_REQUIRED', 'The project must retain a Senior Project Manager.');
    }
    await currentProject.save({ session });
    await updatePendingInvitationsForDeparture({ projectId: currentProject.id, userId: req.user.id, session });
    await recordMembershipActivity(currentProject, req.user.id, 'member_left', 'left the project', session);
  });
  success(res, null, 'You left the project.');
});

export const transferOrganizationOwnership = asyncHandler(async (req, res) => {
  await requireOrganization(req.params.organizationId, req.user.id);
  const { userId } = req.validatedBody;
  if (String(userId) === String(req.user.id)) throw new AppError(400, 'INVALID_OWNER', 'Choose another active organization member.');
  await sessionTransaction(async session => {
    const organization = await Organization.findById(req.params.organizationId).session(session);
    if (!organization || String(organization.owner) !== String(req.user.id)) {
      throw new AppError(403, 'FORBIDDEN', 'Only the current organization owner can transfer ownership.');
    }
    const currentOwnerMembership = await OrganizationMembership.findOne({
      organization: organization.id, user: req.user.id, role: 'Owner', status: 'active'
    }).session(session);
    const target = await OrganizationMembership.findOne({
      organization: organization.id, user: userId, status: 'active'
    }).session(session);
    if (!currentOwnerMembership || !target) throw new AppError(400, 'INVALID_OWNER', 'The new owner must be an active organization member.');
    organization.owner = userId;
    currentOwnerMembership.role = 'Admin';
    target.role = 'Owner';
    await Promise.all([organization.save({ session }), currentOwnerMembership.save({ session }), target.save({ session })]);
  });
  success(res, { ownerId: String(userId) }, 'Organization ownership transferred.');
});

export const leaveOrganization = asyncHandler(async (req, res) => {
  await requireOrganization(req.params.organizationId, req.user.id);
  const { ownerTransferUserId, adminTransferUserId, projectTransfers } = req.validatedBody;

  await sessionTransaction(async session => {
    const organization = await Organization.findById(req.params.organizationId).session(session);
    const membership = await OrganizationMembership.findOne({
      organization: req.params.organizationId,
      user: req.user.id,
      status: 'active'
    }).session(session);
    if (!organization || !membership) throw new AppError(404, 'NOT_FOUND', 'Organization membership not found.');

    if (membership.role === 'Owner') {
      if (!ownerTransferUserId || String(organization.owner) !== String(req.user.id)) {
        throw new AppError(409, 'OWNER_CANNOT_LEAVE', 'Transfer organization ownership before leaving.');
      }
      const newOwner = await OrganizationMembership.findOne({
        organization: organization.id, user: ownerTransferUserId, status: 'active'
      }).session(session);
      if (!newOwner || String(newOwner.user) === String(req.user.id)) {
        throw new AppError(400, 'INVALID_OWNER', 'The new owner must be another active organization member.');
      }
      organization.owner = newOwner.user;
      newOwner.role = 'Owner';
      await Promise.all([organization.save({ session }), newOwner.save({ session })]);
    } else if (membership.role === 'Admin') {
      const adminCount = await OrganizationMembership.countDocuments({
        organization: organization.id, role: 'Admin', status: 'active'
      }).session(session);
      if (adminCount === 1) {
        if (!adminTransferUserId || String(adminTransferUserId) === String(req.user.id)) {
          throw new AppError(409, 'LAST_ADMIN_CANNOT_LEAVE', 'Promote another active organization member to Admin before leaving.');
        }
        const newAdmin = await OrganizationMembership.findOne({
          organization: organization.id, user: adminTransferUserId, status: 'active'
        }).session(session);
        if (!newAdmin || newAdmin.role === 'Owner') {
          throw new AppError(400, 'INVALID_ADMIN', 'The new administrator must be another active non-owner organization member.');
        }
        newAdmin.role = 'Admin';
        await newAdmin.save({ session });
      }
    }

    const projects = await Project.find({ organization: organization.id }).session(session);
    const managedProjects = projects.filter(project =>
      String(project.owner) === String(req.user.id) ||
      project.members.some(member => String(member.user) === String(req.user.id) && member.role === 'Project Manager')
    );
    const transferByProject = new Map(projectTransfers.map(item => [String(item.projectId), item.managerId]));
    if (transferByProject.size !== projectTransfers.length || managedProjects.length !== transferByProject.size ||
      managedProjects.some(project => !transferByProject.has(String(project.id)))) {
      throw new AppError(409, 'PROJECT_HANDOVER_REQUIRED', 'Transfer project management responsibilities for every project you manage before leaving the organization.');
    }

    for (const project of projects) {
      const member = project.members.find(item => String(item.user) === String(req.user.id));
      const managerId = transferByProject.get(String(project.id));
      if (managerId) {
        const manager = await resolveManager(project, managerId, req.user.id, session);
        if (String(project.owner) === String(req.user.id)) project.owner = manager.user;
      }
      if (member || String(project.owner) !== String(req.user.id)) {
        project.members = project.members.filter(item => String(item.user) !== String(req.user.id));
      }
      if (managerId || member) {
        await project.save({ session });
        await recordMembershipActivity(project, req.user.id, 'member_left', 'left the organization and project', session);
      }
    }

    await Team.updateMany(
      { organization: organization.id },
      { $pull: { members: req.user.id } },
      { session }
    );
    await updatePendingInvitationsForDeparture({ organizationId: organization.id, userId: req.user.id, session });
    membership.status = 'removed';
    await membership.save({ session });
  });
  success(res, { organizationId: String(req.params.organizationId) }, 'You left the organization.');
});
