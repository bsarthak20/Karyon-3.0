import { User } from '../models/identity.js';
import { ActivityLog, Comment } from '../models/collaboration.js';
import { Sprint, Task } from '../models/work.js';   
import { AppError, asyncHandler, success } from '../utils/errors.js';
import { createNotification, legacyTask, recordActivity, requireProject, requireTask } from '../services/domainService.js';
import { taskCreateSchema, taskStatusSchema, taskUpdateSchema } from '../validators/domain.js';

async function validateAssignee(project, assigneeId) {
  if (!assigneeId) return null;
  if (!/^[a-f\d]{24}$/i.test(assigneeId)) throw new AppError(400, 'INVALID_ID', 'Invalid assigneeId.');
  const member = project.members.find(item => String(item.user) === String(assigneeId));
  if (!member || !await User.exists({ _id: assigneeId })) throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee must be an active project member.');
  return assigneeId;
}

export const listTasks = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  const query = req.validatedQuery;
  const filter = { project: project.id, archivedAt: null };
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.assignee) filter.assignee = query.assignee;
  if (query.label) filter.labels = query.label;
  if (query.search) filter.title = { $regex: query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const { page, limit } = query;
  const [tasks, total] = await Promise.all([
    Task.find(filter).sort({ position: 1, createdAt: 1 }).skip((page - 1) * limit).limit(limit),
    Task.countDocuments(filter)
  ]);
  success(res, { items: tasks.map(legacyTask), page, limit, total, pages: Math.ceil(total / limit) });
});

export const createTask = asyncHandler(async (req, res) => {
  const input = taskCreateSchema.parse(req.body);
  const { project } = await requireProject(req.params.projectId, req.user.id, {
    write: true,
    manage: Boolean(input.assigneeId)
  });
  const assignee = await validateAssignee(project, input.assigneeId);
  const task = await Task.create({
    title: input.title,
    description: input.description,
    organization: project.organization,
    project: project.id,
    creator: req.user.id,
    assignee: assignee || null,
    status: input.status,
    priority: input.priority,
    category: input.category,
    dueDate: input.deadline || null,
    labels: input.labels,
    position: await Task.countDocuments({ project: project.id, archivedAt: null })
  });
  await recordActivity({ organization: project.organization, project: project.id, task: task.id, actor: req.user.id, action: 'created', entityType: 'task', entityId: task.id, summary: `created task "${task.title}"` });
  if (assignee) await createNotification({ recipient: assignee, organization: project.organization, type: 'assignment', title: 'Task assigned', message: `${req.user.name} assigned you "${task.title}"`, project: project.id, task: task.id, actor: req.user.id });
  success(res, legacyTask(task), 'Task created.', 201);
});

export const getTask = asyncHandler(async (req, res) => {
  const { task } = await requireTask(req.params.taskId, req.user.id);
  success(res, legacyTask(task));
});

export const updateTask = asyncHandler(async (req, res) => {
  const input = taskUpdateSchema.parse(req.body);
  const { task, project } = await requireTask(req.params.taskId, req.user.id, {
    write: true,
    manage: Object.hasOwn(input, 'assigneeId')
  });
  if (Object.hasOwn(input, 'assigneeId')) task.assignee = await validateAssignee(project, input.assigneeId) || null;
  if (Object.hasOwn(input, 'deadline')) task.dueDate = input.deadline || null;
  for (const [field, value] of Object.entries(input)) {
    if (!['assigneeId', 'deadline'].includes(field)) task[field] = value;
  }
  await task.save();
  await recordActivity({ organization: task.organization, project: project.id, task: task.id, actor: req.user.id, action: 'updated', entityType: 'task', entityId: task.id, summary: `updated task "${task.title}"` });
  success(res, legacyTask(task), 'Task updated.');
});

