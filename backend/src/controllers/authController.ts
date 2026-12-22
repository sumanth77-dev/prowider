import { NextFunction, Request, Response } from 'express';
import { getEnv } from '../config/env';
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME } from '../middleware/auth';
import { getAdminProfile, loginAdmin } from '../services/authService';
import { sendSuccess } from '../utils/apiResponse';

function cookieBaseOptions() {
  const env = getEnv();
  return {
    secure: env.COOKIE_SECURE || env.isProduction,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  } as const;
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, password } = req.body as { email: string; password: string };
    const result = await loginAdmin(email, password);
    const base = cookieBaseOptions();

    res.cookie(AUTH_COOKIE_NAME, result.token, {
      ...base,
      httpOnly: true,
      maxAge: 8 * 60 * 60 * 1000,
    });

    res.cookie(CSRF_COOKIE_NAME, result.csrfToken, {
      ...base,
      httpOnly: false,
      maxAge: 8 * 60 * 60 * 1000,
    });

    sendSuccess(res, 200, 'Login successful', {
      user: result.user,
      csrfToken: result.csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutController(
  _req: Request,
  res: Response
): Promise<void> {
  const base = cookieBaseOptions();
  res.clearCookie(AUTH_COOKIE_NAME, { ...base, httpOnly: true });
  res.clearCookie(CSRF_COOKIE_NAME, { ...base, httpOnly: false });
  sendSuccess(res, 200, 'Logged out successfully', null);
}

export async function meController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await getAdminProfile(req.user!.id);
    const csrfToken = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
    sendSuccess(res, 200, 'Authenticated session', {
      user,
      csrfToken: csrfToken ?? null,
    });
  } catch (err) {
    next(err);
  }
}
