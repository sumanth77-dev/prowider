import { Router } from 'express';
import { checkTransactionSupport, getDatabaseHealth } from '@prowider/database';
import {
  createEvaluationTokenController,
  evaluatorSessionController,
  listEvaluationTokensController,
  loginController,
  logoutController,
  meController,
  revokeEvaluationTokenController,
} from '../controllers/authController';
import {
  createLeadController,
  getDashboardSummaryController,
  getPendingLeadsController,
  getProviderLeadsController,
  getProvidersController,
  getServicesController,
  retryLeadAllocationController,
} from '../controllers/leadController';
import {
  getFailedNotificationsController,
  paymentWebhookController,
  retryNotificationController,
  subscribeController,
} from '../controllers/paymentNotificationController';
import {
  testGenerateLeadsController,
  testNotificationFailureController,
  testPaymentDuplicateController,
  testPaymentFailureController,
  testPaymentInvalidSignatureController,
  testPaymentSuccessController,
} from '../controllers/testToolsController';
import { attachOptionalAuth, requireAuth, requireRole } from '../middleware/auth';
import { requireCsrf } from '../middleware/csrf';
import { createLoginLimiter, createPublicLeadLimiter } from '../middleware/rateLimit';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  createEvaluationTokenSchema,
  createLeadSchema,
  evaluatorSessionSchema,
  idParamSchema,
  loginSchema,
  paginationQuerySchema,
  paymentWebhookSchema,
  providersQuerySchema,
  subscribeSchema,
  testGenerateLeadsSchema,
  testNotificationFailureSchema,
  testPaymentSchema,
} from '../validators';
import { sendSuccess } from '../utils/apiResponse';

export function createApiRouter(): Router {
  const router = Router();
  const publicLeadLimiter = createPublicLeadLimiter();
  const loginLimiter = createLoginLimiter();

  // System health
  router.get('/health', async (_req, res) => {
    const db = getDatabaseHealth();
    const transactionsSupported = db.connected ? await checkTransactionSupport() : false;
    const status = db.connected && transactionsSupported ? 200 : 503;

    sendSuccess(res, status, status === 200 ? 'Healthy' : 'Degraded', {
      uptimeSeconds: Math.floor(process.uptime()),
      databaseConnected: db.connected,
      transactionsSupported,
      timestamp: new Date().toISOString(),
    });
  });

  // Public endpoints
  router.get('/services', getServicesController);
  router.post(
    '/leads',
    publicLeadLimiter,
    attachOptionalAuth,
    validateBody(createLeadSchema),
    createLeadController
  );

  // Authentication endpoints
  router.post(
    '/auth/login',
    loginLimiter,
    validateBody(loginSchema),
    loginController
  );
  router.post(
    '/auth/evaluator-session',
    loginLimiter,
    validateBody(evaluatorSessionSchema),
    evaluatorSessionController
  );
  router.post('/auth/logout', requireAuth, requireCsrf, logoutController);
  router.get('/auth/me', requireAuth, meController);

  // Admin-only evaluation token management
  router.get(
    '/admin/evaluation-tokens',
    requireAuth,
    requireRole('ADMIN'),
    listEvaluationTokensController
  );
  router.post(
    '/admin/evaluation-tokens',
    requireAuth,
    requireRole('ADMIN'),
    requireCsrf,
    validateBody(createEvaluationTokenSchema),
    createEvaluationTokenController
  );
  router.delete(
    '/admin/evaluation-tokens/:id',
    requireAuth,
    requireRole('ADMIN'),
    requireCsrf,
    validateParams(idParamSchema),
    revokeEvaluationTokenController
  );

  // Payment webhook (public endpoint strictly verified via HMAC-SHA256 raw-body signature)
  router.post(
    '/webhook/payment-success',
    validateBody(paymentWebhookSchema),
    paymentWebhookController
  );

  // Protected Dashboard endpoints
  router.get(
    '/dashboard/summary',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    getDashboardSummaryController
  );
  router.get(
    '/providers',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    validateQuery(providersQuerySchema),
    getProvidersController
  );
  router.get(
    '/providers/:id/leads',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    validateParams(idParamSchema),
    validateQuery(paginationQuerySchema),
    getProviderLeadsController
  );
  router.get(
    '/leads/pending',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    validateQuery(paginationQuerySchema),
    getPendingLeadsController
  );

  // Production Subscription & Payment initiation (ADMIN only — evaluators use /api/test/payment/*)
  router.post(
    '/subscribe',
    requireAuth,
    requireRole('ADMIN'),
    requireCsrf,
    validateBody(subscribeSchema),
    subscribeController
  );

  // Protected Recovery endpoints
  router.post(
    '/leads/:id/retry',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateParams(idParamSchema),
    retryLeadAllocationController
  );
  router.get(
    '/notifications/failed',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    validateQuery(paginationQuerySchema),
    getFailedNotificationsController
  );
  router.post(
    '/notifications/:id/retry',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateParams(idParamSchema),
    retryNotificationController
  );

  // Protected Testing Panel endpoints
  router.post(
    '/test/generate-leads',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateBody(testGenerateLeadsSchema),
    testGenerateLeadsController
  );
  router.post(
    '/test/payment/success',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateBody(testPaymentSchema),
    testPaymentSuccessController
  );
  router.post(
    '/test/payment/failure',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateBody(testPaymentSchema),
    testPaymentFailureController
  );
  router.post(
    '/test/payment/duplicate',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateBody(testPaymentSchema),
    testPaymentDuplicateController
  );
  router.post(
    '/test/payment/invalid-signature',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateBody(testPaymentSchema),
    testPaymentInvalidSignatureController
  );
  router.post(
    '/test/notifications/failure',
    requireAuth,
    requireRole('ADMIN', 'EVALUATOR'),
    requireCsrf,
    validateBody(testNotificationFailureSchema),
    testNotificationFailureController
  );

  return router;
}
