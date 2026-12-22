import {
  DEFAULT_MONTHLY_QUOTA,
  PAYMENT_EVENT_PROCESSING_STATUSES,
  PAYMENT_EVENT_TYPES,
  PAYMENT_STATUSES,
  PaymentEventModel,
  PaymentEventType,
  PaymentModel,
  ProviderModel,
  SUBSCRIPTION_STATUSES,
  SubscriptionModel,
  TransientConflictError,
  Types,
  withTransaction,
} from '@prowider/database';
import { AppError, isDuplicateKeyError } from '../utils/errors';
import { addMonthsUtc, generateReferenceId } from '../utils/format';
import { getEnv } from '../config/env';
import { verifyWebhookSignature } from '../utils/webhookCrypto';
import { logger } from '../config/logger';

export interface InitiateSubscriptionResult {
  paymentId: string;
  paymentReference: string;
  providerId: string;
  providerCode: string;
  amount: number;
  currency: string;
  status: string;
  message: string;
}

export async function initiateSubscriptionPayment(params: {
  providerId: string;
  amount: number;
  currency: string;
}): Promise<InitiateSubscriptionResult> {
  const provider = await ProviderModel.findById(params.providerId)
    .select('_id code name subscriptionStatus remainingQuota')
    .lean();

  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found');
  }

  const paymentReference = generateReferenceId('PAY');

  // Do NOT activate the subscription or modify quota here.
  // Activation occurs exclusively after a verified HMAC-signed payment.succeeded webhook.
  const payment = await PaymentModel.create({
    providerId: provider._id,
    subscriptionId: null,
    paymentReference,
    amount: params.amount,
    currency: params.currency,
    status: PAYMENT_STATUSES.PENDING,
    failureReason: null,
    completedAt: null,
  });

  logger.info('subscription_payment_initiated', {
    paymentReference,
    providerCode: provider.code,
    amount: params.amount,
    currency: params.currency,
  });

  return {
    paymentId: String(payment._id),
    paymentReference: payment.paymentReference,
    providerId: String(provider._id),
    providerCode: provider.code,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    message:
      'Payment initiated. Subscription and quota remain unchanged until payment verification webhook succeeds.',
  };
}

export interface PaymentWebhookPayload {
  eventId: string;
  eventType: PaymentEventType;
  paymentReference: string;
  providerId?: string;
  failureReason?: string;
  occurredAt?: string;
}

export interface WebhookProcessResult {
  idempotent: boolean;
  duplicateEvent: boolean;
  duplicatePayment: boolean;
  eventId: string;
  eventType: PaymentEventType;
  paymentReference: string;
  paymentStatus: string;
  processingStatus: string;
  subscriptionActivated: boolean;
  remainingQuota?: number;
  periodStart?: Date;
  periodEnd?: Date;
}

export function assertValidWebhookSignature(params: {
  rawBody: Buffer | undefined;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
}): void {
  if (!params.rawBody || params.rawBody.length === 0) {
    throw new AppError(400, 'MISSING_RAW_BODY', 'Raw request body is required for signature verification');
  }

  const env = getEnv();
  const verification = verifyWebhookSignature({
    rawBody: params.rawBody,
    timestampHeader: params.timestampHeader,
    signatureHeader: params.signatureHeader,
    secret: env.WEBHOOK_SECRET,
    toleranceSeconds: env.WEBHOOK_TOLERANCE_SECONDS,
  });

  if (!verification.valid) {
    throw new AppError(
      401,
      'INVALID_WEBHOOK_SIGNATURE',
      verification.reason || 'Webhook signature verification failed'
    );
  }
}

/**
 * Processes a verified payment webhook atomically inside a MongoDB transaction.
 * Enforces:
 * - Event ID uniqueness (duplicate webhook delivery returns idempotent 200)
 * - Completed payment protection (different event IDs referencing an already
 *   SUCCEEDED payment never reset quota or extend subscription again)
 * - Failed payments never activate subscriptions or reset quotas
 */
