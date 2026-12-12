import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Organization, OrganizationMembership, User } from '../models/identity.js';
import { ActivityLog, Comment, Notification, ProjectFile } from '../models/collaboration.js';
import { Project, Sprint, Task, Team } from '../models/work.js';
import { ProjectInvitation } from '../models/projectInvitation.js';
import { asyncHandler, success, AppError } from '../utils/errors.js';
import { activeMembership, legacyActivity, legacyComment, legacyFile, legacyId, legacyNotification, legacyProject, legacySprint, legacyTask, legacyUser, recordActivity, requireOrganization, requireProject } from '../services/domainService.js';
import { projectCreateSchema, projectUpdateSchema } from '../validators/domain.js';

export const workspace = asyncHandler(async (req, res) => {
  const memberships = await OrganizationMembership.find({ user: req.user.id, status: 'active' }).populate('organization');
  const pendingMemberships = await OrganizationMembership.find({ user: req.user.id, status: 'invited' }).populate('organization', 'name');
  const now = new Date();
  await ProjectInvitation.updateMany(
    { recipient: req.user.id, status: 'pending', expiresAt: { $lte: now } },
    { $set: { status: 'expired', respondedAt: now } }
  );
  const orgIds = memberships.map(membership => membership.organization.id);
  const projects = await Project.find({
    organization: { $in: orgIds },
    archivedAt: null
  }).populate('organization', 'name').populate('members.user', 'name email jobTitle avatar');
  const accessibleProjects = projects.filter(project => {
    const membership = memberships.find(item => String(item.organization.id) === String(project.organization.id));
    return membership && (project.visibility === 'Organization' ||
      String(project.owner) === String(req.user.id) ||
      project.members.some(member => legacyId(member.user) === String(req.user.id)));
  });
  const projectIds = accessibleProjects.map(project => project.id);
  const organizationUsers = await OrganizationMembership.find({ organization: { $in: orgIds }, status: 'active' })
    .populate('user', 'name email jobTitle avatar');
  const distinctUsers = new Map(organizationUsers.filter(item => item.user).map(item => [String(item.user.id), legacyUser(item.user, item.role)]));
  const [tasks, sprints, comments, notifications, files, activity, orgs, projectInvitations] = await Promise.all([
    Task.find({ project: { $in: projectIds }, archivedAt: null }).sort({ position: 1, createdAt: 1 }),
    Sprint.find({ project: { $in: projectIds } }),
    Comment.find({ project: { $in: projectIds }, isHidden: { $ne: true } }).populate('author', 'name'),
    Notification.find({ recipient: req.user.id, organization: { $in: orgIds } }).sort({ createdAt: -1 }).limit(50),
    ProjectFile.find({ project: { $in: projectIds } }).populate('uploader', 'name'),
    ActivityLog.find({ project: { $in: projectIds } }).populate('actor', 'name').sort({ createdAt: -1 }).limit(100),
    Promise.resolve(memberships.map(item => ({
      id: String(item.organization.id),
      name: item.organization.name,
      ownerId: String(item.organization.owner),
      role: item.role
    }))),
    ProjectInvitation.find({
      $or: [
        { recipient: req.user.id },
        { project: { $in: projectIds }, inviter: req.user.id }
      ]
    }).sort({ createdAt: -1 }).limit(100)
      .populate('project', 'name')
      .populate('inviter', 'name email')
  ]);
  const orgNames = new Map(memberships.map(item => [String(item.organization.id), item.organization.name]));
  const data = {
    user: { ...legacyUser(req.user, req.user.jobTitle || 'Member'), org: orgs[0]?.name || '' },
    organizations: orgs,
    users: [...distinctUsers.values()],
    projects: accessibleProjects.map(project => legacyProject(project, orgNames.get(String(project.organization.id)))),
    tasks: tasks.map(legacyTask),
    sprints: sprints.map(legacySprint),
    comments: comments.map(legacyComment),
    notifications: notifications.map(legacyNotification),
    files: files.map(legacyFile),
    activity: activity.map(legacyActivity),
    pendingInvitations: pendingMemberships.filter(item => item.organization).map(item => ({
      organizationId: String(item.organization.id),
      organizationName: item.organization.name
    })),
    projectInvitations: projectInvitations.map(invitation => ({
      id: String(invitation.id),
      projectId: String(invitation.project?.id || invitation.project?._id || invitation.project),
      projectName: invitation.project?.name || '',
      organizationId: String(invitation.organization),
      inviterId: String(invitation.inviter?.id || invitation.inviter?._id || invitation.inviter),
      inviterName: invitation.inviter?.name || '',
      inviterEmail: invitation.inviter?.email || '',
      role: invitation.proposedRole,
      status: invitation.status,
      createdAt: invitation.createdAt,
      expiresAt: invitation.expiresAt,
      respondedAt: invitation.respondedAt,
      cancelledAt: invitation.cancelledAt
    }))
  };
  success(res, data);
});

