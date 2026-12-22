import { NextFunction, Request, Response } from 'express';
import {
  generateConcurrentTestLeads,
  simulateDuplicateWebhook,
  simulateInvalidWebhookSignature,
  simulateNotificationFailure,
  simulateSignedPaymentFailure,
  simulateSignedPaymentSuccess,
} from '../services/testToolsService';
import { sendSuccess } from '../utils/apiResponse';

export async function testGenerateLeadsController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await generateConcurrentTestLeads(req.body);
    sendSuccess(
      res,
      200,
      `Executed ${result.totalOperations} concurrent enquiry request(s).`,
      result
    );
  } catch (err) {
    next(err);
  }
}

export async function testPaymentSuccessController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await simulateSignedPaymentSuccess(req.body);
    sendSuccess(res, 200, 'Simulated signed payment success webhook.', result);
  } catch (err) {
    next(err);
  }
}

export async function testPaymentFailureController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await simulateSignedPaymentFailure(req.body);
    sendSuccess(res, 200, 'Simulated signed payment failure webhook.', result);
  } catch (err) {
    next(err);
  }
}

export async function testPaymentDuplicateController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await simulateDuplicateWebhook(req.body);
    sendSuccess(res, 200, 'Simulated duplicate webhook delivery.', result);
  } catch (err) {
    next(err);
  }
}

export async function testPaymentInvalidSignatureController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await simulateInvalidWebhookSignature(req.body);
    sendSuccess(
      res,
      200,
      result.rejected
        ? 'Invalid webhook signature was correctly rejected.'
        : 'Signature check did not reject invalid signature.',
      result
    );
  } catch (err) {
    next(err);
  }
}

export async function testNotificationFailureController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await simulateNotificationFailure(req.body);
    sendSuccess(res, 200, 'Simulated notification failure completed.', result);
  } catch (err) {
    next(err);
  }
}
