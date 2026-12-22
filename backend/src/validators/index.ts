import { z } from 'zod';
import { isValidObjectId, PAYMENT_EVENT_TYPES, SERVICE_CODES } from '@prowider/database';

export const objectIdSchema = z
  .string()
  .trim()
  .refine((val) => isValidObjectId(val), 'Invalid resource identifier');

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(160),
  password: z.string().min(1, 'Password is required').max(200),
});

export const evaluatorSessionSchema = z.object({
  token: z.string().trim().min(16, 'Invalid evaluation access token').max(256),
});

export const createEvaluationTokenSchema = z.object({
  label: z.string().trim().min(2).max(120).default('Internship Evaluation Demo'),
  expiresInDays: z.coerce.number().int().min(1).max(365).default(30),
});

export const createLeadSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, 'Customer name must be at least 2 characters')
    .max(120, 'Customer name must not exceed 120 characters'),
  mobileNumber: z
    .string()
    .trim()
    .min(8, 'Mobile number is required')
    .max(25, 'Mobile number is too long'),
  city: z
    .string()
    .trim()
    .min(2, 'City must be at least 2 characters')
    .max(100, 'City must not exceed 100 characters'),
  serviceId: objectIdSchema,
  description: z
    .string()
    .trim()
    .min(10, 'Requirement description must be at least 10 characters')
    .max(2000, 'Requirement description must not exceed 2000 characters'),
});

export const idParamSchema = z.object({
  id: objectIdSchema,
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(120).optional(),
  serviceId: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || isValidObjectId(v), 'Invalid serviceId filter'),
});

export const providersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  serviceId: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || isValidObjectId(v), 'Invalid serviceId filter'),
});

export const subscribeSchema = z.object({
  providerId: objectIdSchema,
  amount: z.coerce.number().positive().max(1000000).default(2999),
  currency: z.string().trim().length(3).toUpperCase().default('INR'),
});

export const paymentWebhookSchema = z.object({
  eventId: z.string().trim().min(4).max(160),
  eventType: z.enum([
    PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
    PAYMENT_EVENT_TYPES.PAYMENT_FAILED,
  ]),
  paymentReference: z.string().trim().min(4).max(160),
  providerId: objectIdSchema.optional(),
  failureReason: z.string().trim().max(300).optional(),
  occurredAt: z.string().datetime().optional(),
});

export const testGenerateLeadsSchema = z.object({
  count: z.coerce.number().int().min(1).max(20).default(1),
  serviceCode: z.enum([
    SERVICE_CODES.SERVICE_1,
    SERVICE_CODES.SERVICE_2,
    SERVICE_CODES.SERVICE_3,
  ]),
  mobileOverride: z.string().trim().max(25).optional(),
});

export const testPaymentSchema = z.object({
  providerId: objectIdSchema,
  paymentReference: z.string().trim().min(4).max(160).optional(),
  eventId: z.string().trim().min(4).max(160).optional(),
});

export const testNotificationFailureSchema = z.object({
  providerId: objectIdSchema.optional(),
  serviceCode: z
    .enum([SERVICE_CODES.SERVICE_1, SERVICE_CODES.SERVICE_2, SERVICE_CODES.SERVICE_3])
    .default(SERVICE_CODES.SERVICE_1),
  leadId: objectIdSchema.optional(),
  processImmediately: z.boolean().default(true),
});