export const listProjects = asyncHandler(async (req, res) => {
  await requireOrganization(req.params.organizationId, req.user.id);
  const projects = await Project.find({ organization: req.params.organizationId, archivedAt: null })
    .populate('organization', 'name').populate('members.user', 'name email jobTitle');
  success(res, projects.map(project => legacyProject(project)));
});

export const createProject = asyncHandler(async (req, res) => {
  const membership = await requireOrganization(req.params.organizationId, req.user.id);
  if (membership.role === 'Viewer') throw new AppError(403, 'FORBIDDEN', 'Your organization role is read-only.');
  const input = projectCreateSchema.parse(req.body);
  const project = await Project.create({
    name: input.name,
    description: input.description,
    organization: req.params.organizationId,
    owner: req.user.id,
    members: [{ user: req.user.id, role: 'Project Manager' }],
    visibility: input.visibility,
    startDate: input.startDate || null,
    dueDate: input.deadline || null
  });
  await recordActivity({ organization: project.organization, project: project.id, actor: req.user.id, action: 'created', entityType: 'project', entityId: project.id, summary: 'created the project' });
  success(res, legacyProject(project), 'Project created.', 201);
});

export const getProject = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  await project.populate('organization', 'name');
  await project.populate('members.user', 'name email jobTitle avatar');
  success(res, legacyProject(project));
});

export const updateProject = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id, { manage: true });
  const input = projectUpdateSchema.parse(req.body);
  for (const [field, value] of Object.entries(input)) {
    if (field === 'deadline') project.dueDate = value || null;
    else if (field === 'startDate') project.startDate = value || null;
    else project[field] = value;
  }
  await project.save();
  await recordActivity({ organization: project.organization, project: project.id, actor: req.user.id, action: 'updated', entityType: 'project', entityId: project.id, summary: 'updated the project' });
  success(res, legacyProject(project), 'Project updated.');
});

export const archiveProject = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id, { manage: true });
  project.status = 'archived';
  project.archivedAt = new Date();
  await project.save();
  await recordActivity({ organization: project.organization, project: project.id, actor: req.user.id, action: 'archived', entityType: 'project', entityId: project.id, summary: 'archived the project' });
  success(res, { id: String(project.id), archivedAt: project.archivedAt });
});

export const projectSummary = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  const tasks = await Task.find({ project: project.id, archivedAt: null });
  const completed = tasks.filter(task => task.status === 'Completed').length;
  success(res, { project: legacyProject(project), taskCount: tasks.length, completedCount: completed, progress: tasks.length ? Math.round(completed / tasks.length * 100) : 0 });
});

export const projectMembers = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  await project.populate('members.user', 'name email jobTitle avatar');
  success(res, project.members.map(member => ({ user: legacyUser(member.user, member.role), role: member.role })));
});

