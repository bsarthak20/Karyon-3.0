import mongoose from 'mongoose';
import { TASK_PRIORITIES, TASK_STATUSES, SPRINT_STATUSES, PROJECT_ROLES } from '../constants/domain.js';

const { Schema, model } = mongoose;
const timestamps = { timestamps: true, toJSON: { virtuals: true, transform: (_, value) => { value.id = String(value._id); delete value._id; delete value.__v; return value; } } };
const memberSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: PROJECT_ROLES, default: 'Developer' }
}, { _id: false });

// const projectSchema = new Schema({
//   name: { type: String, required: true, trim: true, maxlength: 160 },
//   description: { type: String, default: '', maxlength: 5000 },
//   organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
//   owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
//   members: { type: [memberSchema], default: [] },
//   status: { type: String, enum: ['active', 'completed', 'archived'], default: 'active' },
//   priority: { type: String, enum: TASK_PRIORITIES, default: 'Medium' },
//   startDate: { type: Date, default: null },
//   dueDate: { type: Date, default: null },
//   visibility: { type: String, enum: ['Team', 'Private', 'Organization'], default: 'Team' },
//   archivedAt: { type: Date, default: null }
// }, timestamps);
// projectSchema.index({ organization: 1, archivedAt: 1, name: 1 });
// projectSchema.index({ organization: 1, 'members.user': 1 });

const taskSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 240 },
  description: { type: String, default: '', maxlength: 10000 },
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  creator: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  assignee: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  status: { type: String, enum: TASK_STATUSES, default: 'To Do', index: true },
  priority: { type: String, enum: TASK_PRIORITIES, default: 'Medium' },
  category: { type: String, trim: true, maxlength: 80, default: 'General' },
  labels: { type: [String], default: [] },
  dueDate: { type: Date, default: null, index: true },
  sprint: { type: Schema.Types.ObjectId, ref: 'Sprint', default: null, index: true },
  parentTask: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  position: { type: Number, default: 0 },
  completedAt: { type: Date, default: null },
  archivedAt: { type: Date, default: null }
}, timestamps);
taskSchema.index({ project: 1, status: 1, position: 1 });
taskSchema.index({ organization: 1, createdAt: -1 });
taskSchema.index({ organization: 1, archivedAt: 1, project: 1 });

const sprintSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  goal: { type: String, default: '', maxlength: 2000 },
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: { type: String, enum: SPRINT_STATUSES, default: 'planned' },
  tasks: [{ type: Schema.Types.ObjectId, ref: 'Task' }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, timestamps);
sprintSchema.pre('validate', function validateSprint(next) {
  if (this.startDate && this.endDate && this.endDate < this.startDate) this.invalidate('endDate', 'Sprint end date must be on or after its start date.');
  next();
});

const teamSchema = new Schema({
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 2000 },
  members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, timestamps);
teamSchema.index({ organization: 1, name: 1 }, { unique: true });

export const Project = model('Project', projectSchema);
export const Task = model('Task', taskSchema);
export const Sprint = model('Sprint', sprintSchema);
export const Team = model('Team', teamSchema);
