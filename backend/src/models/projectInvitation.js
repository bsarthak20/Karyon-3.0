import mongoose from 'mongoose';
import { PROJECT_ROLES } from '../constants/domain.js';

const { Schema, model } = mongoose;

const projectInvitationSchema = new Schema({
  // project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  // organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  inviter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  recipientEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },
  proposedRole: { type: String, enum: PROJECT_ROLES, required: true },
  status: { type: String, enum: ['pending', 'accepted', 'declined', 'cancelled', 'expired'], default: 'pending', index: true },
  expiresAt: { type: Date, required: true },
  respondedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  revokedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true, toJSON: { virtuals: true, transform: (_, value) => {
  value.id = String(value._id);
  delete value._id;
  delete value.__v;
  return value;
} } });

projectInvitationSchema.index(
  { project: 1, recipient: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
projectInvitationSchema.index({ recipient: 1, createdAt: -1 });
projectInvitationSchema.index({ inviter: 1, project: 1, status: 1 });

export const ProjectInvitation = model('ProjectInvitation', projectInvitationSchema);
