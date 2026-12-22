import crypto from 'crypto';
import {
  ALLOCATION_STATUSES,
  NOTIFICATION_STATUSES,
  NotificationModel,
  PAYMENT_EVENT_TYPES,
  PaymentEventModel,
  PaymentModel,
  ProviderModel,
  ServiceCode,
  ServiceModel,
} from '@prowider/database';
import { getEnv } from '../config/env';
import { AppError } from '../utils/errors';
import { generateReferenceId } from '../utils/format';
import { computeWebhookSignature } from '../utils/webhookCrypto';
import { createAndAllocateLead } from './leadService';
import {
  assertValidWebhookSignature,
  initiateSubscriptionPayment,
  PaymentWebhookPayload,
  processPaymentWebhookEvent,
} from './paymentService';
import { retryNotificationById } from './notificationService';

const SAMPLE_CITIES = [
  'Bengaluru',
  'Hyderabad',
  'Mumbai',
  'Pune',
  'Chennai',
  'Delhi',
  'Kolkata',
  'Ahmedabad',
];

const SAMPLE_NAMES = [
  'Aarav Sharma',
  'Diya Nair',
  'Rohan Verma',
  'Ananya Reddy',
  'Kabir Patel',
  'Meera Iyer',
  'Vikram Singh',
  'Priya Menon',
];

function randomIndianMobile(): string {
  const firstDigit = 6 + (crypto.randomBytes(1)[0] % 4); // 6, 7, 8, or 9
  let rest = '';
  const bytes = crypto.randomBytes(9);
  for (let i = 0; i < 9; i++) {
    rest += String(bytes[i] % 10);
  }
  return `${firstDigit}${rest}`;
}

export async function generateConcurrentTestLeads(params: {
  count: number;
  serviceCode: ServiceCode;
  mobileOverride?: string;
}) {
  const start = Date.now();
  const service = await ServiceModel.findOne({ code: params.serviceCode, isActive: true })
    .select('_id code name')
    .lean();

  if (!service) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', `Service ${params.serviceCode} not found`);
  }

  const tasks = Array.from({ length: params.count }, (_, idx) => {
    const mobileNumber = params.mobileOverride
      ? params.mobileOverride
      : randomIndianMobile();
    const customerName = `${SAMPLE_NAMES[idx % SAMPLE_NAMES.length]} #${idx + 1}`;
    const city = SAMPLE_CITIES[idx % SAMPLE_CITIES.length];

    return createAndAllocateLead({
      customerName,
      mobileNumber,
      city,
      serviceId: String(service._id),
      description: `Automated evaluation test enquiry #${idx + 1} for ${service.name} (${service.code}).`,
      isDemo: true,
    });
  });

  // Trigger all requests concurrently (never sequentially)
  const settled = await Promise.allSettled(tasks);
  const executionTimeMs = Date.now() - start;

  let successful = 0;
  let pending = 0;
  let duplicates = 0;
  let failed = 0;
  const details: Array<{
    index: number;
    outcome: 'ALLOCATED' | 'PENDING_ALLOCATION' | 'DUPLICATE' | 'FAILED';
    referenceId?: string;
    assignedProviders?: string[];
    reason?: string;
  }> = [];

  settled.forEach((entry, idx) => {
    if (entry.status === 'fulfilled') {
      const value = entry.value;
      if (value.allocationStatus === ALLOCATION_STATUSES.ALLOCATED) {
        successful++;
        details.push({
          index: idx + 1,
          outcome: 'ALLOCATED',
          referenceId: value.referenceId,
          assignedProviders: value.assignedProviders.map((p) => p.code),
        });
      } else {
        pending++;
        details.push({
          index: idx + 1,
          outcome: 'PENDING_ALLOCATION',
          referenceId: value.referenceId,
          reason: value.pendingReason ?? 'PENDING_ALLOCATION',
        });
      }
    } else {
      const err = entry.reason;
      if (err instanceof AppError && err.statusCode === 409) {
        duplicates++;
        details.push({
          index: idx + 1,
          outcome: 'DUPLICATE',
          reason: err.message,
        });
      } else {
        failed++;
        details.push({
          index: idx + 1,
          outcome: 'FAILED',
          reason: err instanceof Error ? err.message : 'Unexpected failure',
        });
      }
    }
  });

  return {
    serviceCode: service.code,
    serviceName: service.name,
    totalOperations: params.count,
    successful,
    pending,
    duplicates,
    failed,
    executionTimeMs,
    results: details,
  };
}