export async function processPaymentWebhookEvent(
  payload: PaymentWebhookPayload
): Promise<WebhookProcessResult> {
  try {
    return await withTransaction<WebhookProcessResult>(
      async (session) => {
        // 1. Check exact event idempotency
        const existingEvent = await PaymentEventModel.findOne({
          eventId: payload.eventId,
        }).session(session);

        if (existingEvent) {
          const existingPayment = await PaymentModel.findOne({
            paymentReference: existingEvent.paymentReference,
          })
            .select('status')
            .session(session)
            .lean();

          return {
            idempotent: true,
            duplicateEvent: true,
            duplicatePayment: false,
            eventId: existingEvent.eventId,
            eventType: existingEvent.eventType,
            paymentReference: existingEvent.paymentReference,
            paymentStatus: existingPayment?.status ?? PAYMENT_STATUSES.PENDING,
            processingStatus: existingEvent.processingStatus,
            subscriptionActivated: false,
          };
        }

        // 2. Verify payment reference exists
        const payment = await PaymentModel.findOne({
          paymentReference: payload.paymentReference,
        }).session(session);

        if (!payment) {
          throw new AppError(
            404,
            'PAYMENT_NOT_FOUND',
            'Referenced payment does not exist'
          );
        }

        // 3. Validate provider association when provided
        if (payload.providerId && String(payment.providerId) !== payload.providerId) {
          throw new AppError(
            400,
            'PROVIDER_PAYMENT_MISMATCH',
            'Webhook providerId does not match the payment record'
          );
        }

        const provider = await ProviderModel.findById(payment.providerId).session(session);
        if (!provider) {
          throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Associated provider not found');
        }

        const now = new Date();

        // 4. Handle failed payment event without activating subscription or resetting quota
        if (payload.eventType === PAYMENT_EVENT_TYPES.PAYMENT_FAILED) {
          if (payment.status === PAYMENT_STATUSES.SUCCEEDED) {
            await PaymentEventModel.create(
              [
                {
                  eventId: payload.eventId,
                  paymentReference: payment.paymentReference,
                  providerId: provider._id,
                  eventType: payload.eventType,
                  processingStatus:
                    PAYMENT_EVENT_PROCESSING_STATUSES.IGNORED_DUPLICATE_PAYMENT,
                  processingNotes: 'Payment was already completed; failed event ignored.',
                  processedAt: now,
                },
              ],
              { session }
            );

            return {
              idempotent: true,
              duplicateEvent: false,
              duplicatePayment: true,
              eventId: payload.eventId,
              eventType: payload.eventType,
              paymentReference: payment.paymentReference,
              paymentStatus: payment.status,
              processingStatus:
                PAYMENT_EVENT_PROCESSING_STATUSES.IGNORED_DUPLICATE_PAYMENT,
              subscriptionActivated: false,
              remainingQuota: provider.remainingQuota,
            };
          }

          await PaymentModel.updateOne(
            { _id: payment._id, status: { $ne: PAYMENT_STATUSES.SUCCEEDED } },
            {
              $set: {
                status: PAYMENT_STATUSES.FAILED,
                failureReason: payload.failureReason || 'Payment declined by gateway',
              },
            },
            { session }
          );

          await PaymentEventModel.create(
            [
              {
                eventId: payload.eventId,
                paymentReference: payment.paymentReference,
                providerId: provider._id,
                eventType: payload.eventType,
                processingStatus: PAYMENT_EVENT_PROCESSING_STATUSES.PROCESSED,
                processingNotes:
                  'Payment failure recorded; subscription and quota left unchanged.',
                processedAt: now,
              },
            ],
            { session }
          );

          return {
            idempotent: false,
            duplicateEvent: false,
            duplicatePayment: false,
            eventId: payload.eventId,
            eventType: payload.eventType,
            paymentReference: payment.paymentReference,
            paymentStatus: PAYMENT_STATUSES.FAILED,
            processingStatus: PAYMENT_EVENT_PROCESSING_STATUSES.PROCESSED,
            subscriptionActivated: false,
            remainingQuota: provider.remainingQuota,
          };
        }

        // 5. Handle payment.succeeded — prevent a second event ID from resetting an already-completed payment
        if (payment.status === PAYMENT_STATUSES.SUCCEEDED) {
          await PaymentEventModel.create(
            [
              {
                eventId: payload.eventId,
                paymentReference: payment.paymentReference,
                providerId: provider._id,
                eventType: payload.eventType,
                processingStatus:
                  PAYMENT_EVENT_PROCESSING_STATUSES.IGNORED_DUPLICATE_PAYMENT,
                processingNotes:
                  'Payment already completed by an earlier event; quota was not reset again.',
                processedAt: now,
              },
            ],
            { session }
          );

          return {
            idempotent: true,
            duplicateEvent: false,
            duplicatePayment: true,
            eventId: payload.eventId,
            eventType: payload.eventType,
            paymentReference: payment.paymentReference,
            paymentStatus: PAYMENT_STATUSES.SUCCEEDED,
            processingStatus:
              PAYMENT_EVENT_PROCESSING_STATUSES.IGNORED_DUPLICATE_PAYMENT,
            subscriptionActivated: false,
            remainingQuota: provider.remainingQuota,
          };
        }

        // Guard atomic state transition from non-SUCCEEDED -> SUCCEEDED
        const updatedPayment = await PaymentModel.findOneAndUpdate(
          { _id: payment._id, status: { $ne: PAYMENT_STATUSES.SUCCEEDED } },
          {
            $set: {
              status: PAYMENT_STATUSES.SUCCEEDED,
              completedAt: now,
              failureReason: null,
            },
          },
          { session, new: true }
        );

        if (!updatedPayment) {
          throw new TransientConflictError('Payment status changed concurrently');
        }

        const quotaResetValue = provider.monthlyQuotaLimit || DEFAULT_MONTHLY_QUOTA;
        const periodStart = now;
        const periodEnd = addMonthsUtc(now, 1);

        const [subscription] = await SubscriptionModel.create(
          [
            {
              providerId: provider._id as Types.ObjectId,
              status: SUBSCRIPTION_STATUSES.ACTIVE,
              periodStart,
              periodEnd,
              paymentReference: payment.paymentReference,
              quotaLimit: quotaResetValue,
            },
          ],
          { session }
        );

        await PaymentModel.updateOne(
          { _id: payment._id },
          { $set: { subscriptionId: subscription._id } },
          { session }
        );

        // Reset quota to 10 (monthlyQuotaLimit) and start new subscription billing cycle.
        // Historical assignments remain completely intact.
        await ProviderModel.updateOne(
          { _id: provider._id },
          {
            $set: {
              subscriptionStatus: SUBSCRIPTION_STATUSES.ACTIVE,
              currentSubscriptionPeriod: {
                start: periodStart,
                end: periodEnd,
              },
              remainingQuota: quotaResetValue,
            },
          },
          { session }
        );

        await PaymentEventModel.create(
          [
            {
              eventId: payload.eventId,
              paymentReference: payment.paymentReference,
              providerId: provider._id,
              eventType: payload.eventType,
              processingStatus: PAYMENT_EVENT_PROCESSING_STATUSES.PROCESSED,
              processingNotes: `Subscription activated and quota reset to ${quotaResetValue}.`,
              processedAt: now,
            },
          ],
          { session }
        );

        return {
          idempotent: false,
          duplicateEvent: false,
          duplicatePayment: false,
          eventId: payload.eventId,
          eventType: payload.eventType,
          paymentReference: payment.paymentReference,
          paymentStatus: PAYMENT_STATUSES.SUCCEEDED,
          processingStatus: PAYMENT_EVENT_PROCESSING_STATUSES.PROCESSED,
          subscriptionActivated: true,
          remainingQuota: quotaResetValue,
          periodStart,
          periodEnd,
        };
      },
      { maxRetries: 12, baseDelayMs: 20, maxDelayMs: 250 }
    );
  } catch (error) {
    // Race condition: two concurrent identical webhook eventIds hit the unique index
    if (isDuplicateKeyError(error)) {
      const existing = await PaymentEventModel.findOne({
        eventId: payload.eventId,
      }).lean();
      if (existing) {
        return {
          idempotent: true,
          duplicateEvent: true,
          duplicatePayment: false,
          eventId: existing.eventId,
          eventType: existing.eventType,
          paymentReference: existing.paymentReference,
          paymentStatus: PAYMENT_STATUSES.SUCCEEDED,
          processingStatus: existing.processingStatus,
          subscriptionActivated: false,
        };
      }
    }
    throw error;
  }
}
