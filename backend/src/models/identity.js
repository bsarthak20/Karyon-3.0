import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const timestamps = { timestamps: true, toJSON: { virtuals: true, transform: (_, value) => { value.id = String(value._id); delete value._id; delete value.__v; delete value.passwordHash; delete value.tokenHash; return value; } } };

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  avatar: { type: String, default: '' },
  jobTitle: { type: String, trim: true, maxlength: 80, default: '' },
  preferences: { type: Schema.Types.Mixed, default: () => ({}) },
  notificationPreferences: { type: Schema.Types.Mixed, default: () => ({}) },
  status: { type: String, enum: ['active', 'disabled'], default: 'active' },
  emailVerified: { type: Boolean, default: false },
  lastLoginAt: { type: Date, default: null }
}, timestamps);

const organizationSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  description: { type: String, default: '', maxlength: 2000 },
  logo: { type: String, default: '' },
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  settings: { type: Schema.Types.Mixed, default: () => ({}) }
}, timestamps);

const membershipSchema = new Schema({
  organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  role: { type: String, enum: ['Owner', 'Admin', 'Member', 'Viewer'], default: 'Member' },
  status: { type: String, enum: ['invited', 'active', 'suspended', 'removed'], default: 'active' },
  invitedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  joinedAt: { type: Date, default: Date.now }
}, timestamps);
membershipSchema.index({ organization: 1, user: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
membershipSchema.index({ organization: 1, status: 1, user: 1 });

const refreshSessionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true, select: false },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  userAgent: { type: String, maxlength: 500, default: '' },
  ipAddress: { type: String, maxlength: 100, default: '' }
}, { timestamps: true });
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const User = model('User', userSchema);
export const Organization = model('Organization', organizationSchema);
export const OrganizationMembership = model('OrganizationMembership', membershipSchema);
export const RefreshSession = model('RefreshSession', refreshSessionSchema);
