import { RefreshSession, User } from '../models/identity.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/security.js';

export const requireAuth = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.karyon_access;
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please log in to continue.');
  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw new AppError(401, 'UNAUTHENTICATED', 'Your session has expired. Please log in again.');
  }
  if (claims.type !== 'access' || !claims.sid) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid session.');
  const session = await RefreshSession.findOne({ _id: claims.sid, user: claims.sub, revokedAt: null, expiresAt: { $gt: new Date() } });
  const user = await User.findById(claims.sub);
  if (!session || !user || user.status !== 'active') throw new AppError(401, 'UNAUTHENTICATED', 'Your session is no longer active.');
  req.user = user;
  req.sessionId = String(session.id);
  next();
});
