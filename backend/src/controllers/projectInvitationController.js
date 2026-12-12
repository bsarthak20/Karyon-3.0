import mongoose from 'mongoose';
import { OrganizationMembership, User } from '../models/identity.js';
import { ActivityLog, Notification } from '../models/collaboration.js';
import { Project } from '../models/work.js';
import { ProjectInvitation } from '../models/projectInvitation.js';
import { AppError, asyncHandler, success } from '../utils/errors.js';
import { legacyId, requireProject } from '../services/domainService.js';

const INVITATION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

function isProjectManager(project, projectMember, organizationMembership, userId) {
  return String(project.owner) === String(userId) ||
    ['Owner', 'Admin'].includes(organizationMembership?.role) ||
    projectMember?.role === 'Project Manager';
}

function serializeInvitation(invitation) {
  const project = invitation.project;
  const inviter = invitation.inviter;
  const recipient = invitation.recipient;
  return {
    id: legacyId(invitation),
    projectId: legacyId(project || invitation.project),
    projectName: project?.name || '',
    projectDescription: project?.description || '',
    organizationId: legacyId(invitation.organization),
    inviterId: legacyId(inviter || invitation.inviter),
    inviterName: inviter?.name || '',
    recipientId: legacyId(recipient || invitation.recipient),
    recipientName: recipient?.name || '',
    recipientEmail: recipient?.email || invitation.recipientEmail || '',
    role: invitation.proposedRole,
    status: invitation.status,
    createdAt: invitation.createdAt,
    expiresAt: invitation.expiresAt,
    respondedAt: invitation.respondedAt,
    cancelledAt: invitation.cancelledAt,
    revokedAt: invitation.revokedAt,
    revokedBy: legacyId(invitation.revokedBy)
  };
}

async function expireInvitations(filter) {
  const now = new Date();
  await ProjectInvitation.updateMany(
    { ...filter, status: 'pending', expiresAt: { $lte: now } },
    { $set: { status: 'expired', respondedAt: now } }
  );
}

export const listRecipientInvitations = asyncHandler(async (req, res) => {
  await expireInvitations({ recipient: req.user.id });
  const invitations = await ProjectInvitation.find({ recipient: req.user.id })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('project', 'name description')
    .populate('inviter', 'name email');
  success(res, invitations.map(serializeInvitation));
});

export const listProjectInvitations = asyncHandler(async (req, res) => {
  await requireProject(req.params.projectId, req.user.id, { manage: true });
  await expireInvitations({ project: req.params.projectId });
  const invitations = await ProjectInvitation.find({ project: req.params.projectId })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('project', 'name description')
    .populate('inviter', 'name email')
    .populate('recipient', 'name email');
  success(res, invitations.map(serializeInvitation));
});

