import { describe, expect, test } from '@jest/globals';
import { Types } from 'mongoose';
import { Task } from '../models/work.js';
import {
  legacyActivity, legacyComment, legacyFile, legacyNotification, legacyProject, legacySprint, legacyTask, legacyUser
} from '../services/domainService.js';

describe('domain models and legacy API serializers', () => {
  test('task model defaults assignee to null for an unassigned task', async () => {
    const task = new Task({
      title: 'Unassigned task',
      organization: new Types.ObjectId(),
      project: new Types.ObjectId(),
      creator: new Types.ObjectId()
    });

    await expect(task.validate()).resolves.toBeUndefined();
    expect(task.assignee).toBeNull();
    expect(legacyTask(task).assigneeId).toBe('');
  });

  test('serializes raw ObjectIds as hexadecimal strings in every related field', () => {
    const userId = new Types.ObjectId();
    const organizationId = new Types.ObjectId();
    const projectId = new Types.ObjectId();
    const taskId = new Types.ObjectId();
    const sprintId = new Types.ObjectId();
    const fileId = new Types.ObjectId();
    const createdAt = new Date('2026-10-28T00:00:00.000Z');

    expect(legacyUser({ _id: userId, name: 'Member' }).id).toBe(userId.toHexString());
    expect(legacyProject({
      _id: projectId, organization: organizationId, owner: userId,
      members: [{ user: userId, role: 'Developer' }], createdAt
    })).toMatchObject({
      id: projectId.toHexString(),
      orgId: organizationId.toHexString(),
      ownerId: userId.toHexString(),
      members: [{ userId: userId.toHexString(), role: 'Developer' }]
    });
    expect(legacyTask({
      _id: taskId, project: projectId, assignee: userId, sprint: sprintId, createdAt
    })).toMatchObject({
      id: taskId.toHexString(), projectId: projectId.toHexString(),
      assigneeId: userId.toHexString(), sprintId: sprintId.toHexString()
    });
    expect(legacySprint({
      _id: sprintId, project: projectId, tasks: [taskId], createdAt
    })).toMatchObject({ id: sprintId.toHexString(), projectId: projectId.toHexString(), taskIds: [taskId.toHexString()] });
    expect(legacyComment({
      _id: new Types.ObjectId(), task: taskId, author: userId, content: 'Comment', createdAt
    })).toMatchObject({ taskId: taskId.toHexString(), userId: userId.toHexString() });
    expect(legacyNotification({
      _id: new Types.ObjectId(), recipient: userId, relatedProject: projectId, relatedTask: taskId, createdAt
    })).toMatchObject({
      userId: userId.toHexString(),
      link: { projectId: projectId.toHexString(), taskId: taskId.toHexString() }
    });
    expect(legacyActivity({
      _id: new Types.ObjectId(), project: projectId, summary: 'Updated', createdAt
    })).toMatchObject({ projectId: projectId.toHexString() });
    expect(legacyFile({
      _id: fileId, project: projectId, task: taskId, originalFilename: 'file.txt', createdAt
    })).toMatchObject({
      projectId: projectId.toHexString(), taskId: taskId.toHexString(),
      downloadUrl: `/api/v1/files/${fileId.toHexString()}/download`
    });
  });
});
