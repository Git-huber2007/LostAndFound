import multer from 'multer';

/**
 * 404 handler for unknown API endpoints.
 */
export function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

/**
 * Centralized Express error handler that returns clean, user-friendly JSON errors
 * without leaking internal stack traces.
 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    const isTooLarge = err.code === 'LIMIT_FILE_SIZE';
    const msg = isTooLarge
      ? 'Image exceeds maximum allowed size of 5 MB.'
      : `File upload error: ${err.message}`;
    return res.status(isTooLarge ? 413 : 400).json({ error: msg });
  }

  const status = err.statusCode || err.status || 500;
  const message =
    status >= 500
      ? 'Something went wrong on our detective desk. Please try again.'
      : err.message || 'Request error';

  if (status >= 500) {
    console.error('[server error]', err);
  }

  res.status(status).json({ error: message });
}
