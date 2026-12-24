import { ZodError } from 'zod';
import { logger } from '../config/logger.js';

export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    Object.assign(this, { status, code, extra });
  }
}

export const notFound = () => {
  throw new AppError(404, 'NOT_FOUND', 'There is nothing at this address.');
};

// Express knows an error handler by its four arguments.
// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ code: 'INVALID', message: err.issues[0].message });
  }
  if (err instanceof AppError) {
    return res.status(err.status).json({ code: err.code, message: err.message, ...err.extra });
  }
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    return res.status(err.status).json({ code: 'INVALID', message: 'The request could not be read.' });
  }
  logger.error(err.message, { stack: err.stack, requestId: req.id, userId: req.user?.id });
  res.status(500).json({ code: 'SERVER_ERROR', message: `Something went wrong. Reference ${req.id}` });
};
