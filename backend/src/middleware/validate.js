import { AppError } from '../utils/errors.js';
import mongoose from 'mongoose';

export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }));
      return next(new AppError(400, 'VALIDATION_ERROR', 'Please correct the submitted information', details));
    }
    req.validatedBody = parsed.data;
    next();
  };
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      const details = parsed.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }));
      return next(new AppError(400, 'VALIDATION_ERROR', 'Please correct the submitted query parameters', details));
    }
    req.validatedQuery = parsed.data;
    next();
  };
}

export function validateObjectId(...params) {
  return (req, res, next) => {
    const invalid = params.find(param => !mongoose.Types.ObjectId.isValid(req.params[param]));
    if (invalid) return next(new AppError(400, 'INVALID_ID', `Invalid ${invalid}.`));
    next();
  };
}

export function validateObjectIdParam(param) {
  return (req, res, next) => {
    if (!mongoose.Types.ObjectId.isValid(req.params[param])) return next(new AppError(400, 'INVALID_ID', `Invalid ${param}.`));
    next();
  };
}