export const createProjectInvitation = asyncHandler(async (req, res) => {
  const { project, membership, projectMember } = await requireProject(
    req.params.projectId, req.user.id, { manage: true, write: true }
  );
  const { email, role } = req.validatedBody;
  const recipient = await User.findOne({ email: email.toLowerCase(), status: 'active' }).select('name email status');
  if (!recipient) throw new AppError(404, 'USER_NOT_FOUND', 'No active Kāryon account uses that email.');
  if (String(recipient.id) === String(req.user.id)) {
    throw new AppError(400, 'SELF_INVITATION', 'You are already a member of this project.');
  }
  if (role === 'Project Manager' && !['Owner', 'Admin'].includes(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can invite a Project Manager.');
  }
  const recipientMembership = await OrganizationMembership.findOne({
    organization: project.organization,
    user: recipient.id,
    status: 'active'
  });
  if (!recipientMembership) {
    throw new AppError(409, 'ORGANIZATION_MEMBERSHIP_REQUIRED', 'The recipient must first accept an organization invitation before receiving a project invitation.');
  }
  if (project.members.some(member => String(member.user) === String(recipient.id))) {
    throw new AppError(409, 'ALREADY_MEMBER', 'That person is already a project member.');
  }

  const now = new Date();
  await expireInvitations({ project: project.id, recipient: recipient.id });
  if (await ProjectInvitation.exists({ project: project.id, recipient: recipient.id, status: 'pending' })) {
    throw new AppError(409, 'INVITATION_PENDING', 'A pending invitation already exists for this person.');
  }

  const session = await mongoose.startSession();
  let invitation;
  try {
    await session.withTransaction(async () => {
      const currentProject = await Project.findOne({
        _id: project.id,
        organization: project.organization,
        archivedAt: null
      }).session(session);
      if (!currentProject) throw new AppError(409, 'PROJECT_CHANGED', 'The project is no longer available.');
      const currentOrganizationMembership = await OrganizationMembership.findOne({
        organization: currentProject.organization,
        user: req.user.id,
        status: 'active'
      }).session(session);
      const currentProjectMember = currentProject.members.find(item => String(item.user) === String(req.user.id));
      if (!isProjectManager(currentProject, currentProjectMember, currentOrganizationMembership, req.user.id)) {
        throw new AppError(403, 'FORBIDDEN', 'Only project managers and organization owners or admins can invite members.');
      }
      const activeRecipientMembership = await OrganizationMembership.findOne({
        organization: currentProject.organization,
        user: recipient.id,
        status: 'active'
      }).session(session);
      if (!activeRecipientMembership) {
        throw new AppError(409, 'ORGANIZATION_MEMBERSHIP_REQUIRED', 'The recipient must first accept an organization invitation before receiving a project invitation.');
      }
      if (currentProject.members.some(item => String(item.user) === String(recipient.id))) {
        throw new AppError(409, 'ALREADY_MEMBER', 'That person is already a project member.');
      }
      if (await ProjectInvitation.exists({ project: currentProject.id, recipient: recipient.id, status: 'pending' }).session(session)) {
        throw new AppError(409, 'INVITATION_PENDING', 'A pending invitation already exists for this person.');
      }
      [invitation] = await ProjectInvitation.create([{
        project: currentProject.id,
        organization: currentProject.organization,
        inviter: req.user.id,
        recipient: recipient.id,
        recipientEmail: recipient.email,
        proposedRole: role,
        status: 'pending',
        expiresAt: new Date(now.getTime() + INVITATION_LIFETIME_MS)
      }], { session });
      await Notification.create([{
        recipient: recipient.id,
        organization: currentProject.organization,
        type: 'project_invitation',
        title: 'Project invitation',
        message: `${req.user.name} invited you to join "${currentProject.name}" as ${role}.`,
        relatedProject: currentProject.id,
        actor: req.user.id
      }], { session });
      await ActivityLog.create([{
        organization: currentProject.organization,
        project: currentProject.id,
        actor: req.user.id,
        action: 'invitation_sent',
        entityType: 'project_invitation',
        entityId: invitation.id,
        summary: `invited ${recipient.name} as ${role}`
      }], { session });
    });
  } catch (error) {
    if (error?.code === 11000) throw new AppError(409, 'INVITATION_PENDING', 'A pending invitation already exists for this person.');
    throw error;
  } finally {
    await session.endSession();
  }
  success(res, {
    ...serializeInvitation(invitation),
    projectName: project.name,
    projectDescription: project.description || '',
    inviterId: String(req.user.id),
    inviterName: req.user.name,
    recipientId: String(recipient.id),
    recipientName: recipient.name,
    recipientEmail: recipient.email
  }, 'Project invitation sent.', 202);
});

async function respondToInvitation(req, res, status) {
  const invitation = await ProjectInvitation.findOne({
    _id: req.params.invitationId,
    recipient: req.user.id,
    status: 'pending'
  });
  if (!invitation) throw new AppError(404, 'INVITATION_NOT_FOUND', 'No pending invitation was found for this account.');
  if (invitation.expiresAt <= new Date()) {
    await ProjectInvitation.updateOne(
      { _id: invitation.id, recipient: req.user.id, status: 'pending' },
      { $set: { status: 'expired', respondedAt: new Date() } }
    );
    throw new AppError(410, 'INVITATION_EXPIRED', 'This project invitation has expired.');
  }

  const session = await mongoose.startSession();
  let response;
  try {
    await session.withTransaction(async () => {
      const current = await ProjectInvitation.findOne({
        _id: invitation.id,
        recipient: req.user.id,
        status: 'pending',
        expiresAt: { $gt: new Date() }
      }).session(session);
      if (!current) throw new AppError(409, 'INVITATION_CHANGED', 'This invitation is no longer pending.');
      current.status = status;
      current.respondedAt = new Date();

      if (status === 'accepted') {
        const [project, organizationMembership] = await Promise.all([
          Project.findOne({ _id: current.project, organization: current.organization, archivedAt: null }).session(session),
          OrganizationMembership.findOne({
            organization: current.organization,
            user: req.user.id,
            status: 'active'
          }).session(session)
        ]);
        if (!organizationMembership) throw new AppError(403, 'ORGANIZATION_MEMBERSHIP_REQUIRED', 'You must be an active organization member to accept this project invitation.');
        if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'The project is no longer available.');
        if (project.members.some(member => String(member.user) === String(req.user.id))) {
          throw new AppError(409, 'ALREADY_MEMBER', 'You are already a member of this project.');
        }
        project.members.push({ user: req.user.id, role: current.proposedRole });
        await project.save({ session });
        await ActivityLog.create([{
          organization: current.organization,
          project: current.project,
          actor: req.user.id,
          action: 'invitation_accepted',
          entityType: 'project_invitation',
          entityId: current.id,
          summary: 'accepted a project invitation'
        }], { session });
        await Notification.create([{
          recipient: current.inviter,
          organization: current.organization,
          type: 'project_invitation_accepted',
          title: 'Project invitation accepted',
          message: `${req.user.name} accepted the invitation to "${project.name}".`,
          relatedProject: project.id,
          actor: req.user.id
        }], { session });
      } else {
        await ActivityLog.create([{
          organization: current.organization,
          project: current.project,
          actor: req.user.id,
          action: 'invitation_declined',
          entityType: 'project_invitation',
          entityId: current.id,
          summary: 'declined a project invitation'
        }], { session });
        await Notification.create([{
          recipient: current.inviter,
          organization: current.organization,
          type: 'project_invitation_declined',
          title: 'Project invitation declined',
          message: `${req.user.name} declined a project invitation.`,
          relatedProject: current.project,
          actor: req.user.id
        }], { session });
      }
      await current.save({ session });
      response = current;
    });
  } finally {
    await session.endSession();
  }
  success(res, serializeInvitation(response), status === 'accepted' ? 'Project invitation accepted.' : 'Project invitation declined.');
}

