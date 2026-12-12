import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { getConfig } from './config/env.js';
import { verifyCsrf } from './middleware/csrf.js';
import { errorHandler, success } from './utils/errors.js';
import authRoutes from './routes/authRoutes.js';
import domainRoutes from './routes/domainRoutes.js';
import { Project, Task } from './models/work.js';
import { Organization } from './models/identity.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './utils/errors.js';
import { isAllowedFrontendOrigin } from './utils/origins.js';
import fs from 'node:fs';

const app = express();
const config = getConfig();
app.set('mongoose', mongoose);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://cdnjs.cloudflare.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'", 'http:', 'https:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(cors({
  origin(origin, callback) {
    if (!origin || isAllowedFrontendOrigin(origin, config)) {
      return callback(null, true);
    }
    return callback(new AppError(403, 'CORS_REJECTED', 'Origin is not allowed by CORS.'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token']
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(morgan(config.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(verifyCsrf);

app.get('/api/v1/health', (req, res) => success(res, { status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));
app.get('/api/v1/public/stats', async (req, res, next) => {
  try {
    const [organizations, projects, tasks] = await Promise.all([
      Organization.countDocuments(),
      Project.countDocuments({ archivedAt: null }),
      Task.countDocuments({ archivedAt: null })
    ]);
    success(res, { organizations, projects, tasks });
  } catch (error) { next(error); }
});
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1', domainRoutes);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const reactDist = path.join(projectRoot, 'frontend/dist');
if (fs.existsSync(reactDist)) {
  app.use('/assets', express.static(path.join(reactDist, 'assets'), {
    immutable: true,
    maxAge: '1y'
  }));
  app.use(express.static(reactDist, { dotfiles: 'deny', index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/v1/')) return next();
    if (req.path === '/.env' || req.path.startsWith('/backend/') || req.path.startsWith('/.git')) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found.', details: [] } });
    }
    return res.sendFile(path.join(reactDist, 'index.html'));
  });
}
app.get('/', (req, res) => res.sendFile(path.join(projectRoot, 'index.html')));
app.get('/index.html', (req, res) => res.sendFile(path.join(projectRoot, 'index.html')));
app.get('/dashboard.html', (req, res) => res.sendFile(path.join(projectRoot, 'dashboard.html')));
for (const assetDir of ['css', 'js', 'public']) {
  app.use(`/${assetDir}`, express.static(path.join(projectRoot, assetDir), { dotfiles: 'deny', index: false }));
}
app.use((req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found.', details: [] } }));
app.use(errorHandler);

export default app;
