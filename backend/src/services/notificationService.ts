import crypto from 'crypto';
import {
  INotificationDocument,
  LeadModel,
  NOTIFICATION_STATUSES,
  NotificationModel,
  Types,
} from '@prowider/database';
import { getEnv } from '../config/env';
import { logger } from '../config/logger';
import { AppError } from '../utils/errors';

export interface NotificationDeliveryAdapter {
  sendEmail(params: {
    to: string;
    subject: string;
    body: string;
    simulateFailure: boolean;
  }): Promise<void>;
}

const simulatedEmailAdapter: NotificationDeliveryAdapter = {
  async sendEmail(params) {
    if (params.simulateFailure) {
      throw new Error('Simulated email gateway timeout (503 Service Unavailable)');
    }
    // Simulated delivery succeeds deterministically without external network dependency
    logger.debug('simulated_email_sent', {
      subject: params.subject,
    });
  },
};

const httpEmailAdapter: NotificationDeliveryAdapter = {
  async sendEmail(params) {
    if (params.simulateFailure) {
      throw new Error('Simulated email gateway timeout (503 Service Unavailable)');
    }

    const env = getEnv();
    if (!env.EMAIL_API_URL || !env.EMAIL_API_KEY || !env.EMAIL_FROM) {
      throw new Error('Real email adapter is missing EMAIL_API_URL, EMAIL_API_KEY, or EMAIL_FROM');
    }

    const response = await fetch(env.EMAIL_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.EMAIL_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: params.to,
        subject: params.subject,
        text: params.body,
      }),
    });

    if (!response.ok) {
      throw new Error(`Email API responded with HTTP ${response.status}`);
    }
  },
};

function getDeliveryAdapter(): NotificationDeliveryAdapter {
  const env = getEnv();
  return env.NOTIFICATION_PROVIDER === 'http_email'
    ? httpEmailAdapter
    : simulatedEmailAdapter;
}

function computeBackoffMs(attemptCount: number): number {
  const baseMs = 15_000; // 15s, 30s, 60s, 120s, 240s
  return Math.min(30 * 60 * 1000, baseMs * 2 ** Math.max(0, attemptCount - 1));
}

