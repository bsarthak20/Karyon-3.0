import { Project, Sprint, Task } from '../models/work.js';
import { AppError, asyncHandler, success } from '../utils/errors.js';
import { legacySprint, recordActivity, requireProject } from '../services/domainService.js';
import { sprintCreateSchema } from '../validators/domain.js';

export const listSprints = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id);
  const records = await Sprint.find({ project: project.id }).sort({ createdAt: -1 });
  success(res, records.map(legacySprint));
});

export const createSprint = asyncHandler(async (req, res) => {
  const { project } = await requireProject(req.params.projectId, req.user.id, { write: true, manage: true });
  const input = sprintCreateSchema.parse(req.body);
  const taskIds = [...new Set(input.taskIds)];
  const tasks = taskIds.length ? await Task.find({ _id: { $in: taskIds }, project: project.id, archivedAt: null }) : [];
  if (tasks.length !== taskIds.length) throw new AppError(400, 'INVALID_SPRINT_TASKS', 'All sprint tasks must exist in the same project.');
  if (tasks.some(task => task.sprint)) throw new AppError(409, 'TASK_ALREADY_IN_SPRINT', 'A task can belong to only one sprint at a time.');
  const sprint = await Sprint.create({
    name: input.name,
    organization: project.organization,
    project: project.id,
    startDate: input.startDate,
    endDate: input.endDate,
    tasks: taskIds,
    createdBy: req.user.id
  });
  if (taskIds.length) await Task.updateMany({ _id: { $in: taskIds } }, { $set: { sprint: sprint.id } });
  await recordActivity({ organization: project.organization, project: project.id, actor: req.user.id, action: 'created', entityType: 'sprint', entityId: sprint.id, summary: `created sprint "${sprint.name}"` });
  success(res, legacySprint(sprint), 'Sprint created.', 201);
});

export const getSprint = asyncHandler(async (req, res) => {
  const sprint = await Sprint.findById(req.params.sprintId);
  if (!sprint) throw new AppError(404, 'NOT_FOUND', 'Sprint not found.');
  await requireProject(sprint.project, req.user.id);
  success(res, legacySprint(sprint));
});

export const updateSprint = asyncHandler(async (req, res) => {
  const sprint = await Sprint.findById(req.params.sprintId);
  if (!sprint) throw new AppError(404, 'NOT_FOUND', 'Sprint not found.');
  const { project } = await requireProject(sprint.project, req.user.id, { write: true, manage: true });
  const input = req.validatedBody;
  if (input.startDate) sprint.startDate = input.startDate;
  if (input.endDate) sprint.endDate = input.endDate;
  if (sprint.endDate < sprint.startDate) throw new AppError(400, 'INVALID_SPRINT_DATES', 'Sprint end date must be on or after its start date.');
  if (input.name) sprint.name = input.name;
  if (input.taskIds) {
    const newIds = [...new Set(input.taskIds)];
    const tasks = newIds.length ? await Task.find({ _id: { $in: newIds }, project: project.id, archivedAt: null }) : [];
    if (tasks.length !== newIds.length) throw new AppError(400, 'INVALID_SPRINT_TASKS', 'All sprint tasks must exist in the same project.');
    if (tasks.some(task => task.sprint && String(task.sprint) !== String(sprint.id))) throw new AppError(409, 'TASK_ALREADY_IN_SPRINT', 'A task can belong to only one sprint at a time.');
    await Task.updateMany({ sprint: sprint.id }, { $set: { sprint: null } });
    if (newIds.length) await Task.updateMany({ _id: { $in: newIds } }, { $set: { sprint: sprint.id } });
    sprint.tasks = newIds;
  }
  await sprint.save();
  success(res, legacySprint(sprint), 'Sprint updated.');
});

async function transition(req, res, nextStatus) {
  const sprint = await Sprint.findById(req.params.sprintId);
  if (!sprint) throw new AppError(404, 'NOT_FOUND', 'Sprint not found.');
  const { project } = await requireProject(sprint.project, req.user.id, { write: true, manage: true });
  const allowed = nextStatus === 'active' ? sprint.status === 'planned' : sprint.status === 'active';
  if (!allowed) throw new AppError(409, 'INVALID_SPRINT_TRANSITION', `A ${sprint.status} sprint cannot transition to ${nextStatus}.`);
  sprint.status = nextStatus;
  await sprint.save();
  await recordActivity({ organization: project.organization, project: project.id, actor: req.user.id, action: nextStatus, entityType: 'sprint', entityId: sprint.id, summary: `${nextStatus === 'active' ? 'started' : 'completed'} sprint "${sprint.name}"` });
  return success(res, legacySprint(sprint), `Sprint ${nextStatus}.`);
}

export const startSprint = asyncHandler((req, res) => transition(req, res, 'active'));
export const completeSprint = asyncHandler((req, res) => transition(req, res, 'completed'));

export const deleteSprint = asyncHandler(async (req, res) => {
  const sprint = await Sprint.findById(req.params.sprintId);
  if (!sprint) throw new AppError(404, 'NOT_FOUND', 'Sprint not found.');
  const { project } = await requireProject(sprint.project, req.user.id, { write: true, manage: true });
  await Task.updateMany({ sprint: sprint.id }, { $set: { sprint: null } });
  await sprint.deleteOne();
  await recordActivity({ organization: project.organization, project: project.id, actor: req.user.id, action: 'deleted', entityType: 'sprint', entityId: sprint.id, summary: `deleted sprint "${sprint.name}"` });
  res.status(204).end();
});
