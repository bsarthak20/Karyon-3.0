import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Organization, OrganizationMembership, RefreshSession, User } from '../models/identity.js';
import { createAccessToken, cookieOptions, durationToMs, hashToken } from '../utils/security.js';
import { AppError } from '../utils/errors.js';
import { getConfig } from '../config/env.js';

// function safeUser(user) {
//   return {
//     id: String(user.id),
//     name: user.name,
//     email: user.email,
//     role: user.jobTitle || 'Member',
//     jobTitle: user.jobTitle || '',
//     avatar: user.avatar || '',
//     preferences: user.preferences || {},
//     notificationPreferences: user.notificationPreferences || {}
//   };
// }

export async function createWorkspaceSession(user, req, res) {
  const config = getConfig();
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86400000);
  const session = await RefreshSession.create({
    user: user.id,
    tokenHash: hashToken(refreshToken),
    expiresAt,
    userAgent: req.get('user-agent') || '',
    ipAddress: req.ip || ''
  });
  const accessToken = createAccessToken(user.id, session.id);
  res.cookie('karyon_access', accessToken, cookieOptions(durationToMs(config.ACCESS_TOKEN_TTL)));
  res.cookie('karyon_refresh', refreshToken, cookieOptions(config.REFRESH_TOKEN_TTL_DAYS * 86400000));
  return safeUser(user);
}

export function serializeUser(user) {
  return safeUser(user);
}

export async function registerUser(input, req, res) {
  const email = input.email.trim().toLowerCase();
  const existing = await User.exists({ email });
  if (existing) throw new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists.');
  const passwordHash = await bcrypt.hash(input.password, 12);
  const session = await (await import('mongoose')).default.startSession();
  let createdUser;
  let createdOrganization;
  try {
    await session.withTransaction(async () => {
      [createdUser] = await User.create([{
        name: input.name.trim(),
        email,
        passwordHash,
        jobTitle: input.jobTitle || ''
      }], { session });
      const slugBase = input.organization.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
      createdOrganization = (await Organization.create([{
        name: input.organization.trim(),
        slug: `${slugBase}-${crypto.randomBytes(3).toString('hex')}`,
        owner: createdUser.id
      }], { session }))[0];
      await OrganizationMembership.create([{
        organization: createdOrganization.id,
        user: createdUser.id,
        role: 'Owner',
        status: 'active'
      }], { session });
    });
  } finally {
    await session.endSession();
  }
  const safe = await createWorkspaceSession(createdUser, req, res);
  return { user: safe, organization: { id: String(createdOrganization.id), name: createdOrganization.name } };
}

export async function authenticate(input, req, res) {
  const user = await User.findOne({ email: input.email.trim().toLowerCase() }).select('+passwordHash');
  const matches = user && user.status === 'active' ? await bcrypt.compare(input.password, user.passwordHash) : false;
  if (!matches) throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  user.lastLoginAt = new Date();
  await user.save();
  const safe = await createWorkspaceSession(user, req, res);
  return safe;
}

export async function rotateSession(req, res) {
  const rawToken = req.cookies?.karyon_refresh;
  if (!rawToken) throw new AppError(401, 'INVALID_SESSION', 'Your session has expired. Please log in again.');
  const old = await RefreshSession.findOneAndUpdate(
    { tokenHash: hashToken(rawToken), revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { revokedAt: new Date() } },
    { new: false }
  );
  if (!old) throw new AppError(401, 'INVALID_SESSION', 'Your session has expired. Please log in again.');
  const user = await User.findById(old.user);
  if (!user || user.status !== 'active') throw new AppError(401, 'INVALID_SESSION', 'Your session is no longer active.');
  const safe = await createWorkspaceSession(user, req, res);
  return safe;
}

export async function revokeSession(req, res) {
  const rawToken = req.cookies?.karyon_refresh;
  if (rawToken) await RefreshSession.updateOne({ tokenHash: hashToken(rawToken), revokedAt: null }, { $set: { revokedAt: new Date() } });
  res.clearCookie('karyon_access', cookieOptions(0));
  res.clearCookie('karyon_refresh', cookieOptions(0));
}

export async function revokeAllSessions(userId, res) {
  await RefreshSession.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  res.clearCookie('karyon_access', cookieOptions(0));
  res.clearCookie('karyon_refresh', cookieOptions(0));
}

export async function getUserOrganizations(userId) {
  const memberships = await OrganizationMembership.find({ user: userId, status: 'active' }).populate('organization', 'name slug');
  return memberships.map(item => ({
    id: String(item.organization.id),
    name: item.organization.name,
    slug: item.organization.slug,
    role: item.role,
    membershipId: String(item.id)
  }));
}
