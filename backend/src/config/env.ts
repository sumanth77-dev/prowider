import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  HOST: z.string().default('0.0.0.0'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/prowider'),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-only-jwt-secret-change-in-production-please'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  WEBHOOK_SECRET: z
    .string()
    .min(16, 'WEBHOOK_SECRET must be at least 16 characters')
    .default('dev-only-webhook-secret-change-in-production'),
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional(),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  ADMIN_NAME: z.string().default('Evaluator Admin'),
  NOTIFICATION_WORKER_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  NOTIFICATION_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(5000),
  NOTIFICATION_LEASE_MS: z.coerce.number().int().min(5000).default(60000),
  NOTIFICATION_PROVIDER: z.enum(['simulated', 'http_email']).default('simulated'),
  EMAIL_API_URL: z.string().url().optional(),
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().email().optional(),
  PUBLIC_LEAD_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(60),
  AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
});

export type AppEnv = z.infer<typeof envSchema> & {
  allowedOrigins: string[];
  isProduction: boolean;
  isTest: boolean;
};

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  const isProduction = data.NODE_ENV === 'production';

  if (isProduction) {
    if (
      data.JWT_SECRET.startsWith('dev-only-') ||
      data.WEBHOOK_SECRET.startsWith('dev-only-')
    ) {
      throw new Error(
        'Production requires strong explicit JWT_SECRET and WEBHOOK_SECRET values.'
      );
    }
  }

  cachedEnv = {
    ...data,
    allowedOrigins: data.CORS_ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
    isProduction,
    isTest: data.NODE_ENV === 'test',
  };

  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
