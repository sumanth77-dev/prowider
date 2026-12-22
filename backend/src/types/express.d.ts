import { Request } from 'express';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'EVALUATOR';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      rawBody?: Buffer;
      requestId?: string;
    }
  }
}

export type AuthenticatedRequest = Request & { user: AuthUser };
