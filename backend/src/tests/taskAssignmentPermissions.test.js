import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { validateBody } from '../middleware/validate.js';
import { taskAssigneeSchema, taskCreateSchema } from '../validators/domain.js';

const juniorId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const managerId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const projectId = 'cccccccccccccccccccccccc';
const taskId = 'dddddddddddddddddddddddd';
const userMock = { exists: jest.fn() };
const taskMock = { create: jest.fn(), countDocuments: jest.fn() };
const activityMock = { create: jest.fn() };
const serviceMocks = {
  createNotification: jest.fn(),
  legacyTask: task => {
    const doc = task.toObject ? task.toObject() : task;
    return { id: String(doc.id), projectId: String(doc.project), title: doc.title, assigneeId: doc.assignee ? String(doc.assignee) : '' };
  },
  recordActivity: jest.fn(),
  requireProject: jest.fn(),
  requireTask: jest.fn()
};

jest.unstable_mockModule('../models/identity.js', () => ({ User: userMock }));
jest.unstable_mockModule('../models/collaboration.js', () => ({ ActivityLog: activityMock, Comment: {} }));
jest.unstable_mockModule('../models/work.js', () => ({ Sprint: {}, Task: taskMock }));
jest.unstable_mockModule('../services/domainService.js', () => serviceMocks);

const tasks = await import('../controllers/taskController.js');

let project;
let storedTask;
let app;

beforeEach(() => {
  jest.clearAllMocks();
  project = {
    id: projectId,
    organization: 'eeeeeeeeeeeeeeeeeeeeeeee',
    owner: managerId,
    members: [
      { user: juniorId, role: 'Developer' },
      { user: managerId, role: 'Project Manager' },
      { user: 'ffffffffffffffffffffffff', role: 'Developer' }
    ]
  };
  storedTask = {
    id: taskId,
    project: projectId,
    organization: project.organization,
    title: 'Ship invitation workflow',
    assignee: null,
    status: 'To Do',
    save: jest.fn().mockResolvedValue(undefined),
    toObject() {
      return this;
    }
  };
  userMock.exists.mockResolvedValue(true);
  taskMock.create.mockImplementation(async document => Object.assign({ ...storedTask }, document));
  taskMock.countDocuments.mockResolvedValue(0);
  serviceMocks.requireProject.mockImplementation(async (id, actorId, options) => {
    if (options?.manage && String(actorId) !== managerId) {
      throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' });
    }
    return { project };
  });
  serviceMocks.requireTask.mockImplementation(async (id, actorId, options) => {
    if (options?.manage && String(actorId) !== managerId) {
      throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' });
    }
    return { task: storedTask, project };
  });
  serviceMocks.recordActivity.mockResolvedValue(undefined);
  serviceMocks.createNotification.mockResolvedValue(undefined);

  app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = { id: req.get('x-user-id') || juniorId, name: 'Workspace member' };
    req.validatedBody = req.body;
    next();
  });
  app.post('/projects/:projectId/tasks', validateBody(taskCreateSchema), tasks.createTask);
  app.patch('/tasks/:taskId/assignee', validateBody(taskAssigneeSchema), tasks.changeAssignee);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ code: error.code, message: error.message }));
});

describe('task assignment authorization endpoints', () => {
  test('a junior developer may create an unassigned task', async () => {
    const response = await request(app)
      .post(`/projects/${projectId}/tasks`)
      .set('x-user-id', juniorId)
      .send({ title: 'Unassigned work' })
      .expect(201);

    expect(response.body.data.assigneeId).toBe('');
    expect(serviceMocks.requireProject).toHaveBeenCalledWith(projectId, juniorId, { write: true, manage: false });
  });

  test('a junior developer cannot create an assigned task', async () => {
    await request(app)
      .post(`/projects/${projectId}/tasks`)
      .set('x-user-id', juniorId)
      .send({ title: 'Assigned work', assigneeId: 'ffffffffffffffffffffffff' })
      .expect(403);

    expect(taskMock.create).not.toHaveBeenCalled();
  });

  test('a senior project manager can create an assigned task for a project member', async () => {
    const response = await request(app)
      .post(`/projects/${projectId}/tasks`)
      .set('x-user-id', managerId)
      .send({ title: 'Assigned work', assigneeId: juniorId })
      .expect(201);

    expect(taskMock.create).toHaveBeenCalledWith(expect.objectContaining({ assignee: juniorId }));
    expect(response.body.data.assigneeId).toBe(juniorId);
  });

  test('a junior developer cannot reassign a task through the direct endpoint', async () => {
    await request(app)
      .patch(`/tasks/${taskId}/assignee`)
      .set('x-user-id', juniorId)
      .send({ assigneeId: 'ffffffffffffffffffffffff' })
      .expect(403);

    expect(storedTask.save).not.toHaveBeenCalled();
  });

  test('a senior project manager can reassign or unassign a task', async () => {
    storedTask.assignee = juniorId;
    const reassigned = await request(app)
      .patch(`/tasks/${taskId}/assignee`)
      .set('x-user-id', managerId)
      .send({ assigneeId: 'ffffffffffffffffffffffff' })
      .expect(200);
    expect(reassigned.body.data.assigneeId).toBe('ffffffffffffffffffffffff');

    const unassigned = await request(app)
      .patch(`/tasks/${taskId}/assignee`)
      .set('x-user-id', managerId)
      .send({ assigneeId: '' })
      .expect(200);
    expect(unassigned.body.data.assigneeId).toBe('');
  });
});
