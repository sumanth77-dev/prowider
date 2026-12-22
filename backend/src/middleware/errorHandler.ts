import { NextFunction, Request, Response } from 'express';
import { AppError, isDuplicateKeyError } from '../utils/errors';
import { sendError } from '../utils/apiResponse';
import { logger } from '../config/logger';

export function notFoundHandler(req: Request, res: Response): void {
  sendError(res, 404, 'NOT_FOUND', `Route not found: ${req.method} ${req.path}`);
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  // Handle invalid JSON syntax from body parser
  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    sendError(res, 400, 'INVALID_JSON', 'Malformed JSON payload');
    return;
  }

  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds allowed size limit');
    return;
  }

  if (isDuplicateKeyError(err)) {
    sendError(res, 409, 'DUPLICATE_RESOURCE', 'A record with this unique identifier already exists');
    return;
  }

  logger.error('unhandled_error', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    error: err instanceof Error ? err : { message: String(err) },
  });

  sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected internal error occurred');
}
