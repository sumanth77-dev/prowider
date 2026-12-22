import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';
import { CSRF_COOKIE_NAME } from './auth';

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
  const headerToken = req.get('x-csrf-token');

  if (!cookieToken || !headerToken) {
    next(new AppError(403, 'CSRF_INVALID', 'Missing CSRF token'));
    return;
  }

  const a = Buffer.from(cookieToken, 'utf8');
  const b = Buffer.from(headerToken, 'utf8');

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    next(new AppError(403, 'CSRF_INVALID', 'Invalid CSRF token'));
    return;
  }

  next();
}