export const deleteTask = asyncHandler(async (req, res) => {
  const { task, project } = await requireTask(req.params.taskId, req.user.id, { write: true });
  task.archivedAt = new Date();
  task.sprint = null;
  await task.save();
  await Comment.updateMany({ task: task.id }, { $set: { isHidden: true } });
  await Sprint.updateMany({ tasks: task.id }, { $pull: { tasks: task.id } });
  await recordActivity({ organization: task.organization, project: project.id, task: task.id, actor: req.user.id, action: 'archived', entityType: 'task', entityId: task.id, summary: `archived task "${task.title}"` });
  res.status(204).end();
});

export const changeStatus = asyncHandler(async (req, res) => {
  const { task, project } = await requireTask(req.params.taskId, req.user.id, { write: true });
  const { status } = taskStatusSchema.parse(req.body);
  if (task.status === status) return success(res, legacyTask(task));
  const previous = task.status;
  task.status = status;
  task.completedAt = status === 'Completed' ? new Date() : null;
  await task.save();
  await recordActivity({ organization: task.organization, project: project.id, task: task.id, actor: req.user.id, action: 'status_changed', entityType: 'task', entityId: task.id, summary: `moved "${task.title}" from ${previous} to ${status}`, metadata: { from: previous, to: status } });
  await createNotification({ recipient: task.assignee, organization: task.organization, type: 'status', title: 'Task status changed', message: `${req.user.name} moved "${task.title}" to ${status}`, project: project.id, task: task.id, actor: req.user.id });
  success(res, legacyTask(task), 'Task status updated.');
});

export const changeAssignee = asyncHandler(async (req, res) => {
  const { task, project } = await requireTask(req.params.taskId, req.user.id, { write: true, manage: true });
  const assigneeId = await validateAssignee(project, req.body.assigneeId);
  task.assignee = assigneeId || null;
  await task.save();
  await createNotification({ recipient: assigneeId, organization: task.organization, type: 'assignment', title: 'Task assigned', message: `${req.user.name} assigned you "${task.title}"`, project: project.id, task: task.id, actor: req.user.id });
  await recordActivity({ organization: task.organization, project: project.id, task: task.id, actor: req.user.id, action: 'assigned', entityType: 'task', entityId: task.id, summary: `changed the assignee for "${task.title}"` });
  success(res, legacyTask(task), 'Assignee updated.');
});

export const changePosition = asyncHandler(async (req, res) => {
  const { task, project } = await requireTask(req.params.taskId, req.user.id, { write: true });
  const { position, status } = req.validatedBody;
  const previous = task.status;
  task.position = position;
  if (status !== undefined) {
    task.status = status;
    task.completedAt = status === 'Completed' ? task.completedAt || new Date() : null;
  }
  await task.save();
  if (status !== undefined && previous !== status) {
    await recordActivity({ organization: task.organization, project: project.id, task: task.id, actor: req.user.id, action: 'status_changed', entityType: 'task', entityId: task.id, summary: `moved "${task.title}" from ${previous} to ${status}`, metadata: { from: previous, to: status } });
    await createNotification({ recipient: task.assignee, organization: task.organization, type: 'status', title: 'Task status changed', message: `${req.user.name} moved "${task.title}" to ${status}`, project: project.id, task: task.id, actor: req.user.id });
  }
  await recordActivity({ organization: task.organization, project: project.id, task: task.id, actor: req.user.id, action: 'reordered', entityType: 'task', entityId: task.id, summary: `reordered "${task.title}"` });
  success(res, legacyTask(task), 'Task position updated.');
});

export const taskActivity = asyncHandler(async (req, res) => {
  const { task } = await requireTask(req.params.taskId, req.user.id);
  const records = await ActivityLog.find({ task: task.id }).populate('actor', 'name').sort({ createdAt: -1 }).limit(50);
  success(res, records.map(item => ({
    id: String(item.id),
    projectId: String(item.project),
    userName: item.actor?.name || 'Workspace member',
    text: item.summary,
    createdAt: new Date(item.createdAt).getTime()
  })));
});