export const createOrganizationInvitation = asyncHandler(async (req, res) => {
  const membership = await requireOrganization(req.params.organizationId, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can invite organization members.');
  }
  const user = await User.findOne({ email: req.validatedBody.email.toLowerCase(), status: 'active' });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'No active Kāryon account uses that email.');
  const existing = await OrganizationMembership.findOne({ organization: req.params.organizationId, user: user.id });
  if (existing?.status === 'active') throw new AppError(409, 'ALREADY_MEMBER', 'That person is already an organization member.');
  if (existing?.status === 'invited') throw new AppError(409, 'INVITATION_PENDING', 'An organization invitation is already pending for this person.');
  if (existing) {
    existing.status = 'invited';
    existing.role = 'Member';
    existing.invitedBy = req.user.id;
    existing.joinedAt = null;
    await existing.save();
  } else {
    await OrganizationMembership.create({
      organization: req.params.organizationId,
      user: user.id,
      role: 'Member',
      status: 'invited',
      invitedBy: req.user.id,
      joinedAt: null
    });
  }
  await Notification.create({
    recipient: user.id,
    organization: req.params.organizationId,
    type: 'organization_invitation',
    title: 'Organization invitation',
    message: `${req.user.name} invited you to join an organization.`,
    actor: req.user.id
  });
  success(res, { userId: String(user.id), status: 'invited' }, 'Organization invitation sent.', 202);
});

export const acceptOrganizationInvitation = asyncHandler(async (req, res) => {
  const membership = await OrganizationMembership.findOne({
    organization: req.params.organizationId,
    user: req.user.id,
    status: 'invited'
  });
  if (!membership) throw new AppError(404, 'INVITATION_NOT_FOUND', 'No pending invitation was found for this organization and account.');
  membership.status = 'active';
  membership.role = 'Member';
  membership.joinedAt = new Date();
  await membership.save();
  const organization = await Organization.findById(req.params.organizationId).select('name');
  success(res, { organizationId: String(req.params.organizationId), organizationName: organization?.name || '' }, 'Organization invitation accepted.');
});

export const organizationMembers = asyncHandler(async (req, res) => {
  await requireOrganization(req.params.organizationId, req.user.id);
  const memberships = await OrganizationMembership.find({ organization: req.params.organizationId, status: 'active' }).populate('user', 'name email jobTitle avatar');
  success(res, memberships.filter(item => item.user).map(item => ({ user: legacyUser(item.user), role: item.role, status: item.status })));
});

