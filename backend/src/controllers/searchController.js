import mongoose from 'mongoose';
import { Organization, OrganizationMembership } from '../models/identity.js';
import { Comment } from '../models/collaboration.js';
import { Project, Task } from '../models/work.js';
import { asyncHandler, success } from '../utils/errors.js';
import { legacyId } from '../services/domainService.js';

const TYPES = ['projects', 'tasks', 'members', 'comments'];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textMatcher(fields, terms) {
  return {
    $and: terms.map(term => ({
      $or: fields.map(field => ({ [field]: { $regex: escapeRegex(term), $options: 'i' } }))
    }))
  };
}

function scoreExpression(fields, query, terms) {
  const scoreField = field => {
    const text = { $toLower: { $ifNull: [`$${field}`, ''] } };
    return {
      $add: [
        { $cond: [{ $eq: [text, query] }, 1000, 0] },
        { $cond: [{ $eq: [{ $indexOfCP: [text, query] }, 0] }, 300, 0] },
        { $cond: [{ $gte: [{ $indexOfCP: [text, query] }, 0] }, 100, 0] },
        ...terms.map(term => ({
          $cond: [{ $regexMatch: { input: text, regex: escapeRegex(term) } }, 10, 0]
        }))
      ]
    };
  };
  return { $add: fields.map(scoreField) };
}

function projectAccessMatch(userId, organizationIds, prefix = '') {
  const field = name => prefix ? `${prefix}.${name}` : name;
  return {
    [field('organization')]: { $in: organizationIds },
    [field('archivedAt')]: null,
    $or: [
      { [field('owner')]: userId },
      { [field('members.user')]: userId },
      { [field('visibility')]: 'Organization' }
    ]
  };
}

function pageResult(rows, limit, map) {
  return {
    items: rows.slice(0, limit).map(map),
    hasMore: rows.length > limit
  };
}

function shortDescription(description = '') {
  return description.length > 180 ? `${description.slice(0, 177)}...` : description;
}

function commentExcerpt(content, terms) {
  const lower = content.toLowerCase();
  const firstMatch = terms.reduce((earliest, term) => {
    const index = lower.indexOf(term);
    return index < 0 ? earliest : Math.min(earliest, index);
  }, content.length);
  if (content.length <= 180) return content;
  const start = Math.max(0, firstMatch - 65);
  const end = Math.min(content.length, start + 160);
  return `${start ? '...' : ''}${content.slice(start, end)}${end < content.length ? '...' : ''}`;
}

async function findAccessibleProjects(userId, organizationIds, query, terms, limit, offset) {
  const rows = await Project.aggregate([
    {
      $match: {
        ...projectAccessMatch(userId, organizationIds),
        ...textMatcher(['name', 'description'], terms)
      }
    },
    { $addFields: { _searchScore: scoreExpression(['name', 'description'], query, terms) } },
    { $sort: { _searchScore: -1, createdAt: -1, _id: 1 } },
    { $skip: offset },
    { $limit: limit + 1 },
    { $project: { _id: 1, name: 1, description: 1 } }
  ]);
  return pageResult(rows, limit, project => ({
    id: legacyId(project._id),
    name: project.name,
    description: shortDescription(project.description)
  }));
}

async function findAccessibleTasks(userId, organizationIds, query, terms, limit, offset) {
  const rows = await Task.aggregate([
    {
      $match: {
        organization: { $in: organizationIds },
        archivedAt: null,
        ...textMatcher(['title', 'description'], terms)
      }
    },
    {
      $lookup: {
        from: Project.collection.name,
        localField: 'project',
        foreignField: '_id',
        as: 'searchProject'
      }
    },
    { $unwind: '$searchProject' },
    { $match: projectAccessMatch(userId, organizationIds, 'searchProject') },
    { $addFields: { _searchScore: scoreExpression(['title', 'description'], query, terms) } },
    { $sort: { _searchScore: -1, createdAt: -1, _id: 1 } },
    { $skip: offset },
    { $limit: limit + 1 },
    {
      $project: {
        _id: 1,
        title: 1,
        status: 1,
        priority: 1,
        projectId: '$searchProject._id',
        projectName: '$searchProject.name'
      }
    }
  ]);
  return pageResult(rows, limit, task => ({
    id: legacyId(task._id),
    title: task.title,
    projectId: legacyId(task.projectId),
    projectName: task.projectName,
    status: task.status,
    priority: task.priority
  }));
}

