import crypto from 'node:crypto';
import { getConfig } from '../config/env.js';
import { csrfCookieOptions } from '../utils/security.js';
import { AppError } from '../utils/errors.js';
import { isAllowedFrontendOrigin } from '../utils/origins.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function issueCsrfToken(req, res) {
  const token = crypto.randomBytes(32).toString('hex');
  res.cookie('karyon_csrf', token, csrfCookieOptions());
  return res.json({ success: true, data: { token }, message: 'CSRF token issued' });
}

export function verifyCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method) || req.path === '/health' || req.path === '/api/v1/health') return next();
  const origin = req.get('origin');
  const config = getConfig();
  if (origin && !isAllowedFrontendOrigin(origin, config)) {
    return next(new AppError(403, 'CSRF_REJECTED', 'Request origin is not allowed.'));
  }
  const cookie = req.cookies?.karyon_csrf;
  const header = req.get('x-csrf-token');
  if (!cookie || !header || cookie.length !== header.length || !crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) {
    return next(new AppError(403, 'CSRF_REJECTED', 'Request verification failed. Refresh the page and try again.'));
  }
  next();
}
