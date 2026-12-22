import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { AdminUserModel, EvaluationTokenModel, isValidObjectId } from '@prowider/database';
import { getEnv } from '../config/env';
import { AppError } from '../utils/errors';
import { AuthUser } from '../types/express';
import { signAuthToken } from '../middleware/auth';
import { generateCsrfToken } from '../middleware/csrf';

export interface LoginResult {
  user: AuthUser;
  token: string;
  csrfToken: string;
}

export function hashEvaluationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');
}

function isEnvTokenValid(rawToken: string): boolean {
  const env = getEnv();
  if (!env.EVALUATION_ACCESS_ENABLED || !env.EVALUATION_ACCESS_TOKEN) {
    return false;
  }

  if (env.EVALUATION_TOKEN_EXPIRES_AT) {
    const expiresMs = Date.parse(env.EVALUATION_TOKEN_EXPIRES_AT);
    if (!Number.isFinite(expiresMs) || Date.now() >= expiresMs) {
      return false;
    }
  }

  const providedHash = Buffer.from(hashEvaluationToken(rawToken), 'hex');
  const expectedHash = Buffer.from(
    hashEvaluationToken(env.EVALUATION_ACCESS_TOKEN),
    'hex'
  );
  if (providedHash.length !== expectedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

export async function loginAdmin(email: string, password: string): Promise<LoginResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const userDoc = await AdminUserModel.findOne({ email: normalizedEmail, isActive: true });

  if (!userDoc) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const passwordValid = await bcrypt.compare(password, userDoc.passwordHash);
  if (!passwordValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  await AdminUserModel.updateOne(
    { _id: userDoc._id },
    { $set: { lastLoginAt: new Date() } }
  );

  const user: AuthUser = {
    id: String(userDoc._id),
    email: userDoc.email,
    name: userDoc.name,
    role: userDoc.role,
    isDemo: false,
  };

  return {
    user,
    token: signAuthToken(user),
    csrfToken: generateCsrfToken(),
  };
}

/**
 * Exchanges an unguessable, expiring, revocable evaluation access token for a
 * restricted HTTP-only EVALUATOR session cookie. Supports both MongoDB-stored
 * hashed tokens (revocable individually) and env-configured EVALUATION_ACCESS_TOKEN.
 */
export async function createEvaluatorSession(rawToken: string): Promise<LoginResult> {
  const env = getEnv();
  if (!env.EVALUATION_ACCESS_ENABLED) {
    throw new AppError(
      403,
      'EVALUATION_ACCESS_DISABLED',
      'Demo evaluation access is currently disabled.'
    );
  }

  const now = new Date();
  const tokenHash = hashEvaluationToken(rawToken);
  const dbToken = await EvaluationTokenModel.findOneAndUpdate(
    {
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $inc: { usageCount: 1 },
      $set: { lastUsedAt: now },
    },
    { new: true }
  );

  let evalTokenId: string;
  let label = 'Evaluator Demo';

  if (dbToken) {
    evalTokenId = String(dbToken._id);
    label = dbToken.label || 'Evaluator Demo';
  } else if (isEnvTokenValid(rawToken)) {
    evalTokenId = 'env';
  } else {
    throw new AppError(
      401,
      'INVALID_EVALUATION_TOKEN',
      'Evaluation access link is invalid, expired, or has been revoked.'
    );
  }

  const user: AuthUser = {
    id: `evaluator:${crypto.randomUUID()}`,
    email: 'evaluator@demo.prowider.local',
    name: label,
    role: 'EVALUATOR',
    isDemo: true,
    evalTokenId,
  };

  return {
    user,
    token: signAuthToken(user, env.EVALUATION_SESSION_TTL),
    csrfToken: generateCsrfToken(),
  };
}

export async function getSessionProfile(sessionUser: AuthUser): Promise<AuthUser> {
  if (sessionUser.role === 'EVALUATOR' && sessionUser.isDemo) {
    const env = getEnv();
    if (!env.EVALUATION_ACCESS_ENABLED) {
      throw new AppError(401, 'UNAUTHORIZED', 'Evaluation access has been disabled');
    }

    if (sessionUser.evalTokenId === 'env') {
      if (!env.EVALUATION_ACCESS_TOKEN) {
        throw new AppError(401, 'UNAUTHORIZED', 'Evaluation access token has been revoked');
      }
      if (env.EVALUATION_TOKEN_EXPIRES_AT) {
        const expiresMs = Date.parse(env.EVALUATION_TOKEN_EXPIRES_AT);
        if (!Number.isFinite(expiresMs) || Date.now() >= expiresMs) {
          throw new AppError(401, 'UNAUTHORIZED', 'Evaluation access link has expired');
        }
      }
      return sessionUser;
    }

    if (sessionUser.evalTokenId && isValidObjectId(sessionUser.evalTokenId)) {
      const tokenDoc = await EvaluationTokenModel.findOne({
        _id: sessionUser.evalTokenId,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      })
        .select('_id')
        .lean();

      if (!tokenDoc) {
        throw new AppError(
          401,
          'UNAUTHORIZED',
          'Evaluation access token is expired or revoked'
        );
      }
    }

    return sessionUser;
  }

  return getAdminProfile(sessionUser.id);
}

export async function getAdminProfile(userId: string): Promise<AuthUser> {
  const userDoc = await AdminUserModel.findOne({ _id: userId, isActive: true })
    .select('_id email name role')
    .lean();

  if (!userDoc) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account is no longer active');
  }

  return {
    id: String(userDoc._id),
    email: userDoc.email,
    name: userDoc.name,
    role: userDoc.role,
    isDemo: false,
  };
}

export async function createEvaluationToken(params: {
  label: string;
  expiresInDays: number;
  createdBy: string;
}) {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashEvaluationToken(rawToken);
  const expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000);

  const doc = await EvaluationTokenModel.create({
    tokenHash,
    label: params.label.trim(),
    expiresAt,
    revokedAt: null,
    usageCount: 0,
    lastUsedAt: null,
    createdBy: params.createdBy,
  });

  return {
    id: String(doc._id),
    label: doc.label,
    token: rawToken, // Returned once only at creation time
    expiresAt: doc.expiresAt,
    createdAt: doc.createdAt,
  };
}

export async function listEvaluationTokens() {
  const tokens = await EvaluationTokenModel.find()
    .select('_id label expiresAt revokedAt usageCount lastUsedAt createdBy createdAt')
    .sort({ createdAt: -1 })
    .lean();

  return tokens.map((t) => ({
    id: String(t._id),
    label: t.label,
    expiresAt: t.expiresAt,
    revokedAt: t.revokedAt,
    usageCount: t.usageCount,
    lastUsedAt: t.lastUsedAt,
    isActive: !t.revokedAt && t.expiresAt.getTime() > Date.now(),
    createdAt: t.createdAt,
  }));
}

export async function revokeEvaluationToken(tokenId: string) {
  const updated = await EvaluationTokenModel.findOneAndUpdate(
    { _id: tokenId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  )
    .select('_id label revokedAt')
    .lean();

  if (!updated) {
    throw new AppError(404, 'TOKEN_NOT_FOUND', 'Active evaluation token not found');
  }

  return {
    id: String(updated._id),
    label: updated.label,
    revokedAt: updated.revokedAt,
  };
}
