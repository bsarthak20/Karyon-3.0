import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { fileTypeFromFile } from 'file-type';
import { OrganizationMembership, User } from '../models/identity.js';
import { ActivityLog, Comment, Notification, ProjectFile } from '../models/collaboration.js';
import { Project, Task } from '../models/work.js';
import { getConfig } from '../config/env.js';
import { AppError, asyncHandler, success } from '../utils/errors.js';
import { createNotification, legacyComment, legacyFile, legacyNotification, recordActivity, requireProject, requireTask } from '../services/domainService.js';
import { commentCreateSchema } from '../validators/domain.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export function uploadDirectory() {
  return path.resolve(getConfig().UPLOAD_DIR || path.join(backendDir, 'uploads'));
}

export const authorizeUpload = asyncHandler(async (req, res, next) => {
  const context = await requireProject(req.params.projectId, req.user.id, { write: true });
  req.uploadProject = context.project;
  next();
});

export const listComments = asyncHandler(async (req, res) => {
  const { task } = await requireTask(req.params.taskId, req.user.id);
  const comments = await Comment.find({ task: task.id, isHidden: { $ne: true } }).populate('author', 'name').sort({ createdAt: 1 });
  success(res, comments.map(legacyComment));
});

export const addComment = asyncHandler(async (req, res) => {
  const { task, project } = await requireTask(req.params.taskId, req.user.id, { write: true });
  const { content } = commentCreateSchema.parse(req.body);
  const memberships = await OrganizationMembership.find({ organization: project.organization, status: 'active' }).populate('user', 'name');
  const mentioned = memberships
    .filter(item => item.user && String(item.user.id) !== String(req.user.id) && content.includes(`@${item.user.name}`))
    .map(item => item.user.id);
  const comment = await Comment.create({
    organization: project.organization,
    project: project.id,
    task: task.id,
    author: req.user.id,
    content,
    mentions: mentioned
  });
  await recordActivity({ organization: project.organization, project: project.id, task: task.id, actor: req.user.id, action: 'commented', entityType: 'comment', entityId: comment.id, summary: `commented on "${task.title}"` });
  if (task.assignee) await createNotification({ recipient: task.assignee, organization: project.organization, type: 'comment', title: 'New task comment', message: `${req.user.name} commented on "${task.title}"`, project: project.id, task: task.id, actor: req.user.id });
  for (const recipient of mentioned) {
    await createNotification({ recipient, organization: project.organization, type: 'mention', title: 'You were mentioned', message: `${req.user.name} mentioned you in "${task.title}"`, project: project.id, task: task.id, actor: req.user.id });
  }
  success(res, legacyComment(comment), 'Comment added.', 201);
});

export const updateComment = asyncHandler(async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment) throw new AppError(404, 'NOT_FOUND', 'Comment not found.');
  await requireProject(comment.project, req.user.id, { write: true });
  if (String(comment.author) !== String(req.user.id)) throw new AppError(403, 'FORBIDDEN', 'You can only edit your own comments.');
  const { content } = commentCreateSchema.parse(req.body);
  comment.content = content;
  await comment.save();
  success(res, legacyComment(comment), 'Comment updated.');
});

export const deleteComment = asyncHandler(async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment) throw new AppError(404, 'NOT_FOUND', 'Comment not found.');
  const { membership } = await requireProject(comment.project, req.user.id, { write: true });
  if (String(comment.author) !== String(req.user.id) && !['Owner', 'Admin'].includes(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot delete another member’s comment.');
  }
  await comment.deleteOne();
  res.status(204).end();
});

export const listNotifications = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const [items, total] = await Promise.all([
    Notification.find({ recipient: req.user.id }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Notification.countDocuments({ recipient: req.user.id })
  ]);
  success(res, { items: items.map(legacyNotification), page, limit, total, unreadCount: await Notification.countDocuments({ recipient: req.user.id, readAt: null }) });
});

export const unreadCount = asyncHandler(async (req, res) => {
  success(res, { count: await Notification.countDocuments({ recipient: req.user.id, readAt: null }) });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate({ _id: req.params.notificationId, recipient: req.user.id }, { $set: { readAt: new Date() } }, { new: true });
  if (!notification) throw new AppError(404, 'NOT_FOUND', 'Notification not found.');
  success(res, legacyNotification(notification), 'Notification marked as read.');
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ recipient: req.user.id, readAt: null }, { $set: { readAt: new Date() } });
  success(res, null, 'Notifications marked as read.');
});

