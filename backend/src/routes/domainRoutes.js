import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { getConfig } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody, validateObjectIdParam, validateQuery } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import * as auth from '../controllers/authController.js';
import * as workspace from '../controllers/workspaceController.js';
import * as membership from '../controllers/membershipController.js';
import * as invitations from '../controllers/projectInvitationController.js';
import * as tasks from '../controllers/taskController.js';
import * as sprints from '../controllers/sprintController.js';
import * as collaboration from '../controllers/collaborationController.js';
import * as search from '../controllers/searchController.js';
import { uploadDirectory } from '../controllers/collaborationController.js';
import {
  commentCreateSchema, globalSearchQuerySchema, organizationInvitationCreateSchema, organizationCreateSchema, organizationLeaveSchema, organizationMemberUpdateSchema,
  organizationOwnershipTransferSchema, projectCreateSchema, projectInvitationCreateSchema, projectLeaveSchema, projectManagerTransferSchema, projectUpdateSchema,
  sprintCreateSchema, sprintUpdateSchema, taskAssigneeSchema, taskCreateSchema, taskListQuerySchema, taskPositionSchema, taskStatusSchema, taskUpdateSchema,
  teamCreateSchema, teamMemberSchema, teamUpdateSchema
} from '../validators/domain.js';

const router = Router();
router.use(requireAuth);
router.get('/workspace', workspace.workspace);
router.get('/search', validateQuery(globalSearchQuerySchema), search.globalSearch);

router.get('/organizations', auth.organizations);
router.post('/organizations', validateBody(organizationCreateSchema), workspace.createOrganization);
router.get('/organizations/:organizationId', validateObjectIdParam('organizationId'), workspace.getOrganization);
router.patch('/organizations/:organizationId', validateObjectIdParam('organizationId'), workspace.updateOrganization);
router.get('/organizations/:organizationId/members', validateObjectIdParam('organizationId'), workspace.organizationMembers);
router.patch('/organizations/:organizationId/members/:userId', validateObjectIdParam('organizationId'), validateObjectIdParam('userId'), validateBody(organizationMemberUpdateSchema), workspace.updateOrganizationMember);
router.delete('/organizations/:organizationId/members/:userId', validateObjectIdParam('organizationId'), validateObjectIdParam('userId'), workspace.removeOrganizationMember);
router.post('/organizations/:organizationId/invitations', validateObjectIdParam('organizationId'), validateBody(organizationInvitationCreateSchema), workspace.createOrganizationInvitation);
router.post('/organizations/:organizationId/invitations/accept', validateObjectIdParam('organizationId'), workspace.acceptOrganizationInvitation);
router.post('/organizations/:organizationId/transfer-ownership', validateObjectIdParam('organizationId'), validateBody(organizationOwnershipTransferSchema), membership.transferOrganizationOwnership);
router.post('/organizations/:organizationId/leave', validateObjectIdParam('organizationId'), validateBody(organizationLeaveSchema), membership.leaveOrganization);
router.get('/organizations/:organizationId/projects', validateObjectIdParam('organizationId'), workspace.organizationProjects);
router.post('/organizations/:organizationId/projects', validateObjectIdParam('organizationId'), validateBody(projectCreateSchema), workspace.createProject);
router.get('/organizations/:organizationId/teams', validateObjectIdParam('organizationId'), workspace.listTeams);
router.post('/organizations/:organizationId/teams', validateObjectIdParam('organizationId'), validateBody(teamCreateSchema), workspace.createTeam);
router.patch('/organizations/:organizationId/teams/:teamId', validateObjectIdParam('organizationId'), validateObjectIdParam('teamId'), validateBody(teamUpdateSchema), workspace.updateTeam);
router.get('/teams/:teamId', validateObjectIdParam('teamId'), workspace.getTeam);
router.patch('/teams/:teamId', validateObjectIdParam('teamId'), validateBody(teamUpdateSchema), workspace.updateTeam);
router.delete('/teams/:teamId', validateObjectIdParam('teamId'), workspace.deleteTeam);
router.post('/teams/:teamId/members', validateObjectIdParam('teamId'), validateBody(teamMemberSchema), workspace.addTeamMember);
router.delete('/teams/:teamId/members/:userId', validateObjectIdParam('teamId'), validateObjectIdParam('userId'), workspace.removeTeamMember);

