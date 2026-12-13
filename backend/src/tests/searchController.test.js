import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { validateQuery } from '../middleware/validate.js';
import { globalSearchQuerySchema } from '../validators/domain.js';

const userId = new mongoose.Types.ObjectId();
const organizationId = new mongoose.Types.ObjectId();
const projectId = new mongoose.Types.ObjectId();
const taskId = new mongoose.Types.ObjectId();
const commentId = new mongoose.Types.ObjectId();
const membershipQuery = {
  select: jest.fn().mockReturnThis(),
  lean: jest.fn()
};
const modelMocks = {
  Organization: { collection: { name: 'organizations' } },
  OrganizationMembership: {
    find: jest.fn(),
    aggregate: jest.fn()
  },
  Project: {
    collection: { name: 'projects' },
    aggregate: jest.fn()
  },
  Task: {
    collection: { name: 'tasks' },
    aggregate: jest.fn()
  },
  Comment: {
    aggregate: jest.fn()
  }
};

jest.unstable_mockModule('../models/identity.js', () => ({
  Organization: modelMocks.Organization,
  OrganizationMembership: modelMocks.OrganizationMembership
}));
jest.unstable_mockModule('../models/work.js', () => ({
  Project: modelMocks.Project,
  Task: modelMocks.Task
}));
jest.unstable_mockModule('../models/collaboration.js', () => ({
  Comment: modelMocks.Comment
}));
jest.unstable_mockModule('../services/domainService.js', () => ({
  legacyId: value => String(value?._id || value)
}));

const { globalSearch } = await import('../controllers/searchController.js');

function createApp() {
  const app = express();
  app.use((req, res, next) => {
    req.user = { id: userId.toHexString() };
    next();
  });
  app.get('/search', validateQuery(globalSearchQuerySchema), globalSearch);
  app.use((error, req, res, next) => res.status(error.status || 500).json({
    success: false,
    error: { code: error.code || 'INTERNAL_ERROR', details: error.details || [] }
  }));
  return app;
}

