export const SERVICE_CODES = {
  SERVICE_1: 'SERVICE_1',
  SERVICE_2: 'SERVICE_2',
  SERVICE_3: 'SERVICE_3',
} as const;

export type ServiceCode = (typeof SERVICE_CODES)[keyof typeof SERVICE_CODES];

export const PROVIDER_CODES = {
  P1: 'P1',
  P2: 'P2',
  P3: 'P3',
  P4: 'P4',
  P5: 'P5',
  P6: 'P6',
  P7: 'P7',
  P8: 'P8',
} as const;

export type ProviderCode = (typeof PROVIDER_CODES)[keyof typeof PROVIDER_CODES];

export interface AllocationRule {
  serviceCode: ServiceCode;
  mandatoryProviderCodes: readonly ProviderCode[];
  optionalProviderCodes: readonly ProviderCode[];
  requiredTotalProviders: number;
}

export const ALLOCATION_RULES: Record<ServiceCode, AllocationRule> = {
  SERVICE_1: {
    serviceCode: 'SERVICE_1',
    mandatoryProviderCodes: ['P1'],
    optionalProviderCodes: ['P2', 'P3', 'P4'],
    requiredTotalProviders: 3,
  },
  SERVICE_2: {
    serviceCode: 'SERVICE_2',
    mandatoryProviderCodes: ['P5'],
    optionalProviderCodes: ['P6', 'P7', 'P8'],
    requiredTotalProviders: 3,
  },
  SERVICE_3: {
    serviceCode: 'SERVICE_3',
    mandatoryProviderCodes: ['P1', 'P4'],
    optionalProviderCodes: ['P2', 'P3', 'P5', 'P6', 'P7', 'P8'],
    requiredTotalProviders: 3,
  },
};

export const ALLOCATION_STATUSES = {
  PENDING_ALLOCATION: 'PENDING_ALLOCATION',
  ALLOCATED: 'ALLOCATED',
} as const;

export type AllocationStatus =
  (typeof ALLOCATION_STATUSES)[keyof typeof ALLOCATION_STATUSES];

export const PENDING_REASONS = {
  MANDATORY_PROVIDER_INACTIVE: 'MANDATORY_PROVIDER_INACTIVE',
  MANDATORY_PROVIDER_QUOTA_EXHAUSTED: 'MANDATORY_PROVIDER_QUOTA_EXHAUSTED',
  INSUFFICIENT_ELIGIBLE_PROVIDERS: 'INSUFFICIENT_ELIGIBLE_PROVIDERS',
} as const;

export type PendingReason =
  (typeof PENDING_REASONS)[keyof typeof PENDING_REASONS];

export const SUBSCRIPTION_STATUSES = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  EXPIRED: 'EXPIRED',
  PENDING_PAYMENT: 'PENDING_PAYMENT',
} as const;

export type SubscriptionStatus =
  (typeof SUBSCRIPTION_STATUSES)[keyof typeof SUBSCRIPTION_STATUSES];

export const PAYMENT_STATUSES = {
  PENDING: 'PENDING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
} as const;

export type PaymentStatus =
  (typeof PAYMENT_STATUSES)[keyof typeof PAYMENT_STATUSES];

export const PAYMENT_EVENT_TYPES = {
  PAYMENT_SUCCEEDED: 'payment.succeeded',
  PAYMENT_FAILED: 'payment.failed',
} as const;

export type PaymentEventType =
  (typeof PAYMENT_EVENT_TYPES)[keyof typeof PAYMENT_EVENT_TYPES];

export const PAYMENT_EVENT_PROCESSING_STATUSES = {
  PROCESSED: 'PROCESSED',
  FAILED: 'FAILED',
  IGNORED_DUPLICATE_PAYMENT: 'IGNORED_DUPLICATE_PAYMENT',
} as const;

export type PaymentEventProcessingStatus =
  (typeof PAYMENT_EVENT_PROCESSING_STATUSES)[keyof typeof PAYMENT_EVENT_PROCESSING_STATUSES];

export const NOTIFICATION_STATUSES = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  SENT: 'SENT',
  FAILED: 'FAILED',
} as const;

export type NotificationStatus =
  (typeof NOTIFICATION_STATUSES)[keyof typeof NOTIFICATION_STATUSES];

export const DEFAULT_MONTHLY_QUOTA = 10;
export const MAX_NOTIFICATION_RETRIES = 5;
