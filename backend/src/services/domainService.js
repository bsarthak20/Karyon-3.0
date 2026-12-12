import mongoose from 'mongoose';
import { OrganizationMembership } from '../models/identity.js';
import { ActivityLog, Notification } from '../models/collaboration.js';
import { Project, Task } from '../models/work.js';
import { AppError } from '../utils/errors.js';

export async function activeMembership(organizationId, userId) {
  return OrganizationMembership.findOne({ organization: organizationId, user: userId, status: 'active' });
}

export async function requireOrganization(organizationId, userId) {
  if (!mongoose.Types.ObjectId.isValid(organizationId)) throw new AppError(400, 'INVALID_ID', 'Invalid organizationId.');
  const membership = await activeMembership(organizationId, userId);
  if (!membership) throw new AppError(404, 'NOT_FOUND', 'Organization not found.');
  return membership;
}

export async function requireProject(projectId, userId, { write = false, manage = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(projectId)) throw new AppError(400, 'INVALID_ID', 'Invalid projectId.');
  const project = await Project.findById(projectId);
  if (!project || project.archivedAt) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
  const membership = await activeMembership(project.organization, userId);
  const projectMember = project.members.find(member => String(member.user) === String(userId));
  if (!membership) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
  const isProjectOwner = String(project.owner) === String(userId);
  const isOrganizationAdmin = ['Owner', 'Admin'].includes(membership.role);
  const canManage = isProjectOwner || isOrganizationAdmin || projectMember?.role === 'Project Manager';
  if (manage && !canManage) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to manage this project.');
  }
  if (!manage && !projectMember && project.visibility !== 'Organization' && !isProjectOwner) {
    throw new AppError(404, 'NOT_FOUND', 'Project not found.');
  }
  if (write && membership.role === 'Viewer') throw new AppError(403, 'FORBIDDEN', 'Your organization role is read-only.');
  if (write && !projectMember && String(project.owner) !== String(userId) && !['Owner', 'Admin'].includes(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You must be a project member to make changes.');
  }
  return { project, membership, projectMember };
}

export async function requireTask(taskId, userId, options) {
  if (!mongoose.Types.ObjectId.isValid(taskId)) throw new AppError(400, 'INVALID_ID', 'Invalid taskId.');
  const task = await Task.findOne({ _id: taskId, archivedAt: null });
  if (!task) throw new AppError(404, 'NOT_FOUND', 'Task not found.');
  const context = await requireProject(task.project, userId, options);
  return { ...context, task };
}

export async function recordActivity({ organization, project, task = null, actor, action, entityType, entityId, summary, metadata = {} }) {
  return ActivityLog.create({ organization, project, task, actor, action, entityType, entityId, summary, metadata });
}

export async function createNotification({ recipient, organization, type, title, message, project = null, task = null, actor }) {
  if (!recipient || String(recipient) === String(actor)) return null;
  return Notification.create({
    recipient,
    organization,
    type,
    title,
    message,
    relatedProject: project,
    relatedTask: task,
    actor
  });
}

export function legacyId(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value.toHexString === 'function') return value.toHexString();
  if (typeof value.id === 'string' || typeof value.id === 'number') return String(value.id);
  if (value._id != null) return legacyId(value._id);
  return String(value);
}

export function legacyUser(user, role = null) {
  if (!user) return null;
  return {
    id: legacyId(user),
    name: user.name,
    email: user.email,
    role: role || user.jobTitle || 'Member',
    jobTitle: user.jobTitle || '',
    avatar: user.avatar || ''
  };
}

export function legacyProject(project, organizationName = '') {
  const doc = project.toObject ? project.toObject() : project;
  return {
    id: legacyId(doc),
    orgId: legacyId(doc.organization),
    orgName: organizationName || doc.organization?.name || '',
    name: doc.name,
    description: doc.description || '',
    startDate: doc.startDate ? new Date(doc.startDate).toISOString().slice(0, 10) : '',
    deadline: doc.dueDate ? new Date(doc.dueDate).toISOString().slice(0, 10) : '',
    visibility: doc.visibility,
    status: doc.status,
    ownerId: legacyId(doc.owner),
    members: (doc.members || []).map(member => ({
      userId: legacyId(member.user),
      role: member.role
    })),
    createdAt: new Date(doc.createdAt).getTime()
  };
}

export function legacyTask(task) {
  const doc = task.toObject ? task.toObject() : task;
  return {
    id: legacyId(doc),
    projectId: legacyId(doc.project),
    title: doc.title,
    description: doc.description || '',
    category: doc.category || 'General',
    assigneeId: doc.assignee ? legacyId(doc.assignee) : '',
    priority: doc.priority,
    deadline: doc.dueDate ? new Date(doc.dueDate).toISOString().slice(0, 10) : '',
    status: doc.status,
    sprintId: doc.sprint ? legacyId(doc.sprint) : '',
    position: doc.position || 0,
    createdAt: new Date(doc.createdAt).getTime()
  };
}

export function legacySprint(sprint) {
  const doc = sprint.toObject ? sprint.toObject() : sprint;
  return {
    id: legacyId(doc),
    projectId: legacyId(doc.project),
    name: doc.name,
    startDate: doc.startDate ? new Date(doc.startDate).toISOString().slice(0, 10) : '',
    endDate: doc.endDate ? new Date(doc.endDate).toISOString().slice(0, 10) : '',
    taskIds: (doc.tasks || []).map(legacyId),
    status: doc.status,
    createdAt: new Date(doc.createdAt).getTime()
  };
}

export function legacyComment(comment) {
  const doc = comment.toObject ? comment.toObject() : comment;
  return {
    id: legacyId(doc),
    taskId: legacyId(doc.task),
    userId: legacyId(doc.author),
    text: doc.content,
    createdAt: new Date(doc.createdAt).getTime()
  };
}

export function legacyNotification(notification) {
  const doc = notification.toObject ? notification.toObject() : notification;
  return {
    id: legacyId(doc),
    userId: legacyId(doc.recipient),
    type: doc.type,
    text: doc.message,
    read: Boolean(doc.readAt),
    createdAt: new Date(doc.createdAt).getTime(),
    link: doc.relatedProject ? {
      view: doc.relatedTask ? 'task' : 'project',
      projectId: legacyId(doc.relatedProject),
      taskId: doc.relatedTask ? legacyId(doc.relatedTask) : undefined
    } : null
  };
}

export function legacyActivity(activity) {
  const doc = activity.toObject ? activity.toObject() : activity;
  return {
    id: legacyId(doc),
    projectId: legacyId(doc.project),
    userName: doc.actor?.name || 'Workspace member',
    text: doc.summary,
    createdAt: new Date(doc.createdAt).getTime()
  };
}

export function legacyFile(file) {
  const doc = file.toObject ? file.toObject() : file;
  return {
    id: legacyId(doc),
    projectId: legacyId(doc.project),
    taskId: doc.task ? legacyId(doc.task) : null,
    name: doc.originalFilename,
    type: (doc.originalFilename.split('.').pop() || 'file').slice(0, 4),
    uploadedBy: doc.uploader?.name || 'Workspace member',
    createdAt: new Date(doc.createdAt).getTime(),
    downloadUrl: `/api/v1/files/${legacyId(doc)}/download`
  };
}