router.get('/projects/:projectId', validateObjectIdParam('projectId'), workspace.getProject);
router.patch('/projects/:projectId', validateObjectIdParam('projectId'), validateBody(projectUpdateSchema), workspace.updateProject);
router.delete('/projects/:projectId', validateObjectIdParam('projectId'), workspace.archiveProject);
router.post('/projects/:projectId/archive', validateObjectIdParam('projectId'), workspace.archiveProject);
router.get('/projects/:projectId/summary', validateObjectIdParam('projectId'), workspace.projectSummary);
router.get('/projects/:projectId/members', validateObjectIdParam('projectId'), workspace.projectMembers);
router.get('/projects/:projectId/invitations', validateObjectIdParam('projectId'), invitations.listProjectInvitations);
router.post('/projects/:projectId/invitations', validateObjectIdParam('projectId'), validateBody(projectInvitationCreateSchema), invitations.createProjectInvitation);
router.post('/projects/:projectId/members', validateObjectIdParam('projectId'), validateBody(projectInvitationCreateSchema), invitations.createProjectInvitation);
router.delete('/projects/:projectId/members/:userId', validateObjectIdParam('projectId'), validateObjectIdParam('userId'), membership.removeProjectMember);
router.post('/projects/:projectId/transfer-manager', validateObjectIdParam('projectId'), validateBody(projectManagerTransferSchema), membership.transferProjectManager);
router.post('/projects/:projectId/leave', validateObjectIdParam('projectId'), validateBody(projectLeaveSchema), membership.leaveProject);
router.get('/invitations', invitations.listRecipientInvitations);
router.post('/invitations/:invitationId/accept', validateObjectIdParam('invitationId'), invitations.acceptProjectInvitation);
router.post('/invitations/:invitationId/decline', validateObjectIdParam('invitationId'), invitations.declineProjectInvitation);
router.delete('/invitations/:invitationId', validateObjectIdParam('invitationId'), invitations.cancelProjectInvitation);
router.get('/projects/:projectId/activity', validateObjectIdParam('projectId'), workspace.projectActivity);
router.get('/projects/:projectId/files', validateObjectIdParam('projectId'), collaboration.projectFiles);
router.post('/projects/:projectId/files', collaboration.authorizeUpload, (req, res, next) => upload.single('file')(req, res, next), collaboration.uploadFile);

router.get('/projects/:projectId/tasks', validateQuery(taskListQuerySchema), tasks.listTasks);
router.post('/projects/:projectId/tasks', validateBody(taskCreateSchema), tasks.createTask);
router.get('/tasks/:taskId', tasks.getTask);
router.patch('/tasks/:taskId', validateBody(taskUpdateSchema), tasks.updateTask);
router.delete('/tasks/:taskId', tasks.deleteTask);
router.patch('/tasks/:taskId/status', validateBody(taskStatusSchema), tasks.changeStatus);
router.patch('/tasks/:taskId/assignee', validateBody(taskAssigneeSchema), tasks.changeAssignee);
router.patch('/tasks/:taskId/position', validateBody(taskPositionSchema), tasks.changePosition);
router.get('/tasks/:taskId/activity', tasks.taskActivity);
router.get('/tasks/:taskId/comments', collaboration.listComments);
router.post('/tasks/:taskId/comments', validateBody(commentCreateSchema), collaboration.addComment);

router.get('/projects/:projectId/sprints', sprints.listSprints);
router.post('/projects/:projectId/sprints', validateBody(sprintCreateSchema), sprints.createSprint);
router.get('/sprints/:sprintId', validateObjectIdParam('sprintId'), sprints.getSprint);
router.patch('/sprints/:sprintId', validateObjectIdParam('sprintId'), validateBody(sprintUpdateSchema), sprints.updateSprint);
router.post('/sprints/:sprintId/start', validateObjectIdParam('sprintId'), sprints.startSprint);
router.post('/sprints/:sprintId/complete', validateObjectIdParam('sprintId'), sprints.completeSprint);
router.delete('/sprints/:sprintId', validateObjectIdParam('sprintId'), sprints.deleteSprint);

router.patch('/comments/:commentId', validateObjectIdParam('commentId'), validateBody(commentCreateSchema), collaboration.updateComment);
router.delete('/comments/:commentId', validateObjectIdParam('commentId'), collaboration.deleteComment);
router.get('/notifications', collaboration.listNotifications);
router.get('/notifications/unread-count', collaboration.unreadCount);
router.patch('/notifications/:notificationId/read', validateObjectIdParam('notificationId'), collaboration.markNotificationRead);
router.patch('/notifications/read-all', collaboration.markAllNotificationsRead);
router.delete('/notifications/:notificationId', validateObjectIdParam('notificationId'), collaboration.deleteNotification);
router.get('/files/:fileId', validateObjectIdParam('fileId'), collaboration.getFile);
router.get('/files/:fileId/download', validateObjectIdParam('fileId'), collaboration.downloadFile);
router.delete('/files/:fileId', validateObjectIdParam('fileId'), collaboration.deleteFile);

const allowedTypes = new Map([
  ['.pdf', new Set(['application/pdf'])],
  ['.png', new Set(['image/png'])],
  ['.jpg', new Set(['image/jpeg'])],
  ['.jpeg', new Set(['image/jpeg'])],
  ['.webp', new Set(['image/webp'])],
  ['.txt', new Set(['text/plain'])],
  ['.csv', new Set(['text/csv', 'application/vnd.ms-excel', 'application/csv'])],
  ['.docx', new Set(['application/vnd.openxmlformats-officedocument.wordprocessingml.document'])],
  ['.xlsx', new Set(['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])],
  ['.pptx', new Set(['application/vnd.openxmlformats-officedocument.presentationml.presentation'])]
]);

const storage = multer.diskStorage({
  destination: async (req, file, callback) => {
    try {
      const directory = uploadDirectory();
      await fs.mkdir(directory, { recursive: true });
      callback(null, directory);
    } catch (error) { callback(error); }
  },
  filename: (req, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({
  storage,
  limits: { fileSize: getConfig().MAX_FILE_SIZE_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const mimes = allowedTypes.get(extension);
    if (!mimes || !mimes.has(file.mimetype)) return callback(new AppError(400, 'INVALID_FILE_TYPE', 'This file type is not allowed.'));
    callback(null, true);
  }
});

export default router;
