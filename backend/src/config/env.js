import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(backendRoot, '.env') });

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(5001),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().optional(),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5001'),
  ACCESS_TOKEN_SECRET: z.string().min(32).optional(),
  REFRESH_TOKEN_SECRET: z.string().min(32).optional(),
  ACCESS_TOKEN_TTL: z.string().regex(/^\d+[smhd]$/).default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: z.string().default('false').transform(value => value === 'true'),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().max(100).default(10),
  UPLOAD_DIR: z.string().optional()
});

export function getConfig({ requireDatabase = false } = {}) {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const errors = parsed.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${errors}`);
  }
  const config = parsed.data;
  const missing = [];
  if (!config.ACCESS_TOKEN_SECRET) missing.push('ACCESS_TOKEN_SECRET');
  if (!config.REFRESH_TOKEN_SECRET) missing.push('REFRESH_TOKEN_SECRET');
  if (requireDatabase && !config.MONGODB_URI) missing.push('MONGODB_URI');
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (config.NODE_ENV === 'production' && !config.COOKIE_SECURE) throw new Error('COOKIE_SECURE must be true in production.');
  if (config.COOKIE_SAME_SITE === 'none' && !config.COOKIE_SECURE) throw new Error('COOKIE_SECURE must be true when COOKIE_SAME_SITE is none.');
  return config;
}
