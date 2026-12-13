import { z } from 'zod';
import { TASK_PRIORITIES, TASK_STATUSES, PROJECT_ROLES } from '../constants/domain.js';

const date = z.union([z.string().date(), z.literal('')]).optional();
export const projectCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(5000).optional().default(''),
  startDate: date,
  deadline: date,
  visibility: z.enum(['Team', 'Private', 'Organization']).default('Team')
}).strict();
export const projectUpdateSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(5000).optional(),
  startDate: date,
  deadline: date,
  visibility: z.enum(['Team', 'Private', 'Organization']).optional(),
  status: z.enum(['active', 'completed']).optional()
}).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required.');
export const taskCreateSchema = z.object({
  title: z.string().trim().min(1).max(240),
  description: z.string().trim().max(10000).optional().default(''),
  category: z.string().trim().max(80).optional().default('General'),
  assigneeId: z.string().optional().default(''),
  priority: z.enum(TASK_PRIORITIES).default('Medium'),
  deadline: date,
  status: z.enum(TASK_STATUSES).default('To Do'),
  labels: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([])
}).strict();
export const taskUpdateSchema = z.object({
  title: z.string().trim().min(1).max(240).optional(),
  description: z.string().trim().max(10000).optional(),
  category: z.string().trim().max(80).optional(),
  assigneeId: z.string().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  deadline: date,
  labels: z.array(z.string().trim().min(1).max(40)).max(20).optional()
}).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required.');
export const taskStatusSchema = z.object({ status: z.enum(TASK_STATUSES) }).strict();
export const taskPositionSchema = z.object({
  position: z.number().finite().min(0),
  status: z.enum(TASK_STATUSES).optional()
}).strict();
export const taskAssigneeSchema = z.object({ assigneeId: z.string().max(64).optional().default('') }).strict();
export const taskListQuerySchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assignee: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  label: z.string().trim().min(1).max(40).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(100)
}).strict();
export const globalSearchQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  type: z.enum(['projects', 'tasks', 'members', 'comments']).optional(),
  limit: z.coerce.number().int().min(1).max(10).optional().default(5),
  offset: z.coerce.number().int().min(0).max(100).optional().default(0)
}).strict().refine(value => !value.q || value.q.split(/\s+/).filter(Boolean).length <= 8, {
  message: 'Search query must contain no more than 8 words.',
  path: ['q']
});
export const sprintCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  startDate: z.string().date(),
  endDate: z.string().date(),
  taskIds: z.array(z.string()).max(200).optional().default([])
}).strict().refine(value => value.endDate >= value.startDate, { message: 'Sprint end date must be on or after its start date.', path: ['endDate'] });
export const sprintUpdateSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  startDate: z.string().date().optional(),
  endDate: z.string().date().optional(),
  taskIds: z.array(z.string()).max(200).optional()
}).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required.');
export const commentCreateSchema = z.object({ content: z.string().trim().min(1).max(5000) }).strict();
export const organizationCreateSchema = z.object({ name: z.string().trim().min(1).max(120) }).strict();
export const organizationMemberUpdateSchema = z.object({ role: z.enum(['Admin', 'Member', 'Viewer']) }).strict();
export const teamCreateSchema = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(2000).optional().default(''), memberIds: z.array(z.string()).max(100).optional().default([]) }).strict();
export const teamUpdateSchema = z.object({ name: z.string().trim().min(1).max(120).optional(), description: z.string().trim().max(2000).optional(), memberIds: z.array(z.string()).max(100).optional() }).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required.');
export const teamMemberSchema = z.object({ userId: z.string().min(1) }).strict();
export const memberAddSchema = z.object({ email: z.string().trim().email(), role: z.enum(PROJECT_ROLES).default('Developer') }).strict();
export const projectInvitationCreateSchema = memberAddSchema;
export const organizationInvitationCreateSchema = z.object({ email: z.string().trim().email() }).strict();
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
export const projectLeaveSchema = z.object({ managerId: objectId.optional() }).strict().default({});
export const projectManagerTransferSchema = z.object({ managerId: objectId }).strict();
export const organizationLeaveSchema = z.object({
  ownerTransferUserId: objectId.optional(),
  adminTransferUserId: objectId.optional(),
  projectTransfers: z.array(z.object({ projectId: objectId, managerId: objectId }).strict()).max(100).optional().default([])
}).strict().default({});
export const organizationOwnershipTransferSchema = z.object({ userId: objectId }).strict();
