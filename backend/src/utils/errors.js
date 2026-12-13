export class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function success(res, data, message = 'Operation completed successfully', status = 200) {
  return res.status(status).json({ success: true, data, message });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error?.name === 'ZodError') {
    const details = error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }));
    return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Please correct the submitted information', details } });
  }
  if (error?.name === 'CastError') {
    return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'A supplied identifier is invalid.', details: [] } });
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: { code: 'INVALID_JSON', message: 'Request body must contain valid JSON.', details: [] } });
  }
  if (error?.name === 'MulterError') {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ success: false, error: { code: 'UPLOAD_ERROR', message: error.message, details: [] } });
  }
  if (error?.name === 'ValidationError') {
    const details = Object.values(error.errors).map(item => ({ field: item.path, message: item.message }));
    return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Please correct the submitted information', details } });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ success: false, error: { code: 'CONFLICT', message: 'A record with that value already exists', details: [] } });
  }
  const status = error.status || 500;
  if (status >= 500) console.error('Request failed:', error.name || 'Error', error.code || 'INTERNAL_ERROR');
  return res.status(status).json({
    success: false,
    // error: {
    //   code: error.code || 'INTERNAL_ERROR',
    //   message: status >= 500 && process.env.NODE_ENV === 'production' ? 'An unexpected error occurred' : error.message,
    //   details: error.details || []
    // }
  });
}