const WORKER_INSTANCE_ID = `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;

/**
 * Recovers notifications stuck in PROCESSING whose worker lease expired
 * (e.g., process crashed mid-delivery).
 */
export async function recoverAbandonedNotifications(leaseMs?: number): Promise<number> {
  const env = getEnv();
  const cutoff = new Date(Date.now() - (leaseMs ?? env.NOTIFICATION_LEASE_MS));

  const res = await NotificationModel.updateMany(
    {
      status: NOTIFICATION_STATUSES.PROCESSING,
      lockedAt: { $lte: cutoff },
    },
    {
      $set: {
        status: NOTIFICATION_STATUSES.FAILED,
        lockedAt: null,
        lockedBy: null,
        lastError: 'Recovered from abandoned processing lease',
        nextRetryAt: new Date(),
      },
    }
  );

  return res.modifiedCount;
}

/**
 * Atomically claims a single due notification so multiple backend instances
 * can never deliver the same job concurrently.
 */
export async function claimNextNotification(): Promise<INotificationDocument | null> {
  const now = new Date();
  return NotificationModel.findOneAndUpdate(
    {
      $and: [
        {
          $or: [
            { status: NOTIFICATION_STATUSES.PENDING, nextRetryAt: { $lte: now } },
            {
              status: NOTIFICATION_STATUSES.FAILED,
              nextRetryAt: { $lte: now },
              $expr: { $lt: ['$attemptCount', '$maxAttempts'] },
            },
          ],
        },
      ],
    },
    {
      $set: {
        status: NOTIFICATION_STATUSES.PROCESSING,
        lockedAt: now,
        lockedBy: WORKER_INSTANCE_ID,
      },
      $inc: { attemptCount: 1 },
    },
    { new: true, sort: { nextRetryAt: 1 } }
  );
}

export async function deliverClaimedNotification(
  notification: INotificationDocument
): Promise<{ status: string; error?: string }> {
  const adapter = getDeliveryAdapter();
  try {
    await adapter.sendEmail({
      to: notification.recipientEmail,
      subject: notification.subject,
      body: `You have received a new assigned lead. Subject: ${notification.subject}`,
      simulateFailure: notification.simulateFailure,
    });

    await NotificationModel.updateOne(
      { _id: notification._id },
      {
        $set: {
          status: NOTIFICATION_STATUSES.SENT,
          sentAt: new Date(),
          lastError: null,
          lockedAt: null,
          lockedBy: null,
        },
      }
    );

    return { status: NOTIFICATION_STATUSES.SENT };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Notification delivery failed';
    const nextRetryAt = new Date(Date.now() + computeBackoffMs(notification.attemptCount));

    await NotificationModel.updateOne(
      { _id: notification._id },
      {
        $set: {
          status: NOTIFICATION_STATUSES.FAILED,
          lastError: message.slice(0, 500),
          nextRetryAt,
          lockedAt: null,
          lockedBy: null,
        },
      }
    );

    logger.warn('notification_delivery_failed', {
      notificationId: String(notification._id),
      attemptCount: notification.attemptCount,
      maxAttempts: notification.maxAttempts,
      error: message,
    });

    return { status: NOTIFICATION_STATUSES.FAILED, error: message };
  }
}

export async function processDueNotifications(batchSize = 10): Promise<{
  recovered: number;
  processed: number;
  sent: number;
  failed: number;
}> {
  const recovered = await recoverAbandonedNotifications();
  let processed = 0;
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < batchSize; i++) {
    const claimed = await claimNextNotification();
    if (!claimed) {
      break;
    }
    processed++;
    const result = await deliverClaimedNotification(claimed);
    if (result.status === NOTIFICATION_STATUSES.SENT) {
      sent++;
    } else {
      failed++;
    }
  }

  return { recovered, processed, sent, failed };
}

export async function retryNotificationById(
  notificationId: string,
  options: { clearFailureSimulation?: boolean } = {}
) {
  const now = new Date();
  const updateSet: Record<string, unknown> = {
    status: NOTIFICATION_STATUSES.PROCESSING,
    lockedAt: now,
    lockedBy: WORKER_INSTANCE_ID,
  };

  if (options.clearFailureSimulation) {
    updateSet.simulateFailure = false;
  }

  const claimed = await NotificationModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(notificationId),
      status: { $in: [NOTIFICATION_STATUSES.FAILED, NOTIFICATION_STATUSES.PENDING] },
    },
    {
      $set: updateSet,
      $inc: { attemptCount: 1 },
    },
    { new: true }
  );

  if (!claimed) {
    const existing = await NotificationModel.findById(notificationId).lean();
    if (!existing) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
    if (existing.status === NOTIFICATION_STATUSES.SENT) {
      return {
        id: String(existing._id),
        status: existing.status,
        attemptCount: existing.attemptCount,
        lastError: existing.lastError,
        alreadySent: true,
      };
    }
    throw new AppError(
      409,
      'NOTIFICATION_LOCKED',
      'Notification is currently being processed by another worker'
    );
  }

  const outcome = await deliverClaimedNotification(claimed);
  const refreshed = await NotificationModel.findById(claimed._id)
    .select('_id status attemptCount maxAttempts lastError nextRetryAt sentAt simulateFailure')
    .lean();

  return {
    id: String(claimed._id),
    status: outcome.status,
    attemptCount: refreshed?.attemptCount ?? claimed.attemptCount,
    maxAttempts: refreshed?.maxAttempts ?? claimed.maxAttempts,
    lastError: refreshed?.lastError ?? null,
    nextRetryAt: refreshed?.nextRetryAt ?? null,
    sentAt: refreshed?.sentAt ?? null,
    simulateFailure: refreshed?.simulateFailure ?? false,
    alreadySent: false,
  };
}

export async function listFailedNotifications(options: {
  page: number;
  limit: number;
  demoOnly?: boolean;
}) {
  const page = Math.max(1, options.page);
  const limit = Math.min(50, Math.max(1, options.limit));
  const skip = (page - 1) * limit;

  let filter: Record<string, unknown> = { status: NOTIFICATION_STATUSES.FAILED };
  if (options.demoOnly) {
    const demoLeadIds = await LeadModel.find({ isDemo: true }).distinct('_id');
    filter = {
      status: NOTIFICATION_STATUSES.FAILED,
      leadId: { $in: demoLeadIds },
    };
  }

  const [items, total] = await Promise.all([
    NotificationModel.find(filter)
      .populate<{ providerId: { _id: Types.ObjectId; code: string; name: string } }>(
        'providerId',
        '_id code name'
      )
      .populate<{ leadId: { _id: Types.ObjectId; referenceId: string } }>(
        'leadId',
        '_id referenceId'
      )
      .select(
        '_id leadAssignmentId leadId providerId recipientEmail subject status attemptCount maxAttempts lastError nextRetryAt simulateFailure createdAt updatedAt'
      )
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    NotificationModel.countDocuments(filter),
  ]);

  return {
    items: items.map((n) => ({
      id: String(n._id),
      leadAssignmentId: String(n.leadAssignmentId),
      leadId: String(n.leadId._id),
      leadReferenceId: n.leadId.referenceId,
      providerId: String(n.providerId._id),
      providerCode: n.providerId.code,
      providerName: n.providerId.name,
      recipientEmail: n.recipientEmail,
      subject: n.subject,
      status: n.status,
      attemptCount: n.attemptCount,
      maxAttempts: n.maxAttempts,
      lastError: n.lastError,
      nextRetryAt: n.nextRetryAt,
      simulateFailure: n.simulateFailure,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}
