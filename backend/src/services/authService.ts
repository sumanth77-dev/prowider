import bcrypt from 'bcryptjs';
import { AdminUserModel } from '@prowider/database';
import { AppError } from '../utils/errors';
import { AuthUser } from '../types/express';
import { signAuthToken } from '../middleware/auth';
import { generateCsrfToken } from '../middleware/csrf';

export interface LoginResult {
  user: AuthUser;
  token: string;
  csrfToken: string;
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
  };

  return {
    user,
    token: signAuthToken(user),
    csrfToken: generateCsrfToken(),
  };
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
  };
}