async function findOrganizationMembers(userId, organizationIds, query, terms, limit, offset) {
  const fetchLimit = offset + limit + 1;
  const [organizationMembers, projectMembers] = await Promise.all([
    OrganizationMembership.aggregate([
      { $match: { organization: { $in: organizationIds }, status: 'active' } },
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'searchUser'
        }
      },
      { $unwind: '$searchUser' },
      { $match: textMatcher(['searchUser.name', 'searchUser.email'], terms) },
      {
        $lookup: {
          from: Organization.collection.name,
          localField: 'organization',
          foreignField: '_id',
          as: 'searchOrganization'
        }
      },
      { $unwind: '$searchOrganization' },
      {
        $group: {
          _id: '$searchUser._id',
          name: { $first: '$searchUser.name' },
          email: { $first: '$searchUser.email' },
          organizations: { $addToSet: '$searchOrganization.name' },
          role: { $first: '$role' },
          _searchScore: { $max: scoreExpression(['searchUser.name', 'searchUser.email'], query, terms) }
        }
      },
      { $sort: { _searchScore: -1, name: 1, _id: 1 } },
      { $limit: fetchLimit },
      { $project: { _id: 1, name: 1, email: 1, organizations: 1, role: 1, _searchScore: 1 } }
    ]),
    Project.aggregate([
      { $match: projectAccessMatch(userId, organizationIds) },
      { $unwind: '$members' },
      {
        $lookup: {
          from: 'users',
          localField: 'members.user',
          foreignField: '_id',
          as: 'searchUser'
        }
      },
      { $unwind: '$searchUser' },
      { $match: textMatcher(['searchUser.name', 'searchUser.email'], terms) },
      {
        $group: {
          _id: '$searchUser._id',
          name: { $first: '$searchUser.name' },
          email: { $first: '$searchUser.email' },
          projects: { $addToSet: '$name' },
          projectRoles: { $addToSet: { projectName: '$name', role: '$members.role' } },
          _searchScore: { $max: scoreExpression(['searchUser.name', 'searchUser.email'], query, terms) }
        }
      },
      { $sort: { _searchScore: -1, name: 1, _id: 1 } },
      { $limit: fetchLimit },
      { $project: { _id: 1, name: 1, email: 1, projects: 1, projectRoles: 1, _searchScore: 1 } }
    ])
  ]);
  const combined = new Map();
  for (const member of organizationMembers) {
    combined.set(String(member._id), {
      ...member,
      projects: [],
      projectRoles: []
    });
  }
  for (const member of projectMembers) {
    const key = String(member._id);
    const existing = combined.get(key);
    combined.set(key, {
      ...existing,
      ...member,
      organizations: existing?.organizations || [],
      projects: [...new Set([...(existing?.projects || []), ...member.projects])],
      projectRoles: [...(existing?.projectRoles || []), ...member.projectRoles],
      role: existing?.role || member.projectRoles[0]?.role
    });
  }
  const rows = [...combined.values()]
    .sort((left, right) =>
      right._searchScore - left._searchScore ||
      left.name.localeCompare(right.name) ||
      String(left._id).localeCompare(String(right._id))
    )
    .slice(offset, offset + limit + 1);
  return pageResult(rows, limit, member => ({
    id: legacyId(member._id),
    name: member.name,
    email: member.email,
    organizations: member.organizations,
    projects: member.projects,
    projectRoles: member.projectRoles,
    role: member.role
  }));
}

async function findAccessibleComments(userId, organizationIds, query, terms, limit, offset) {
  const rows = await Comment.aggregate([
    {
      $match: {
        organization: { $in: organizationIds },
        isHidden: { $ne: true },
        ...textMatcher(['content'], terms)
      }
    },
    {
      $lookup: {
        from: Project.collection.name,
        localField: 'project',
        foreignField: '_id',
        as: 'searchProject'
      }
    },
    { $unwind: '$searchProject' },
    { $match: projectAccessMatch(userId, organizationIds, 'searchProject') },
    {
      $lookup: {
        from: Task.collection.name,
        localField: 'task',
        foreignField: '_id',
        as: 'searchTask'
      }
    },
    { $unwind: '$searchTask' },
    {
      $match: {
        $expr: {
          $and: [
            { $eq: ['$searchTask.project', '$searchProject._id'] },
            { $eq: [{ $ifNull: ['$searchTask.archivedAt', null] }, null] }
          ]
        }
      }
    },
    { $addFields: { _searchScore: scoreExpression(['content'], query, terms) } },
    { $sort: { _searchScore: -1, createdAt: -1, _id: 1 } },
    { $skip: offset },
    { $limit: limit + 1 },
    {
      $project: {
        _id: 1,
        content: 1,
        createdAt: 1,
        taskId: '$searchTask._id',
        taskTitle: '$searchTask.title',
        projectId: '$searchProject._id',
        projectName: '$searchProject.name'
      }
    }
  ]);
  return pageResult(rows, limit, comment => ({
    id: legacyId(comment._id),
    taskId: legacyId(comment.taskId),
    taskTitle: comment.taskTitle,
    projectId: legacyId(comment.projectId),
    projectName: comment.projectName,
    excerpt: commentExcerpt(comment.content, terms),
    createdAt: comment.createdAt
  }));
}

const SEARCHERS = {
  projects: findAccessibleProjects,
  tasks: findAccessibleTasks,
  members: findOrganizationMembers,
  comments: findAccessibleComments
};

function emptyResults() {
  return Object.fromEntries(TYPES.map(type => [type, []]));
}

export const globalSearch = asyncHandler(async (req, res) => {
  const { q, type, limit, offset } = req.validatedQuery;
  const query = q.toLowerCase();
  const terms = query.split(/\s+/).filter(Boolean);
  if (!terms.length) {
    return success(res, {
      query,
      results: emptyResults(),
      hasMore: Object.fromEntries(TYPES.map(item => [item, false])),
      limit,
      offset
    });
  }

  const userId = new mongoose.Types.ObjectId(req.user.id);
  const memberships = await OrganizationMembership.find({ user: userId, status: 'active' })
    .select('organization')
    .lean();
  const organizationIds = memberships.map(item => item.organization);
  if (!organizationIds.length) {
    return success(res, {
      query,
      results: emptyResults(),
      hasMore: Object.fromEntries(TYPES.map(item => [item, false])),
      limit,
      offset
    });
  }

  const selectedTypes = type ? [type] : TYPES;
  const found = await Promise.all(selectedTypes.map(async searchType => [
    searchType,
    await SEARCHERS[searchType](userId, organizationIds, query, terms, limit, offset)
  ]));
  const results = emptyResults();
  const hasMore = Object.fromEntries(TYPES.map(item => [item, false]));
  for (const [searchType, page] of found) {
    results[searchType] = page.items;
    hasMore[searchType] = page.hasMore;
  }
  success(res, { query, results, hasMore, limit, offset });
});