function buildSignedWebhookEnvelope(payload: PaymentWebhookPayload) {
  const env = getEnv();
  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = computeWebhookSignature(rawBody, timestamp, env.WEBHOOK_SECRET);
  return { rawBody, timestamp, signature };
}

export async function simulateSignedPaymentSuccess(params: {
  providerId: string;
  paymentReference?: string;
  eventId?: string;
}) {
  const start = Date.now();
  let paymentReference = params.paymentReference;

  if (!paymentReference) {
    const initiated = await initiateSubscriptionPayment({
      providerId: params.providerId,
      amount: 2999,
      currency: 'INR',
    });
    paymentReference = initiated.paymentReference;
  }

  const eventId = params.eventId || generateReferenceId('EVT-OK');
  const payload: PaymentWebhookPayload = {
    eventId,
    eventType: PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
    paymentReference,
    providerId: params.providerId,
    occurredAt: new Date().toISOString(),
  };

  const envelope = buildSignedWebhookEnvelope(payload);
  assertValidWebhookSignature({
    rawBody: envelope.rawBody,
    timestampHeader: envelope.timestamp,
    signatureHeader: envelope.signature,
  });

  const outcome = await processPaymentWebhookEvent(payload);
  return {
    executionTimeMs: Date.now() - start,
    signatureVerified: true,
    ...outcome,
  };
}

export async function simulateSignedPaymentFailure(params: {
  providerId: string;
  paymentReference?: string;
  eventId?: string;
}) {
  const start = Date.now();
  let paymentReference = params.paymentReference;

  if (!paymentReference) {
    const initiated = await initiateSubscriptionPayment({
      providerId: params.providerId,
      amount: 2999,
      currency: 'INR',
    });
    paymentReference = initiated.paymentReference;
  }

  const eventId = params.eventId || generateReferenceId('EVT-FAIL');
  const payload: PaymentWebhookPayload = {
    eventId,
    eventType: PAYMENT_EVENT_TYPES.PAYMENT_FAILED,
    paymentReference,
    providerId: params.providerId,
    failureReason: 'Simulated card declined by issuer',
    occurredAt: new Date().toISOString(),
  };

  const envelope = buildSignedWebhookEnvelope(payload);
  assertValidWebhookSignature({
    rawBody: envelope.rawBody,
    timestampHeader: envelope.timestamp,
    signatureHeader: envelope.signature,
  });

  const outcome = await processPaymentWebhookEvent(payload);
  return {
    executionTimeMs: Date.now() - start,
    signatureVerified: true,
    ...outcome,
  };
}

