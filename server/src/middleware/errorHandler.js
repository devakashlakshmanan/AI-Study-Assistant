class AppError extends Error {
  constructor(statusCode, code, message, options = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = options.details ?? null;
    this.retryable = Boolean(options.retryable);
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

function formatErrorBody(code, message, options = {}) {
  const error = {
    code,
    message,
  };

  if (options.details !== undefined && options.details !== null) {
    error.details = options.details;
  }
  if (options.retryable) {
    error.retryable = true;
  }
  if (options.retryAfterSeconds !== undefined && options.retryAfterSeconds !== null) {
    error.retryAfterSeconds = options.retryAfterSeconds;
  }

  return { error };
}

function notFoundHandler(req, res) {
  res.status(404).json(
    formatErrorBody('NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`)
  );
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof AppError) {
    if (err.retryAfterSeconds !== null && err.retryAfterSeconds !== undefined) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
    }
    return res.status(err.statusCode).json(
      formatErrorBody(err.code, err.message, {
        details: err.details,
        retryable: err.retryable,
        retryAfterSeconds: err.retryAfterSeconds,
      })
    );
  }

  if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json(
        formatErrorBody('FILE_TOO_LARGE', 'Uploaded file exceeds the maximum allowed size.')
      );
    }
    return res.status(400).json(
      formatErrorBody('UPLOAD_ERROR', err.message || 'Invalid file upload.')
    );
  }

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json(
      formatErrorBody('INVALID_JSON', 'Request body contains malformed JSON.')
    );
  }

  if (err && err.name === 'CastError') {
    return res.status(400).json(
      formatErrorBody('INVALID_ID', 'The provided resource ID is invalid.')
    );
  }

  if (err && err.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((item) => item.message);
    return res.status(400).json(
      formatErrorBody('VALIDATION_ERROR', 'Request validation failed.', { details })
    );
  }

  if (err && err.message && err.message.startsWith('CORS:')) {
    return res.status(403).json(
      formatErrorBody('CORS_FORBIDDEN', err.message)
    );
  }

  return res.status(500).json(
    formatErrorBody('INTERNAL_SERVER_ERROR', 'An unexpected server error occurred.')
  );
}

module.exports = {
  AppError,
  formatErrorBody,
  notFoundHandler,
  errorHandler,
};
