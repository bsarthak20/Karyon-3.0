import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getConfig } from '../config/env.js';

export function hashToken(token) {
  const { REFRESH_TOKEN_SECRET } = getConfig();
  return crypto.createHmac('sha256', REFRESH_TOKEN_SECRET).update(token).digest('hex');
}

export function createAccessToken(userId, sessionId) {
  const config = getConfig();
  return jwt.sign({ sid: sessionId, type: 'access' }, config.ACCESS_TOKEN_SECRET, {
    subject: String(userId),
    expiresIn: config.ACCESS_TOKEN_TTL,
    issuer: 'karyon-api',
    audience: 'karyon-web'
  });
}

export function verifyAccessToken(token) {
  const config = getConfig();
  return jwt.verify(token, config.ACCESS_TOKEN_SECRET, { issuer: 'karyon-api', audience: 'karyon-web' });
}

export function durationToMs(duration) {
  const match = /^(\d+)([smhd])$/.exec(duration);
  if (!match) throw new Error('Invalid access-token duration.');
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return Number(match[1]) * multipliers[match[2]];
}

export function cookieOptions(maxAge) {
  const config = getConfig();
  return {
    httpOnly: true,
    secure: config.COOKIE_SECURE || config.NODE_ENV === 'production',
    sameSite: config.COOKIE_SAME_SITE,
    path: '/api/v1',
    maxAge
  };
}

export function csrfCookieOptions() {
  const config = getConfig();
  return {
    httpOnly: false,
    secure: config.COOKIE_SECURE || config.NODE_ENV === 'production',
    sameSite: config.COOKIE_SAME_SITE,
    path: '/'
  };
}