export async function simulateDuplicateWebhook(params: {
  providerId: string;
  paymentReference?: string;
  eventId?: string;
}) {
  const start = Date.now();
  let eventId = params.eventId;
  let paymentReference = params.paymentReference;

  if (!eventId || !paymentReference) {
    const lastEvent = await PaymentEventModel.findOne({
      providerId: params.providerId,
      eventType: PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
    })
      .sort({ createdAt: -1 })
      .lean();

    if (lastEvent) {
      eventId = eventId || lastEvent.eventId;
      paymentReference = paymentReference || lastEvent.paymentReference;
    } else {
      const first = await simulateSignedPaymentSuccess({ providerId: params.providerId });
      eventId = first.eventId;
      paymentReference = first.paymentReference;
    }
  }

  const payload: PaymentWebhookPayload = {
    eventId,
    eventType: PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
    paymentReference,
    providerId: params.providerId,
    occurredAt: new Date().toISOString(),
  };

  const envelope = buildSignedWebhookEnvelope(payload);
  assertValidWebhookSignature({
    rawBody: envelope.rawBody,
    timestampHeader: envelope.timestamp,
    signatureHeader: envelope.signature,
  });

  const outcome = await processPaymentWebhookEvent(payload);
  const provider = await ProviderModel.findById(params.providerId)
    .select('code remainingQuota subscriptionStatus')
    .lean();

  return {
    executionTimeMs: Date.now() - start,
    signatureVerified: true,
    currentRemainingQuota: provider?.remainingQuota,
    providerCode: provider?.code,
    ...outcome,
  };
}

export async function simulateInvalidWebhookSignature(params: { providerId: string }) {
  const start = Date.now();
  const payment = await PaymentModel.findOne({ providerId: params.providerId })
    .sort({ createdAt: -1 })
    .select('paymentReference')
    .lean();

  const payload: PaymentWebhookPayload = {
    eventId: generateReferenceId('EVT-BADSIG'),
    eventType: PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
    paymentReference: payment?.paymentReference || 'PAY-INVALID-TEST',
    providerId: params.providerId,
  };

  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const invalidSignature = crypto.randomBytes(32).toString('hex');

  try {
    assertValidWebhookSignature({
      rawBody,
      timestampHeader: timestamp,
      signatureHeader: invalidSignature,
    });
    return {
      rejected: false,
      executionTimeMs: Date.now() - start,
      message: 'Unexpectedly accepted invalid signature',
    };
  } catch (err) {
    return {
      rejected: true,
      httpStatus: err instanceof AppError ? err.statusCode : 401,
      errorCode: err instanceof AppError ? err.code : 'INVALID_WEBHOOK_SIGNATURE',
      reason: err instanceof Error ? err.message : 'Signature rejected',
      executionTimeMs: Date.now() - start,
    };
  }
}

export async function simulateNotificationFailure(params: {
  serviceCode: ServiceCode;
  processImmediately: boolean;
}) {
  const start = Date.now();
  const service = await ServiceModel.findOne({ code: params.serviceCode, isActive: true })
    .select('_id code name')
    .lean();
  if (!service) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', `Service ${params.serviceCode} not found`);
  }

  const created = await createAndAllocateLead({
    customerName: 'Notification Test Customer',
    mobileNumber: randomIndianMobile(),
    city: 'Bengaluru',
    serviceId: String(service._id),
    description: 'Simulated notification delivery failure test enquiry.',
    simulateNotificationFailure: true,
    isDemo: true,
  });

  const notifications = await NotificationModel.find({
    leadId: created.id,
  })
    .select('_id status recipientEmail providerId')
    .lean();

  const deliveryAttempts: Array<{
    notificationId: string;
    status: string;
    lastError: string | null;
  }> = [];

  if (params.processImmediately) {
    for (const notif of notifications) {
      const attempt = await retryNotificationById(String(notif._id));
      deliveryAttempts.push({
        notificationId: String(notif._id),
        status: attempt.status,
        lastError: attempt.lastError,
      });
    }
  } else {
    await NotificationModel.updateMany(
      { leadId: created.id },
      { $set: { status: NOTIFICATION_STATUSES.PENDING, nextRetryAt: new Date() } }
    );
  }

  return {
    executionTimeMs: Date.now() - start,
    leadReferenceId: created.referenceId,
    leadAllocationStatus: created.allocationStatus,
    assignedProviders: created.assignedProviders.map((p) => p.code),
    notificationsCreated: notifications.length,
    deliveryAttempts,
    note: 'Lead allocation remained intact despite simulated email notification failure.',
  };
}
