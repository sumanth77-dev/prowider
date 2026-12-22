import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';

function hasUnsafeKey(value: unknown, depth = 0): string | null {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = hasUnsafeKey(item, depth + 1);
      if (found) return found;
    }
    return null;
  }

  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return key;
    }
    const found = hasUnsafeKey(nested, depth + 1);
    if (found) return found;
  }

  return null;
}

export function rejectMongoOperators(req: Request, _res: Response, next: NextFunction): void {
  const unsafeBodyKey = hasUnsafeKey(req.body);
  if (unsafeBodyKey) {
    next(new AppError(400, 'UNSAFE_INPUT', 'Request contains disallowed field operators'));
    return;
  }
  const unsafeQueryKey = hasUnsafeKey(req.query);
  if (unsafeQueryKey) {
    next(new AppError(400, 'UNSAFE_INPUT', 'Query contains disallowed operators'));
    return;
  }
  const unsafeParamKey = hasUnsafeKey(req.params);
  if (unsafeParamKey) {
    next(new AppError(400, 'UNSAFE_INPUT', 'Parameters contain disallowed operators'));
    return;
  }
  next();
}
