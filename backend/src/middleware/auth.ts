import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env';
import { AppError } from '../utils/errors';
import { AuthUser } from '../types/express';

export const AUTH_COOKIE_NAME = 'prowider_session';
export const CSRF_COOKIE_NAME = 'prowider_csrf';

interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'EVALUATOR';
}

export function signAuthToken(user: AuthUser): string {
  const env = getEnv();
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    env.JWT_SECRET,
    {
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
      algorithm: 'HS256',
    }
  );
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;
  if (!token) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    return;
  }

  try {
    const env = getEnv();
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    }) as JwtPayload;

    if (!decoded.sub || !decoded.email || !decoded.role) {
      next(new AppError(401, 'UNAUTHORIZED', 'Invalid authentication session'));
      return;
    }

    req.user = {
      id: decoded.sub,
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
    };
    next();
  } catch {
    next(new AppError(401, 'UNAUTHORIZED', 'Session expired or invalid'));
  }
}

export function requireRole(...roles: Array<'ADMIN' | 'EVALUATOR'>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
      return;
    }
    next();
  };
}
