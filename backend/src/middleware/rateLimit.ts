import rateLimit from 'express-rate-limit';
import { getEnv } from '../config/env';
import { sendError } from '../utils/apiResponse';

export function createPublicLeadLimiter() {
  const env = getEnv();
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.isTest ? 10000 : env.PUBLIC_LEAD_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      sendError(
        res,
        429,
        'RATE_LIMITED',
        'Too many enquiries submitted. Please wait and try again.'
      );
    },
  });
}

export function createLoginLimiter() {
  const env = getEnv();
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.isTest ? 10000 : env.AUTH_LOGIN_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (_req, res) => {
      sendError(
        res,
        429,
        'RATE_LIMITED',
        'Too many failed login attempts. Please try again later.'
      );
    },
  });
}
