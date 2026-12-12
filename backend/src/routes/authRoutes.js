import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as auth from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { issueCsrfToken } from '../middleware/csrf.js';
import { validateBody } from '../middleware/validate.js';
import { changePasswordSchema, loginSchema, registerSchema, updateProfileSchema } from '../validators/auth.js';

const router = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false });

router.get('/csrf', issueCsrfToken);
router.post('/register', registerLimiter, validateBody(registerSchema), auth.register);
router.post('/login', loginLimiter, validateBody(loginSchema), auth.login);
router.post('/refresh', auth.refresh);
router.post('/logout', auth.logout);
router.post('/logout-all', requireAuth, auth.logoutAll);
router.get('/me', requireAuth, auth.me);
router.patch('/me', requireAuth, validateBody(updateProfileSchema), auth.updateMe);
router.patch('/change-password', requireAuth, validateBody(changePasswordSchema), auth.changePassword);
router.get('/organizations', requireAuth, auth.organizations);

export default router;