export const acceptProjectInvitation = asyncHandler(async (req, res) => {
  await respondToInvitation(req, res, 'accepted');
});

export const declineProjectInvitation = asyncHandler(async (req, res) => {
  await respondToInvitation(req, res, 'declined');
});

export const cancelProjectInvitation = asyncHandler(async (req, res) => {
  const invitation = await ProjectInvitation.findOne({
    _id: req.params.invitationId,
    status: 'pending'
  });
  if (!invitation) throw new AppError(404, 'INVITATION_NOT_FOUND', 'No pending project invitation was found.');

  const session = await mongoose.startSession();
  let cancelled;
  try {
    await session.withTransaction(async () => {
      cancelled = await ProjectInvitation.findOne({
        _id: invitation.id,
        status: 'pending',
        expiresAt: { $gt: new Date() }
      }).session(session);
      if (!cancelled) throw new AppError(409, 'INVITATION_CHANGED', 'This invitation is no longer pending.');
      const project = await Project.findOne({
        _id: cancelled.project,
        organization: cancelled.organization,
        archivedAt: null
      }).session(session);
      if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'The project is no longer available.');
      const membership = await OrganizationMembership.findOne({
        organization: project.organization,
        user: req.user.id,
        status: 'active'
      }).session(session);
      const projectMember = project.members.find(member => String(member.user) === String(req.user.id));
      if (!membership || !isProjectManager(project, projectMember, membership, req.user.id)) {
        throw new AppError(403, 'FORBIDDEN', 'Only an authorized project manager can revoke invitations.');
      }
      cancelled.status = 'cancelled';
      cancelled.respondedAt = new Date();
      cancelled.cancelledAt = cancelled.respondedAt;
      cancelled.revokedAt = cancelled.respondedAt;
      cancelled.revokedBy = req.user.id;
      await cancelled.save({ session });
      await ActivityLog.create([{
        organization: cancelled.organization,
        project: cancelled.project,
        actor: req.user.id,
        action: 'invitation_revoked',
        entityType: 'project_invitation',
        entityId: cancelled.id,
        summary: 'revoked a project invitation'
      }], { session });
      await Notification.create([{
        recipient: cancelled.recipient,
        organization: cancelled.organization,
        type: 'project_invitation_cancelled',
        title: 'Project invitation cancelled',
        message: `Your invitation to join "${project.name}" was cancelled.`,
        relatedProject: project.id,
        actor: req.user.id
      }], { session });
    });
  } finally {
    await session.endSession();
  }
  success(res, serializeInvitation(cancelled), 'Project invitation cancelled.');
});
