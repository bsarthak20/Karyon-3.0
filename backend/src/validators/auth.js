import { z } from 'zod';

const email = z.string().trim().email().max(254);
export const registerSchema = z.object({
  // name: z.string().trim().min(1).max(120),
  // email,
  // password: z.string().min(8).max(128),
  // organization: z.string().trim().min(1).max(120),
  // jobTitle: z.string().trim().max(80).optional().default('')
}).strict();
export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128)
}).strict();
export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  jobTitle: z.string().trim().max(80).optional(),
  preferences: z.record(z.unknown()).optional(),
  notificationPreferences: z.record(z.unknown()).optional()
}).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required.');
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128)
}).strict();