describe('authenticated global search API', () => {
  let app;

  beforeEach(() => {
    jest.clearAllMocks();
    app = createApp();
    modelMocks.OrganizationMembership.find.mockReturnValue(membershipQuery);
    membershipQuery.lean.mockResolvedValue([{ organization: organizationId }]);
    modelMocks.Project.aggregate.mockImplementation(pipeline => pipeline.some(stage => stage.$unwind === '$members')
      ? Promise.resolve([{
        _id: userId,
        name: 'Taylor Teammate',
        email: 'taylor@example.test',
        projects: ['Website Refresh'],
        projectRoles: [{ projectName: 'Website Refresh', role: 'Developer' }],
        _searchScore: 20
      }])
      : Promise.resolve([{
        _id: projectId,
        name: 'Website Refresh',
        description: 'Refresh customer website'
      }]));
    modelMocks.Task.aggregate.mockResolvedValue([{
      _id: taskId,
      title: 'Refresh navigation',
      status: 'In Progress',
      priority: 'High',
      projectId,
      projectName: 'Website Refresh'
    }]);
    modelMocks.OrganizationMembership.aggregate.mockResolvedValue([{
      _id: userId,
      name: 'Taylor Teammate',
      email: 'taylor@example.test',
      organizations: ['Studio'],
      role: 'Member'
    }]);
    modelMocks.Comment.aggregate.mockResolvedValue([{
      _id: commentId,
      content: 'Refresh the header after review',
      taskId,
      taskTitle: 'Refresh navigation',
      projectId,
      projectName: 'Website Refresh',
      createdAt: new Date('2026-01-02T00:00:00Z')
    }]);
  });

  test('returns grouped, relevance-ready results scoped to the user organizations', async () => {
    const response = await request(app).get('/search?q=refresh');

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      query: 'refresh',
      results: {
        projects: [{ id: projectId.toHexString(), name: 'Website Refresh' }],
        tasks: [{ id: taskId.toHexString(), projectId: projectId.toHexString(), status: 'In Progress', priority: 'High' }],
        members: [{ id: userId.toHexString(), email: 'taylor@example.test', organizations: ['Studio'], projects: ['Website Refresh'], projectRoles: [{ projectName: 'Website Refresh', role: 'Developer' }] }],
        comments: [{ id: commentId.toHexString(), taskId: taskId.toHexString(), projectId: projectId.toHexString() }]
      },
      hasMore: { projects: false, tasks: false, members: false, comments: false },
      limit: 5,
      offset: 0
    });

    const projectMatch = modelMocks.Project.aggregate.mock.calls[0][0][0].$match;
    expect(projectMatch.organization.$in.map(String)).toEqual([organizationId.toHexString()]);
    expect(projectMatch.$or).toEqual(expect.arrayContaining([
      { owner: userId },
      { 'members.user': userId },
      { visibility: 'Organization' }
    ]));
    const commentMatch = modelMocks.Comment.aggregate.mock.calls[0][0][0].$match;
    expect(commentMatch.isHidden).toEqual({ $ne: true });
    expect(modelMocks.Task.aggregate).toHaveBeenCalled();
    const projectMemberPipeline = modelMocks.Project.aggregate.mock.calls.find(([pipeline]) => pipeline.some(stage => stage.$unwind === '$members'))[0];
    expect(projectMemberPipeline[0].$match.organization.$in.map(String)).toEqual([organizationId.toHexString()]);
    expect(projectMemberPipeline[0].$match.$or).toEqual(expect.arrayContaining([
      { owner: userId },
      { 'members.user': userId },
      { visibility: 'Organization' }
    ]));
  });

  test('searches only the requested category and returns additional-page metadata', async () => {
    modelMocks.Project.aggregate.mockResolvedValue(Array.from({ length: 3 }, (_, index) => ({
      _id: new mongoose.Types.ObjectId(),
      name: `Project ${index}`,
      description: ''
    })));

    const response = await request(app).get('/search?q=project&type=projects&limit=2&offset=2');

    expect(response.status).toBe(200);
    expect(response.body.data.results.projects).toHaveLength(2);
    expect(response.body.data.hasMore.projects).toBe(true);
    expect(modelMocks.Task.aggregate).not.toHaveBeenCalled();
    expect(modelMocks.OrganizationMembership.aggregate).not.toHaveBeenCalled();
    expect(modelMocks.Comment.aggregate).not.toHaveBeenCalled();
    expect(modelMocks.Project.aggregate.mock.calls[0][0]).toContainEqual({ $skip: 2 });
  });

  test('returns empty groups without database searches for a blank query', async () => {
    const response = await request(app).get('/search?q=%20%20');

    expect(response.status).toBe(200);
    expect(response.body.data.results).toEqual({ projects: [], tasks: [], members: [], comments: [] });
    expect(modelMocks.OrganizationMembership.find).not.toHaveBeenCalled();
  });

  test.each([
    `q=${'x'.repeat(121)}`,
    `q=${Array(10).fill('word').join('%20')}`,
    'q=valid&limit=11',
    'q=valid&offset=101',
    'q=valid&type=other'
  ])('rejects invalid search query parameters (%s)', async query => {
    const response = await request(app).get(`/search?${query}`);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(modelMocks.OrganizationMembership.find).not.toHaveBeenCalled();
  });

  test('returns empty groups when the authenticated user has no active organizations', async () => {
    membershipQuery.lean.mockResolvedValue([]);

    const response = await request(app).get('/search?q=confidential');

    expect(response.status).toBe(200);
    expect(response.body.data.results).toEqual({ projects: [], tasks: [], members: [], comments: [] });
    expect(modelMocks.Project.aggregate).not.toHaveBeenCalled();
    expect(modelMocks.Task.aggregate).not.toHaveBeenCalled();
    expect(modelMocks.OrganizationMembership.aggregate).not.toHaveBeenCalled();
    expect(modelMocks.Comment.aggregate).not.toHaveBeenCalled();
  });
});
