import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const timestamps = { timestamps: true, toJSON: { virtuals: true, transform: (_, value) => { value.id = String(value._id); delete value._id; delete value.__v; return value; } } };
const commentSchema = new Schema({
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  task: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
  author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  content: { type: String, required: true, trim: true, maxlength: 5000 },
  mentions: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  isHidden: { type: Boolean, default: false }
}, timestamps);
commentSchema.index({ task: 1, createdAt: 1 });
commentSchema.index({ organization: 1, isHidden: 1, createdAt: -1 });

const notificationSchema = new Schema({
  recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  type: { type: String, required: true, maxlength: 40 },
  title: { type: String, required: true, maxlength: 180 },
  message: { type: String, required: true, maxlength: 1000 },
  relatedProject: { type: Schema.Types.ObjectId, ref: 'Project', default: null },
  relatedTask: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  readAt: { type: Date, default: null }
}, timestamps);
notificationSchema.index({ recipient: 1, createdAt: -1 });

const activitySchema = new Schema({
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  task: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, required: true, maxlength: 100 },
  entityType: { type: String, required: true, maxlength: 40 },
  entityId: { type: Schema.Types.ObjectId, required: true },
  summary: { type: String, required: true, maxlength: 1000 },
  metadata: { type: Schema.Types.Mixed, default: () => ({}) }
}, { timestamps: { createdAt: true, updatedAt: false }, toJSON: { virtuals: true, transform: (_, value) => { value.id = String(value._id); delete value._id; delete value.__v; return value; } } });
activitySchema.index({ project: 1, createdAt: -1 });

const fileSchema = new Schema({
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  task: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  originalFilename: { type: String, required: true, maxlength: 255 },
  storageKey: { type: String, required: true, unique: true },
  mimeType: { type: String, required: true, maxlength: 120 },
  size: { type: Number, required: true, min: 1 },
  uploader: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: { createdAt: true, updatedAt: false }, toJSON: { virtuals: true, transform: (_, value) => { value.id = String(value._id); delete value._id; delete value.__v; return value; } } });
fileSchema.index({ project: 1, createdAt: -1 });

export const Comment = model('Comment', commentSchema);
export const Notification = model('Notification', notificationSchema);
export const ActivityLog = model('ActivityLog', activitySchema);
export const ProjectFile = model('ProjectFile', fileSchema);
