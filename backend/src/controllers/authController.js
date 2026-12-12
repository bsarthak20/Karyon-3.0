import bcrypt from 'bcryptjs';
import { OrganizationMembership, RefreshSession, User } from '../models/identity.js';
import { AppError, asyncHandler, success } from '../utils/errors.js';
import { authenticate, getUserOrganizations, registerUser, revokeAllSessions, revokeSession, rotateSession, serializeUser } from '../services/sessionService.js';
import { hashToken } from '../utils/security.js';

export const register = asyncHandler(async (req, res) => {
  const result = await registerUser(req.validatedBody, req, res);
  success(res, result, 'Your workspace is ready.', 201);
});

export const login = asyncHandler(async (req, res) => {
  const user = await authenticate(req.validatedBody, req, res);
  const organizations = await getUserOrganizations(user.id);
  success(res, { user, organizations }, 'Signed in successfully.');
});

export const refresh = asyncHandler(async (req, res) => {
  const user = await rotateSession(req, res);
  success(res, { user }, 'Session refreshed.');
});

export const logout = asyncHandler(async (req, res) => {
  await revokeSession(req, res);
  success(res, null, 'Signed out successfully.');
});

export const logoutAll = asyncHandler(async (req, res) => {
  await revokeAllSessions(req.user.id, res);
  success(res, null, 'All sessions have been revoked.');
});

export const me = asyncHandler(async (req, res) => {
  const [user, organizations] = await Promise.all([
    Promise.resolve(serializeUser(req.user)),
    getUserOrganizations(req.user.id)
  ]);
  success(res, { user, organizations });
});

export const updateMe = asyncHandler(async (req, res) => {
  const fields = req.validatedBody;
  if (fields.name !== undefined) req.user.name = fields.name.trim();
  if (fields.jobTitle !== undefined) req.user.jobTitle = fields.jobTitle.trim();
  if (fields.preferences !== undefined) req.user.preferences = fields.preferences;
  if (fields.notificationPreferences !== undefined) req.user.notificationPreferences = fields.notificationPreferences;
  await req.user.save();
  success(res, { user: serializeUser(req.user) }, 'Profile updated.');
});

export const changePassword = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!await bcrypt.compare(req.validatedBody.currentPassword, user.passwordHash)) {
    throw new AppError(400, 'CURRENT_PASSWORD_INVALID', 'Current password is incorrect.');
  }
  user.passwordHash = await bcrypt.hash(req.validatedBody.newPassword, 12);
  await user.save();
  await RefreshSession.updateMany({ user: user.id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await revokeSession(req, res);
  success(res, null, 'Password changed. Please sign in again.');
});

export const organizations = asyncHandler(async (req, res) => {
  const data = await getUserOrganizations(req.user.id);
  success(res, data);
});
