import request from 'supertest';
import crypto from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ALLOCATION_STATUSES,
  AllocationStateModel,
  connectDatabase,
  disconnectDatabase,
  ensureIndexes,
  EvaluationTokenModel,
  LeadAssignmentModel,
  LeadModel,
  NOTIFICATION_STATUSES,
  NotificationModel,
  PAYMENT_EVENT_TYPES,
  PAYMENT_STATUSES,
  PaymentEventModel,
  PaymentModel,
  PENDING_REASONS,
  ProviderModel,
  seedDatabase,
  SERVICE_CODES,
  ServiceModel,
  SubscriptionModel,
} from '@prowider/database';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { computeWebhookSignature } from '../src/utils/webhookCrypto';
import { processDueNotifications } from '../src/services/notificationService';
import { startTestReplicaSet, TestMongoHandle } from './helpers/mongoReplSet';

const TEST_ADMIN_EMAIL = 'test-admin@prowider.example';
const TEST_ADMIN_PASSWORD = 'StrongTestPassword!123';
const TEST_WEBHOOK_SECRET = 'test-webhook-secret-key-at-least-32-chars';

describe('Prowider — Complete End-to-End, Allocation, Concurrency & Security Suite', () => {
  let mongo: TestMongoHandle;
  let app: ReturnType<typeof createApp>;
  let authAgent: ReturnType<typeof request.agent>;
  let csrfToken: string;

  async function resetAndSeed() {
    await Promise.all([
      LeadAssignmentModel.deleteMany({}),
      NotificationModel.deleteMany({}),
      LeadModel.deleteMany({}),
      PaymentEventModel.deleteMany({}),
      PaymentModel.deleteMany({}),
      SubscriptionModel.deleteMany({}),
      AllocationStateModel.deleteMany({}),
      ProviderModel.deleteMany({}),
      ServiceModel.deleteMany({}),
      EvaluationTokenModel.deleteMany({}),
    ]);
    await seedDatabase({
      adminEmail: TEST_ADMIN_EMAIL,
      adminPassword: TEST_ADMIN_PASSWORD,
      adminName: 'Test Evaluator',
    });
  }

  async function getServiceId(code: string): Promise<string> {
    const doc = await ServiceModel.findOne({ code }).lean();
    if (!doc) throw new Error(`Missing service ${code}`);
    return String(doc._id);
  }

  async function getProvider(code: string) {
    const doc = await ProviderModel.findOne({ code }).lean();
    if (!doc) throw new Error(`Missing provider ${code}`);
    return doc;
  }

  function signedWebhookHeaders(payloadObj: unknown, timestampOverride?: number) {
    const raw = JSON.stringify(payloadObj);
    const ts = String(timestampOverride ?? Math.floor(Date.now() / 1000));
    const sig = computeWebhookSignature(raw, ts, TEST_WEBHOOK_SECRET);
    return {
      raw,
      headers: {
        'Content-Type': 'application/json',
        'X-Prowider-Timestamp': ts,
        'X-Prowider-Signature': sig,
      },
    };
  }

  beforeAll(async () => {
    mongo = await startTestReplicaSet();
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_URI = mongo.uri;
    process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters';
    process.env.WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:3000';
    process.env.COOKIE_SECURE = 'false';
    process.env.NOTIFICATION_WORKER_ENABLED = 'false';
    resetEnvCache();

    await connectDatabase({ uri: mongo.uri });
    await ensureIndexes();
    await resetAndSeed();

    app = createApp();
    authAgent = request.agent(app);

    const loginRes = await authAgent
      .post('/api/auth/login')
      .send({ email: TEST_ADMIN_EMAIL, password: TEST_ADMIN_PASSWORD });

    expect(loginRes.status).toBe(200);
    csrfToken = loginRes.body.data.csrfToken;
    expect(csrfToken).toBeTruthy();
  });

  beforeEach(async () => {
    await resetAndSeed();
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongo) {
      await mongo.stop();
    }
  });

  it('1. accepts a valid customer enquiry and allocates to 3 providers', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);
    const res = await request(app).post('/api/leads').send({
      customerName: 'Aarav Sharma',
      mobileNumber: '9876543210',
      city: 'Bengaluru',
      serviceId: s1,
      description: 'Need 2BHK house shifting next weekend.',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.referenceId).toMatch(/^PW-/);
    expect(res.body.data.allocationStatus).toBe(ALLOCATION_STATUSES.ALLOCATED);
    expect(res.body.data.assignedProviders).toHaveLength(3);
  });

  it('2. rejects duplicate mobile number and service with HTTP 409 across formatting variants', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);
    const first = await request(app).post('/api/leads').send({
      customerName: 'Diya Nair',
      mobileNumber: '9876543210',
      city: 'Kochi',
      serviceId: s1,
      description: 'Need packing and moving service for flat.',
    });
    expect(first.status).toBe(201);

    const dup = await request(app).post('/api/leads').send({
      customerName: 'Diya Nair',
      mobileNumber: '+91 98765-43210',
      city: 'Kochi',
      serviceId: s1,
      description: 'Submitting again with international format.',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_ENQUIRY');
  });

  it('3. allows same mobile number for different services', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);
    const s2 = await getServiceId(SERVICE_CODES.SERVICE_2);

    const r1 = await request(app).post('/api/leads').send({
      customerName: 'Rohan Verma',
      mobileNumber: '9123456789',
      city: 'Pune',
      serviceId: s1,
      description: 'Home relocation enquiry for Service 1.',
    });
    const r2 = await request(app).post('/api/leads').send({
      customerName: 'Rohan Verma',
      mobileNumber: '09123456789',
      city: 'Pune',
      serviceId: s2,
      description: 'Office relocation enquiry for Service 2.',
    });

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(await LeadModel.countDocuments({ normalizedMobile: '+919123456789' })).toBe(2);
  });

  it('4. allocates Service 1 correctly (P1 mandatory + 2 from P2/P3/P4)', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);
    const res = await request(app).post('/api/leads').send({
      customerName: 'S1 Customer',
      mobileNumber: '9000000001',
      city: 'Mumbai',
      serviceId: s1,
      description: 'Service 1 routing verification test.',
    });
    expect(res.status).toBe(201);
    const codes = res.body.data.assignedProviders.map((p: any) => p.code);
    expect(codes).toContain('P1');
    expect(new Set(codes).size).toBe(3);
    expect(codes.every((c: string) => ['P1', 'P2', 'P3', 'P4'].includes(c))).toBe(true);
  });

  it('5. allocates Service 2 correctly (P5 mandatory + 2 from P6/P7/P8)', async () => {
    const s2 = await getServiceId(SERVICE_CODES.SERVICE_2);
    const res = await request(app).post('/api/leads').send({
      customerName: 'S2 Customer',
      mobileNumber: '9000000002',
      city: 'Delhi',
      serviceId: s2,
      description: 'Service 2 routing verification test.',
    });
    expect(res.status).toBe(201);
    const codes = res.body.data.assignedProviders.map((p: any) => p.code);
    expect(codes).toContain('P5');
    expect(new Set(codes).size).toBe(3);
    expect(codes.every((c: string) => ['P5', 'P6', 'P7', 'P8'].includes(c))).toBe(true);
  });

  it('6. allocates Service 3 correctly (P1 & P4 mandatory + 1 from P2/P3/P5/P6/P7/P8)', async () => {
    const s3 = await getServiceId(SERVICE_CODES.SERVICE_3);
    const res = await request(app).post('/api/leads').send({
      customerName: 'S3 Customer',
      mobileNumber: '9000000003',
      city: 'Hyderabad',
      serviceId: s3,
      description: 'Service 3 routing verification test.',
    });
    expect(res.status).toBe(201);
    const codes = res.body.data.assignedProviders.map((p: any) => p.code);
    expect(codes).toContain('P1');
    expect(codes).toContain('P4');
    expect(new Set(codes).size).toBe(3);
  });

  it('7. rotates optional providers fairly using Round Robin across sequential leads', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);
    const optionalSets: string[][] = [];

    for (let i = 1; i <= 3; i++) {
      const res = await request(app).post('/api/leads').send({
        customerName: `RR User ${i}`,
        mobileNumber: `900000010${i}`,
        city: 'Chennai',
        serviceId: s1,
        description: `Round robin test enquiry #${i}.`,
      });
      expect(res.status).toBe(201);
      const optionals = res.body.data.assignedProviders
        .filter((p: any) => p.code !== 'P1')
        .map((p: any) => p.code)
        .sort();
      optionalSets.push(optionals);
    }

    expect(optionalSets[0]).toEqual(['P2', 'P3']);
    expect(optionalSets[1]).toEqual(['P2', 'P4']);
    expect(optionalSets[2]).toEqual(['P3', 'P4']);
  });

  it('8. excludes inactive optional providers during allocation', async () => {
    await ProviderModel.updateOne({ code: 'P2' }, { $set: { isActive: false } });
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);

    const res = await request(app).post('/api/leads').send({
      customerName: 'Inactive Filter User',
      mobileNumber: '9000000201',
      city: 'Bengaluru',
      serviceId: s1,
      description: 'Should skip inactive optional provider P2.',
    });
    expect(res.status).toBe(201);
    const codes = res.body.data.assignedProviders.map((p: any) => p.code).sort();
    expect(codes).toEqual(['P1', 'P3', 'P4']);
  });

  it('9. marks lead as pending when mandatory provider quota is exhausted', async () => {
    await ProviderModel.updateOne({ code: 'P1' }, { $set: { remainingQuota: 0 } });
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);

    const res = await request(app).post('/api/leads').send({
      customerName: 'Exhausted User',
      mobileNumber: '9000000301',
      city: 'Jaipur',
      serviceId: s1,
      description: 'Mandatory provider P1 has zero remaining quota.',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.allocationStatus).toBe(ALLOCATION_STATUSES.PENDING_ALLOCATION);
    expect(res.body.data.pendingReason).toBe(
      PENDING_REASONS.MANDATORY_PROVIDER_QUOTA_EXHAUSTED
    );
    expect(await LeadAssignmentModel.countDocuments({ leadId: res.body.data.id })).toBe(0);
  });

  it('10. marks lead pending with INSUFFICIENT_ELIGIBLE_PROVIDERS when fewer than 3 eligible', async () => {
    await ProviderModel.updateMany(
      { code: { $in: ['P2', 'P3'] } },
      { $set: { remainingQuota: 0 } }
    );
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);

    const res = await request(app).post('/api/leads').send({
      customerName: 'Insufficient User',
      mobileNumber: '9000000401',
      city: 'Surat',
      serviceId: s1,
      description: 'Only P1 and P4 are available for Service 1.',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.allocationStatus).toBe(ALLOCATION_STATUSES.PENDING_ALLOCATION);
    expect(res.body.data.pendingReason).toBe(
      PENDING_REASONS.INSUFFICIENT_ELIGIBLE_PROVIDERS
    );
    expect((await getProvider('P1')).remainingQuota).toBe(10);
    expect((await getProvider('P4')).remainingQuota).toBe(10);
  });

  it('11, 13, 14, 15. safely handles 20 simultaneous enquiries with strict invariants', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);

    // Fire 20 simultaneous requests; P1 starts with quota 10 so exactly 10 should allocate
    // and 10 should safely become PENDING_ALLOCATION without negative quota or partial assignments.
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app)
          .post('/api/leads')
          .send({
            customerName: `Burst User ${i + 1}`,
            mobileNumber: `98000000${String(i).padStart(2, '0')}`,
            city: 'Bengaluru',
            serviceId: s1,
            description: `Concurrent load test enquiry #${i + 1}.`,
          })
      )
    );

    expect(responses.every((r) => r.status === 201)).toBe(true);

    const allocatedLeads = await LeadModel.find({
      allocationStatus: ALLOCATION_STATUSES.ALLOCATED,
    }).lean();
    const pendingLeads = await LeadModel.find({
      allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
    }).lean();

    expect(allocatedLeads).toHaveLength(10);
    expect(pendingLeads).toHaveLength(10);

    // No partial allocations: every allocated lead has exactly 3 distinct provider assignments
    for (const lead of allocatedLeads) {
      const assignments = await LeadAssignmentModel.find({ leadId: lead._id }).lean();
      expect(assignments).toHaveLength(3);
      expect(new Set(assignments.map((a) => String(a.providerId))).size).toBe(3);
    }
    // Every pending lead has 0 assignments
    for (const lead of pendingLeads) {
      expect(await LeadAssignmentModel.countDocuments({ leadId: lead._id })).toBe(0);
    }

    // No negative quotas and exact total quota consumption = 30
    const providers = await ProviderModel.find({
      code: { $in: ['P1', 'P2', 'P3', 'P4'] },
    }).lean();
    for (const p of providers) {
      expect(p.remainingQuota).toBeGreaterThanOrEqual(0);
    }
    const p1 = providers.find((p) => p.code === 'P1')!;
    expect(p1.remainingQuota).toBe(0);

    const totalRemaining = providers.reduce((sum, p) => sum + p.remainingQuota, 0);
    expect(totalRemaining).toBe(40 - 30);

    // Verify fair distribution across P2, P3, P4 (20 optional slots across 3 -> 7, 7, 6)
    const counts = await Promise.all(
      ['P2', 'P3', 'P4'].map(async (code) => {
        const p = await getProvider(code);
        return LeadAssignmentModel.countDocuments({ providerId: p._id });
      })
    );
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it('12. safely rejects simultaneous duplicate enquiries leaving only 1 record', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        request(app).post('/api/leads').send({
          customerName: `Dup Burst ${i}`,
          mobileNumber: '9988776655',
          city: 'Mumbai',
          serviceId: s1,
          description: 'Simultaneous duplicate enquiry race test.',
        })
      )
    );

    const created = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);
    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    expect(await LeadModel.countDocuments({ normalizedMobile: '+919988776655' })).toBe(1);
  });

  it('16, 19, 20. processes signed payment webhook, prevents duplicate event and duplicate completed payment resets', async () => {
    const p1 = await getProvider('P1');
    await ProviderModel.updateOne({ _id: p1._id }, { $set: { remainingQuota: 2 } });

    const subRes = await authAgent
      .post('/api/subscribe')
      .set('X-CSRF-Token', csrfToken)
      .send({ providerId: String(p1._id), amount: 2999, currency: 'INR' });
    expect(subRes.status).toBe(201);
    const paymentRef = subRes.body.data.paymentReference;

    // Quota must NOT reset before webhook verification
    expect((await getProvider('P1')).remainingQuota).toBe(2);

    // 16. Signed success webhook resets quota to 10
    const evt1 = {
      eventId: 'evt-success-001',
      eventType: PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
      paymentReference: paymentRef,
      providerId: String(p1._id),
    };
    const signed1 = signedWebhookHeaders(evt1);
    const wh1 = await request(app)
      .post('/api/webhook/payment-success')
      .set(signed1.headers)
      .send(signed1.raw);
    expect(wh1.status).toBe(200);
    expect(wh1.body.data.subscriptionActivated).toBe(true);
    expect((await getProvider('P1')).remainingQuota).toBe(10);

    // Consume 3 leads so quota drops to 7
    await ProviderModel.updateOne({ _id: p1._id }, { $set: { remainingQuota: 7 } });

    // 19. Replay exact same eventId -> idempotent, quota stays 7
    const whDupEvent = await request(app)
      .post('/api/webhook/payment-success')
      .set(signed1.headers)
      .send(signed1.raw);
    expect(whDupEvent.status).toBe(200);
    expect(whDupEvent.body.data.duplicateEvent).toBe(true);
    expect((await getProvider('P1')).remainingQuota).toBe(7);

    // 20. Different eventId referencing same completed payment -> ignored, quota stays 7
    const evt2 = {
      eventId: 'evt-success-002-different',
      eventType: PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
      paymentReference: paymentRef,
      providerId: String(p1._id),
    };
    const signed2 = signedWebhookHeaders(evt2);
    const whDupPay = await request(app)
      .post('/api/webhook/payment-success')
      .set(signed2.headers)
      .send(signed2.raw);
    expect(whDupPay.status).toBe(200);
    expect(whDupPay.body.data.duplicatePayment).toBe(true);
    expect((await getProvider('P1')).remainingQuota).toBe(7);
    expect(await PaymentEventModel.countDocuments({ paymentReference: paymentRef })).toBe(2);
  });

  it('17. handles failed payment webhook without resetting quota or activating payment', async () => {
    const p1 = await getProvider('P1');
    await ProviderModel.updateOne({ _id: p1._id }, { $set: { remainingQuota: 1 } });

    const subRes = await authAgent
      .post('/api/subscribe')
      .set('X-CSRF-Token', csrfToken)
      .send({ providerId: String(p1._id), amount: 2999, currency: 'INR' });
    const paymentRef = subRes.body.data.paymentReference;

    const evt = {
      eventId: 'evt-fail-001',
      eventType: PAYMENT_EVENT_TYPES.PAYMENT_FAILED,
      paymentReference: paymentRef,
      providerId: String(p1._id),
      failureReason: 'Insufficient funds',
    };
    const signed = signedWebhookHeaders(evt);
    const res = await request(app)
      .post('/api/webhook/payment-success')
      .set(signed.headers)
      .send(signed.raw);

    expect(res.status).toBe(200);
    expect(res.body.data.subscriptionActivated).toBe(false);
    expect((await getProvider('P1')).remainingQuota).toBe(1);
    const payment = await PaymentModel.findOne({ paymentReference: paymentRef }).lean();
    expect(payment?.status).toBe(PAYMENT_STATUSES.FAILED);
  });

  it('18. rejects invalid webhook signature and stale timestamps', async () => {
    const payload = {
      eventId: 'evt-invalid-sig-001',
      eventType: PAYMENT_EVENT_TYPES.PAYMENT_SUCCEEDED,
      paymentReference: 'PAY-FAKE-001',
    };
    const badRes = await request(app)
      .post('/api/webhook/payment-success')
      .set('X-Prowider-Timestamp', String(Math.floor(Date.now() / 1000)))
      .set('X-Prowider-Signature', crypto.randomBytes(32).toString('hex'))
      .send(payload);
    expect(badRes.status).toBe(401);
    expect(badRes.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // Stale timestamp (10 minutes old) signed with valid secret must still be rejected
    const staleTs = Math.floor(Date.now() / 1000) - 600;
    const staleSigned = signedWebhookHeaders(payload, staleTs);
    const staleRes = await request(app)
      .post('/api/webhook/payment-success')
      .set(staleSigned.headers)
      .send(staleSigned.raw);
    expect(staleRes.status).toBe(401);
    expect(staleRes.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('21. preserves lead allocation when notifications fail and recovers on retry', async () => {
    const simRes = await authAgent
      .post('/api/test/notifications/failure')
      .set('X-CSRF-Token', csrfToken)
      .send({ serviceCode: 'SERVICE_1', processImmediately: true });

    expect(simRes.status).toBe(200);
    expect(simRes.body.data.leadAllocationStatus).toBe(ALLOCATION_STATUSES.ALLOCATED);

    const failedNotifs = await NotificationModel.find({
      status: NOTIFICATION_STATUSES.FAILED,
    }).lean();
    expect(failedNotifs).toHaveLength(3);

    const target = failedNotifs[0];
    const retryRes = await authAgent
      .post(`/api/notifications/${String(target._id)}/retry`)
      .set('X-CSRF-Token', csrfToken)
      .send({ clearFailureSimulation: true });

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.status).toBe(NOTIFICATION_STATUSES.SENT);

    // Retrying notifications must never recreate lead assignments
    expect(await LeadAssignmentModel.countDocuments({ leadId: target.leadId })).toBe(3);

    // Clear simulation on remaining two and verify worker picks them up once due
    await NotificationModel.updateMany(
      { status: NOTIFICATION_STATUSES.FAILED },
      { $set: { simulateFailure: false, nextRetryAt: new Date(Date.now() - 1000) } }
    );
    const workerOutcome = await processDueNotifications(10);
    expect(workerOutcome.sent).toBe(2);
  });

  it('22. recovers pending lead allocation safely without duplicate assignments', async () => {
    await ProviderModel.updateOne({ code: 'P1' }, { $set: { remainingQuota: 0 } });
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);

    const leadRes = await request(app).post('/api/leads').send({
      customerName: 'Recovery Customer',
      mobileNumber: '9000000501',
      city: 'Kolkata',
      serviceId: s1,
      description: 'Should start pending and recover after quota reset.',
    });
    const leadId = leadRes.body.data.id;
    expect(leadRes.body.data.allocationStatus).toBe(ALLOCATION_STATUSES.PENDING_ALLOCATION);

    // Restore quota via verified payment simulation
    const p1 = await getProvider('P1');
    await authAgent
      .post('/api/test/payment/success')
      .set('X-CSRF-Token', csrfToken)
      .send({ providerId: String(p1._id) });

    // Retry concurrently twice — must still create exactly 3 assignments total
    const [retry1, retry2] = await Promise.all([
      authAgent.post(`/api/leads/${leadId}/retry`).set('X-CSRF-Token', csrfToken),
      authAgent.post(`/api/leads/${leadId}/retry`).set('X-CSRF-Token', csrfToken),
    ]);

    expect(retry1.status).toBe(200);
    expect(retry2.status).toBe(200);
    expect(await LeadAssignmentModel.countDocuments({ leadId })).toBe(3);
    const updatedLead = await LeadModel.findById(leadId).lean();
    expect(updatedLead?.allocationStatus).toBe(ALLOCATION_STATUSES.ALLOCATED);
  });

  it('23. rejects unauthorized access to dashboard and testing APIs and blocks Mongo operators', async () => {
    const anonSummary = await request(app).get('/api/dashboard/summary');
    expect(anonSummary.status).toBe(401);

    const anonTest = await request(app)
      .post('/api/test/generate-leads')
      .send({ count: 1, serviceCode: 'SERVICE_1' });
    expect(anonTest.status).toBe(401);

    // Missing CSRF token on cookie-authenticated mutation must be rejected
    const noCsrf = await authAgent
      .post('/api/test/generate-leads')
      .send({ count: 1, serviceCode: 'SERVICE_1' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    // Mongo operator injection must be rejected
    const injection = await request(app).post('/api/auth/login').send({
      email: { $gt: '' },
      password: 'x',
    });
    expect(injection.status).toBe(400);
    expect(injection.body.error.code).toBe('UNSAFE_INPUT');
  });

  it('24. persists Round Robin rotation cursor across app restart', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);

    // First lead uses P2, P3 -> cursor advances from 0 to 2
    const r1 = await request(app).post('/api/leads').send({
      customerName: 'Before Restart',
      mobileNumber: '9000000601',
      city: 'Bengaluru',
      serviceId: s1,
      description: 'Pre-restart allocation check.',
    });
    expect(r1.status).toBe(201);
    const firstOpt = r1.body.data.assignedProviders
      .filter((p: any) => p.code !== 'P1')
      .map((p: any) => p.code)
      .sort();
    expect(firstOpt).toEqual(['P2', 'P3']);

    // Simulate full backend restart with a fresh Express app instance & DB reconnection
    await disconnectDatabase();
    resetEnvCache();
    await connectDatabase({ uri: mongo.uri });
    const restartedApp = createApp();

    const r2 = await request(restartedApp).post('/api/leads').send({
      customerName: 'After Restart',
      mobileNumber: '9000000602',
      city: 'Bengaluru',
      serviceId: s1,
      description: 'Post-restart allocation check.',
    });
    expect(r2.status).toBe(201);
    const secondOpt = r2.body.data.assignedProviders
      .filter((p: any) => p.code !== 'P1')
      .map((p: any) => p.code)
      .sort();
    // Next from cursor=2 in [P2, P3, P4] picks P4 then wraps to P2
    expect(secondOpt).toEqual(['P2', 'P4']);
  });

  it('25. supports zero-login evaluation token exchange, strict role isolation, PII hiding, and instant revocation', async () => {
    const s1 = await getServiceId(SERVICE_CODES.SERVICE_1);
    const p1 = await getProvider('P1');

    // Create a real (non-demo) customer lead first
    const realLeadRes = await request(app).post('/api/leads').send({
      customerName: 'Confidential Real Customer',
      mobileNumber: '9888877777',
      city: 'Mumbai',
      serviceId: s1,
      description: 'Real production customer enquiry that evaluators must not see.',
    });
    expect(realLeadRes.status).toBe(201);

    // Admin creates an expiring, revocable evaluation token
    const tokenRes = await authAgent
      .post('/api/admin/evaluation-tokens')
      .set('X-CSRF-Token', csrfToken)
      .send({ label: 'Intern Eval Batch', expiresInDays: 7 });
    expect(tokenRes.status).toBe(201);
    const rawEvalToken = tokenRes.body.data.token as string;
    const tokenId = tokenRes.body.data.id as string;
    expect(rawEvalToken.length).toBeGreaterThanOrEqual(24);

    // Token must be stored only as a SHA-256 hash, never plaintext
    const storedToken = await EvaluationTokenModel.findById(tokenId).lean();
    expect(storedToken?.tokenHash).not.toBe(rawEvalToken);

    // Evaluator browser exchanges link token without password
    const evalAgent = request.agent(app);
    const exchangeRes = await evalAgent
      .post('/api/auth/evaluator-session')
      .send({ token: rawEvalToken });
    expect(exchangeRes.status).toBe(200);
    expect(exchangeRes.body.data.user.role).toBe('EVALUATOR');
    expect(exchangeRes.body.data.user.isDemo).toBe(true);
    const evalCsrf = exchangeRes.body.data.csrfToken as string;

    // Multiple evaluators can exchange the same token independently
    const evalAgent2 = request.agent(app);
    const exchangeRes2 = await evalAgent2
      .post('/api/auth/evaluator-session')
      .send({ token: rawEvalToken });
    expect(exchangeRes2.status).toBe(200);
    expect(exchangeRes2.body.data.user.id).not.toBe(exchangeRes.body.data.user.id);

    // Evaluator submits a lead via /api/leads — automatically tagged isDemo: true
    const demoLeadRes = await evalAgent.post('/api/leads').send({
      customerName: 'Demo Form Customer',
      mobileNumber: '9777766666',
      city: 'Bengaluru',
      serviceId: s1,
      description: 'Submitted by evaluator through public request-service form.',
    });
    expect(demoLeadRes.status).toBe(201);

    // Evaluator dashboard & provider leads MUST show demo lead and HIDE real customer lead
    const p1LeadsEval = await evalAgent.get(`/api/providers/${String(p1._id)}/leads`);
    expect(p1LeadsEval.status).toBe(200);
    const names = p1LeadsEval.body.data.items.map((l: any) => l.customerName);
    expect(names).toContain('Demo Form Customer');
    expect(names).not.toContain('Confidential Real Customer');

    // Evaluator summary reflects only demo enquiries
    const evalSummary = await evalAgent.get('/api/dashboard/summary');
    expect(evalSummary.status).toBe(200);
    expect(evalSummary.body.data.totalEnquiries).toBe(1);

    // Evaluator can run testing tools (concurrent leads & payment simulations)
    const testLeadsRes = await evalAgent
      .post('/api/test/generate-leads')
      .set('X-CSRF-Token', evalCsrf)
      .send({ count: 2, serviceCode: 'SERVICE_1' });
    expect(testLeadsRes.status).toBe(200);
    expect(testLeadsRes.body.data.successful).toBe(2);

    // Evaluator is BLOCKED from production subscription initiation & admin token endpoints
    const prodSub = await evalAgent
      .post('/api/subscribe')
      .set('X-CSRF-Token', evalCsrf)
      .send({ providerId: String(p1._id), amount: 2999, currency: 'INR' });
    expect(prodSub.status).toBe(403);

    const adminList = await evalAgent.get('/api/admin/evaluation-tokens');
    expect(adminList.status).toBe(403);

    // Revoking the token immediately rejects new exchanges AND existing evaluator sessions
    const revokeRes = await authAgent
      .delete(`/api/admin/evaluation-tokens/${tokenId}`)
      .set('X-CSRF-Token', csrfToken);
    expect(revokeRes.status).toBe(200);

    const meAfterRevoke = await evalAgent.get('/api/auth/me');
    expect(meAfterRevoke.status).toBe(401);

    const reExchange = await request(app)
      .post('/api/auth/evaluator-session')
      .send({ token: rawEvalToken });
    expect(reExchange.status).toBe(401);
  });

  it('26. supports env-configured EVALUATION_ACCESS_TOKEN and rejects disabled/invalid tokens', async () => {
    const envToken = 'env-eval-token-for-testing-at-least-32-chars';
    process.env.EVALUATION_ACCESS_ENABLED = 'true';
    process.env.EVALUATION_ACCESS_TOKEN = envToken;
    resetEnvCache();

    const okRes = await request(app)
      .post('/api/auth/evaluator-session')
      .send({ token: envToken });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.user.role).toBe('EVALUATOR');

    const badRes = await request(app)
      .post('/api/auth/evaluator-session')
      .send({ token: 'wrong-token-of-sufficient-length-123456' });
    expect(badRes.status).toBe(401);

    process.env.EVALUATION_ACCESS_ENABLED = 'false';
    resetEnvCache();
    const disabledRes = await request(app)
      .post('/api/auth/evaluator-session')
      .send({ token: envToken });
    expect(disabledRes.status).toBe(403);

    delete process.env.EVALUATION_ACCESS_TOKEN;
    process.env.EVALUATION_ACCESS_ENABLED = 'true';
    resetEnvCache();
  });
});