export const updateOrganizationMember = asyncHandler(async (req, res) => {
  const membership = await requireOrganization(req.params.organizationId, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can update memberships.');
  if (!mongoose.Types.ObjectId.isValid(req.params.userId)) throw new AppError(400, 'INVALID_ID', 'Invalid userId.');
  const target = await OrganizationMembership.findOne({ organization: req.params.organizationId, user: req.params.userId, status: 'active' });
  if (!target) throw new AppError(404, 'NOT_FOUND', 'Organization member not found.');
  if (target.role === 'Owner') throw new AppError(400, 'OWNER_ROLE_PROTECTED', 'Organization ownership must be transferred through an ownership transfer flow.');
  if (!['Admin', 'Member', 'Viewer'].includes(req.body.role)) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid organization role.');
  if (req.body.role === 'Admin' && membership.role !== 'Owner') throw new AppError(403, 'FORBIDDEN', 'Only the organization owner can promote an admin.');
  if (target.role === 'Admin' && req.body.role !== 'Admin') {
    const adminCount = await OrganizationMembership.countDocuments({ organization: req.params.organizationId, role: 'Admin', status: 'active' });
    if (adminCount === 1) throw new AppError(409, 'LAST_ADMIN_REQUIRED', 'Promote another active organization member to Admin before demoting the last administrator.');
  }
  target.role = req.body.role;
  await target.save();
  success(res, { userId: String(target.user), role: target.role }, 'Organization membership updated.');
});

export const removeOrganizationMember = asyncHandler(async (req, res) => {
  const membership = await requireOrganization(req.params.organizationId, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can remove members.');
  if (!mongoose.Types.ObjectId.isValid(req.params.userId)) throw new AppError(400, 'INVALID_ID', 'Invalid userId.');
  const target = await OrganizationMembership.findOne({ organization: req.params.organizationId, user: req.params.userId, status: 'active' });
  if (!target) throw new AppError(404, 'NOT_FOUND', 'Organization member not found.');
  if (target.role === 'Owner' || String(target.user) === String(req.user.id)) throw new AppError(400, 'MEMBERSHIP_PROTECTED', 'The organization owner cannot be removed or leave through this route.');
  if (target.role === 'Admin') {
    const adminCount = await OrganizationMembership.countDocuments({ organization: req.params.organizationId, role: 'Admin', status: 'active' });
    if (adminCount === 1) throw new AppError(409, 'LAST_ADMIN_REQUIRED', 'Promote another active organization member to Admin before removing the last administrator.');
  }
  const managedProjects = await Project.find({
    organization: req.params.organizationId,
    $or: [
      { owner: target.user },
      { members: { $elemMatch: { user: target.user, role: 'Project Manager' } } }
    ]
  }).select('_id').lean();
  if (managedProjects.length) throw new AppError(409, 'PROJECT_HANDOVER_REQUIRED', 'Transfer project management responsibilities before removing this organization member.');
  target.status = 'removed';
  await target.save();
  await Project.updateMany({ organization: req.params.organizationId }, { $pull: { members: { user: target.user } } });
  await Team.updateMany({ organization: req.params.organizationId }, { $pull: { members: target.user } });
  await ProjectInvitation.updateMany(
    { organization: req.params.organizationId, recipient: target.user, status: 'pending' },
    { $set: { status: 'expired', respondedAt: new Date() } }
  );
  await ProjectInvitation.updateMany(
    { organization: req.params.organizationId, inviter: target.user, status: 'pending' },
    { $set: { status: 'cancelled', respondedAt: new Date(), cancelledAt: new Date() } }
  );
  success(res, null, 'Organization member removed.');
});

export const createOrganization = asyncHandler(async (req, res) => {
  const name = req.validatedBody.name;
  const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
  const session = await mongoose.startSession();
  let organization;
  try {
    await session.withTransaction(async () => {
      [organization] = await Organization.create([{ name, slug: `${slugBase}-${crypto.randomBytes(3).toString('hex')}`, owner: req.user.id }], { session });
      await OrganizationMembership.create([{ organization: organization.id, user: req.user.id, role: 'Owner', status: 'active' }], { session });
    });
  } finally {
    await session.endSession();
  }
  success(res, { id: String(organization.id), name: organization.name }, 'Organization created.', 201);
});

export const getOrganization = asyncHandler(async (req, res) => {
  await requireOrganization(req.params.organizationId, req.user.id);
  const organization = await Organization.findById(req.params.organizationId).select('name slug description logo owner settings createdAt updatedAt');
  success(res, organization);
});

export const updateOrganization = asyncHandler(async (req, res) => {
  const membership = await requireOrganization(req.params.organizationId, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can update organization settings.');
  const allowed = {};
  if (typeof req.body.name === 'string' && req.body.name.trim()) allowed.name = req.body.name.trim().slice(0, 120);
  if (typeof req.body.description === 'string') allowed.description = req.body.description.trim().slice(0, 2000);
  if (!Object.keys(allowed).length) throw new AppError(400, 'VALIDATION_ERROR', 'No valid organization fields were provided.');
  const organization = await Organization.findByIdAndUpdate(req.params.organizationId, { $set: allowed }, { new: true, runValidators: true });
  success(res, organization, 'Organization updated.');
});

export const listTeams = asyncHandler(async (req, res) => {
  await requireOrganization(req.params.organizationId, req.user.id);
  const teams = await Team.find({ organization: req.params.organizationId }).populate('members', 'name email jobTitle');
  success(res, teams);
});

export const getTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.teamId).populate('members', 'name email jobTitle');
  if (!team) throw new AppError(404, 'NOT_FOUND', 'Team not found.');
  await requireOrganization(team.organization, req.user.id);
  success(res, team);
});

export const removeTeamMember = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.userId)) throw new AppError(400, 'INVALID_ID', 'Invalid userId.');
  const team = await Team.findById(req.params.teamId);
  if (!team) throw new AppError(404, 'NOT_FOUND', 'Team not found.');
  const membership = await requireOrganization(team.organization, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can manage teams.');
  const members = team.members.filter(userId => String(userId) !== req.params.userId);
  if (members.length === team.members.length) throw new AppError(404, 'NOT_FOUND', 'Team member not found.');
  team.members = members;
  await team.save();
  success(res, team, 'Team member removed.');
});

