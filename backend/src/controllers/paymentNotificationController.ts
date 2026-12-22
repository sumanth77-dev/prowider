import { NextFunction, Request, Response } from 'express';
import { LeadModel, NotificationModel } from '@prowider/database';
import { AppError } from '../utils/errors';
import {
  assertValidWebhookSignature,
  initiateSubscriptionPayment,
  processPaymentWebhookEvent,
} from '../services/paymentService';
import {
  listFailedNotifications,
  retryNotificationById,
} from '../services/notificationService';
import { sendSuccess } from '../utils/apiResponse';

export async function subscribeController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await initiateSubscriptionPayment(req.body);
    sendSuccess(res, 201, result.message, result);
  } catch (err) {
    next(err);
  }
}

export async function paymentWebhookController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    assertValidWebhookSignature({
      rawBody: req.rawBody,
      timestampHeader: req.get('x-prowider-timestamp'),
      signatureHeader: req.get('x-prowider-signature'),
    });

    const outcome = await processPaymentWebhookEvent(req.body);
    const message = outcome.duplicateEvent
      ? 'Duplicate webhook event ignored (idempotent).'
      : outcome.duplicatePayment
        ? 'Payment already completed; quota was not reset again.'
        : outcome.subscriptionActivated
          ? 'Payment verified. Subscription activated and quota reset.'
          : 'Payment event processed.';

    sendSuccess(res, 200, message, outcome);
  } catch (err) {
    next(err);
  }
}

export async function getFailedNotificationsController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { page, limit } = req.query as unknown as { page: number; limit: number };
    const demoOnly = Boolean(req.user?.role === 'EVALUATOR' && req.user?.isDemo);
    const data = await listFailedNotifications({ page, limit, demoOnly });
    sendSuccess(res, 200, 'Failed notifications retrieved', data);
  } catch (err) {
    next(err);
  }
}

export async function retryNotificationController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params as { id: string };
    if (req.user?.role === 'EVALUATOR' && req.user?.isDemo) {
      const notif = await NotificationModel.findById(id).select('leadId').lean();
      if (!notif) {
        throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
      }
      const lead = await LeadModel.findById(notif.leadId).select('isDemo').lean();
      if (!lead || !lead.isDemo) {
        throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Demo notification not found');
      }
    }
    const clearSimulation = req.body?.clearFailureSimulation === true;
    const result = await retryNotificationById(id, {
      clearFailureSimulation: clearSimulation,
    });
    const message =
      result.status === 'SENT'
        ? result.alreadySent
          ? 'Notification was already delivered.'
          : 'Notification retried and delivered.'
        : 'Notification retry attempted but delivery failed.';

    sendSuccess(res, 200, message, result);
  } catch (err) {
    next(err);
  }
}