export const deleteNotification = asyncHandler(async (req, res) => {
  const result = await Notification.deleteOne({ _id: req.params.notificationId, recipient: req.user.id });
  if (!result.deletedCount) throw new AppError(404, 'NOT_FOUND', 'Notification not found.');
  res.status(204).end();
});

export const uploadFile = asyncHandler(async (req, res) => {
  if (!req.file) throw new AppError(400, 'FILE_REQUIRED', 'Choose a file to upload.');
  const extension = path.extname(req.file.originalname).toLowerCase();
  const detected = await fileTypeFromFile(req.file.path);
  const textExtension = ['.txt', '.csv'].includes(extension);
  let validText = false;
  if (textExtension) {
    const sample = await fs.readFile(req.file.path);
    validText = !sample.includes(0) && sample.toString('utf8').includes('\uFFFD') === false;
  }
  if ((!detected || detected.mime !== req.file.mimetype) && !validText) {
    await fs.unlink(req.file.path).catch(() => {});
    throw new AppError(400, 'INVALID_FILE_CONTENT', 'The file contents do not match an allowed file type.');
  }
  const project = req.uploadProject;
  try {
    const file = await ProjectFile.create({
      organization: project.organization,
      project: project.id,
      originalFilename: path.basename(req.file.originalname).slice(0, 255),
      storageKey: req.file.filename,
      mimeType: detected?.mime || (extension === '.csv' ? 'text/csv' : 'text/plain'),
      size: req.file.size,
      uploader: req.user.id
    });
    await recordActivity({ organization: project.organization, project: project.id, actor: req.user.id, action: 'uploaded', entityType: 'file', entityId: file.id, summary: `uploaded "${file.originalFilename}"` });
    success(res, legacyFile(file), 'File uploaded.', 201);
  } catch (error) {
    await fs.unlink(req.file.path).catch(() => {});
    throw error;
  }
});

export const getFile = asyncHandler(async (req, res) => {
  const file = await ProjectFile.findById(req.params.fileId);
  if (!file) throw new AppError(404, 'NOT_FOUND', 'File not found.');
  await requireProject(file.project, req.user.id);
  success(res, legacyFile(file));
});

export const downloadFile = asyncHandler(async (req, res) => {
  const file = await ProjectFile.findById(req.params.fileId);
  if (!file) throw new AppError(404, 'NOT_FOUND', 'File not found.');
  await requireProject(file.project, req.user.id);
  const absolutePath = path.resolve(uploadDirectory(), file.storageKey);
  if (!absolutePath.startsWith(`${uploadDirectory()}${path.sep}`)) throw new AppError(400, 'INVALID_FILE_PATH', 'Invalid file storage reference.');
  res.download(absolutePath, file.originalFilename, error => {
    if (error && !res.headersSent) res.status(error.code === 'ENOENT' ? 404 : 500).json({ success: false, error: { code: 'FILE_UNAVAILABLE', message: 'File is unavailable.', details: [] } });
  });
});

export const deleteFile = asyncHandler(async (req, res) => {
  const file = await ProjectFile.findById(req.params.fileId);
  if (!file) throw new AppError(404, 'NOT_FOUND', 'File not found.');
  const { membership, project } = await requireProject(file.project, req.user.id, { write: true });
  if (String(file.uploader) !== String(req.user.id) && String(project.owner) !== String(req.user.id) && !['Owner', 'Admin'].includes(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot delete this file.');
  }
  await fs.unlink(path.resolve(uploadDirectory(), file.storageKey)).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  await file.deleteOne();
  await recordActivity({ organization: file.organization, project: file.project, actor: req.user.id, action: 'deleted', entityType: 'file', entityId: file.id, summary: `deleted "${file.originalFilename}"` });
  res.status(204).end();
});

export const projectFiles = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  const files = await ProjectFile.find({ project: project.id }).populate('uploader', 'name').sort({ createdAt: -1 });
  success(res, files.map(legacyFile));
});

export const taskActivity = asyncHandler(async (req, res) => {
  const { task } = await requireTask(req.params.taskId, req.user.id);
  const list = await ActivityLog.find({ task: task.id }).populate('actor', 'name').sort({ createdAt: -1 }).limit(50);
  success(res, list.map(record => ({ id: String(record.id), userName: record.actor?.name || 'Workspace member', text: record.summary, createdAt: new Date(record.createdAt).getTime() })));
});

export const projectNotifications = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.projectId)) throw new AppError(400, 'INVALID_ID', 'Invalid projectId.');
  const { project } = await requireProject(req.params.projectId, req.user.id);
  const data = await Notification.find({ recipient: req.user.id, relatedProject: project.id }).sort({ createdAt: -1 }).limit(50);
  success(res, data.map(legacyNotification));
});
