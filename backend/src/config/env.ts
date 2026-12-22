import { z } from 'zod';

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    trimmed.length === 0 ||
    trimmed.includes('PASTE_') ||
    trimmed.includes('<username>') ||
    trimmed.includes('<password>') ||
    trimmed.includes('<cluster>') ||
    trimmed.includes('replace-with-') ||
    trimmed.includes('change-this-')
  );
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  HOST: z.string().default('0.0.0.0'),
  MONGODB_URI: z
    .string({ required_error: 'MONGODB_URI is required' })
    .min(1, 'MONGODB_URI is required')
    .refine(
      (v) => v.startsWith('mongodb://') || v.startsWith('mongodb+srv://'),
      'MONGODB_URI must start with mongodb:// or mongodb+srv://'
    )
    .refine(
      (v) => !isPlaceholder(v),
      'MONGODB_URI contains a placeholder value; set your real MongoDB Atlas URI'
    ),
  JWT_SECRET: z
    .string({ required_error: 'JWT_SECRET is required' })
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .refine((v) => !isPlaceholder(v), 'JWT_SECRET contains a placeholder value'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  WEBHOOK_SECRET: z
    .string({ required_error: 'WEBHOOK_SECRET is required' })
    .min(16, 'WEBHOOK_SECRET must be at least 16 characters')
    .refine((v) => !isPlaceholder(v), 'WEBHOOK_SECRET contains a placeholder value'),
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional(),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z
    .string()
    .optional()
    .transform((v) => (isPlaceholder(v) ? undefined : v))
    .refine((v) => v === undefined || v.length >= 8, {
      message: 'ADMIN_PASSWORD must be at least 8 characters when provided',
    }),
  ADMIN_NAME: z.string().default('Evaluator Admin'),
  EVALUATION_ACCESS_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  EVALUATION_ACCESS_TOKEN: z
    .string()
    .optional()
    .transform((v) => (isPlaceholder(v) ? undefined : v?.trim()))
    .refine((v) => v === undefined || v.length >= 24, {
      message: 'EVALUATION_ACCESS_TOKEN must be at least 24 characters when provided',
    }),
  EVALUATION_TOKEN_EXPIRES_AT: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined)),
  EVALUATION_SESSION_TTL: z.string().default('8h'),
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
    if (data.JWT_SECRET.length < 32 || data.WEBHOOK_SECRET.length < 32) {
      throw new Error(
        'Production requires JWT_SECRET and WEBHOOK_SECRET to be at least 32 characters.'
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