export const addTeamMember = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.validatedBody.userId)) throw new AppError(400, 'INVALID_ID', 'Invalid userId.');
  const team = await Team.findById(req.params.teamId);
  if (!team) throw new AppError(404, 'NOT_FOUND', 'Team not found.');
  const membership = await requireOrganization(team.organization, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can manage teams.');
  const userMembership = await activeMembership(team.organization, req.validatedBody.userId);
  if (!userMembership) throw new AppError(400, 'INVALID_MEMBER', 'The user must be an active organization member.');
  if (team.members.some(userId => String(userId) === req.validatedBody.userId)) throw new AppError(409, 'ALREADY_MEMBER', 'That person is already on this team.');
  team.members.push(req.validatedBody.userId);
  await team.save();
  success(res, team, 'Team member added.', 201);
});

export const createTeam = asyncHandler(async (req, res) => {
  const membership = await requireOrganization(req.params.organizationId, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can create teams.');
  const name = String(req.body.name || '').trim();
  if (!name || name.length > 120) throw new AppError(400, 'VALIDATION_ERROR', 'Team name is required.');
  const memberIds = Array.isArray(req.body.memberIds) ? [...new Set(req.body.memberIds)] : [];
  const active = await OrganizationMembership.find({ organization: req.params.organizationId, user: { $in: memberIds }, status: 'active' }).select('user');
  if (active.length !== memberIds.length) throw new AppError(400, 'INVALID_MEMBERS', 'All team users must be active organization members.');
  const team = await Team.create({ organization: req.params.organizationId, name, description: String(req.body.description || '').slice(0, 2000), members: memberIds, createdBy: req.user.id });
  success(res, team, 'Team created.', 201);
});

export const updateTeam = asyncHandler(async (req, res) => {
  const team = await Team.findOne({ _id: req.params.teamId, ...(req.params.organizationId ? { organization: req.params.organizationId } : {}) });
  if (!team) throw new AppError(404, 'NOT_FOUND', 'Team not found.');
  const membership = await requireOrganization(team.organization, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can manage teams.');
  if (req.body.name !== undefined) team.name = String(req.body.name).trim();
  if (req.body.description !== undefined) team.description = String(req.body.description).trim();
  if (req.body.memberIds !== undefined) {
    const ids = [...new Set(req.body.memberIds)];
    const active = await OrganizationMembership.find({ organization: team.organization, user: { $in: ids }, status: 'active' }).select('user');
    if (active.length !== ids.length) throw new AppError(400, 'INVALID_MEMBERS', 'All team users must be active organization members.');
    team.members = ids;
  }
  await team.save();
  success(res, team, 'Team updated.');
});

export const deleteTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.teamId);
  if (!team) throw new AppError(404, 'NOT_FOUND', 'Team not found.');
  const membership = await requireOrganization(team.organization, req.user.id);
  if (!['Owner', 'Admin'].includes(membership.role)) throw new AppError(403, 'FORBIDDEN', 'Only organization owners and admins can manage teams.');
  await team.deleteOne();
  res.status(204).end();
});

export const organizationProjects = asyncHandler(async (req, res) => {
  await requireOrganization(req.params.organizationId, req.user.id);
  const projects = await Project.find({ organization: req.params.organizationId, archivedAt: null });
  const visible = projects.filter(project => project.visibility === 'Organization' ||
    String(project.owner) === String(req.user.id) ||
    project.members.some(member => String(member.user) === String(req.user.id)));
  success(res, visible.map(project => legacyProject(project)));
});

export const projectActivity = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const records = await ActivityLog.find({ project: project.id }).populate('actor', 'name').sort({ createdAt: -1 }).limit(limit);
  success(res, records.map(legacyActivity));
});

export const projectFiles = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  const files = await ProjectFile.find({ project: project.id }).populate('uploader', 'name').sort({ createdAt: -1 });
  success(res, files.map(legacyFile));
});
