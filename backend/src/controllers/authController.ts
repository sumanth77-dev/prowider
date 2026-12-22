import { NextFunction, Request, Response } from 'express';
import { getEnv } from '../config/env';
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME } from '../middleware/auth';
import {
  createEvaluationToken,
  createEvaluatorSession,
  getSessionProfile,
  listEvaluationTokens,
  loginAdmin,
  revokeEvaluationToken,
} from '../services/authService';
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

function setSessionCookies(res: Response, token: string, csrfToken: string): void {
  const base = cookieBaseOptions();
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...base,
    httpOnly: true,
    maxAge: 8 * 60 * 60 * 1000,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...base,
    httpOnly: false,
    maxAge: 8 * 60 * 60 * 1000,
  });
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, password } = req.body as { email: string; password: string };
    const result = await loginAdmin(email, password);
    setSessionCookies(res, result.token, result.csrfToken);

    sendSuccess(res, 200, 'Login successful', {
      user: result.user,
      csrfToken: result.csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function evaluatorSessionController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token } = req.body as { token: string };
    const result = await createEvaluatorSession(token);
    setSessionCookies(res, result.token, result.csrfToken);

    sendSuccess(res, 200, 'Evaluation session established', {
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
    const user = await getSessionProfile(req.user!);
    const csrfToken = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
    sendSuccess(res, 200, 'Authenticated session', {
      user,
      csrfToken: csrfToken ?? null,
    });
  } catch (err) {
    next(err);
  }
}

export async function createEvaluationTokenController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { label, expiresInDays } = req.body as {
      label: string;
      expiresInDays: number;
    };
    const created = await createEvaluationToken({
      label,
      expiresInDays,
      createdBy: req.user!.email,
    });
    sendSuccess(
      res,
      201,
      'Evaluation access token created. Save the token now; it will not be shown again.',
      created
    );
  } catch (err) {
    next(err);
  }
}

export async function listEvaluationTokensController(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tokens = await listEvaluationTokens();
    sendSuccess(res, 200, 'Evaluation tokens retrieved', tokens);
  } catch (err) {
    next(err);
  }
}

export async function revokeEvaluationTokenController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params as { id: string };
    const revoked = await revokeEvaluationToken(id);
    sendSuccess(res, 200, 'Evaluation token revoked', revoked);
  } catch (err) {
    next(err);
  }
}
