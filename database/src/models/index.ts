import { Schema, model, models, Document, Model, Types } from 'mongoose';
import {
  ALLOCATION_STATUSES,
  AllocationStatus,
  DEFAULT_MONTHLY_QUOTA,
  NOTIFICATION_STATUSES,
  NotificationStatus,
  PAYMENT_EVENT_PROCESSING_STATUSES,
  PAYMENT_EVENT_TYPES,
  PAYMENT_STATUSES,
  PaymentEventProcessingStatus,
  PaymentEventType,
  PaymentStatus,
  PENDING_REASONS,
  PendingReason,
  SUBSCRIPTION_STATUSES,
  SubscriptionStatus,
} from '../constants';

/* 1. Service */
export interface IService {
  code: string;
  name: string;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface IServiceDocument extends IService, Document {}

const serviceSchema = new Schema<IServiceDocument>(
  {
    code: { type: String, required: true, unique: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, versionKey: false }
);

export const ServiceModel: Model<IServiceDocument> =
  models.Service || model<IServiceDocument>('Service', serviceSchema);

/* 2. Provider */
export interface ISubscriptionPeriod {
  start: Date;
  end: Date;
}

export interface IProvider {
  code: string;
  name: string;
  email: string;
  offeredServices: Types.ObjectId[];
  isActive: boolean;
  monthlyQuotaLimit: number;
  remainingQuota: number;
  subscriptionStatus: SubscriptionStatus;
  currentSubscriptionPeriod: ISubscriptionPeriod;
  createdAt: Date;
  updatedAt: Date;
}
export interface IProviderDocument extends IProvider, Document {}

const subscriptionPeriodSchema = new Schema<ISubscriptionPeriod>(
  {
    start: { type: Date, required: true },
    end: { type: Date, required: true },
  },
  { _id: false }
);

const providerSchema = new Schema<IProviderDocument>(
  {
    code: { type: String, required: true, unique: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    offeredServices: [{ type: Schema.Types.ObjectId, ref: 'Service', required: true }],
    isActive: { type: Boolean, required: true, default: true },
    monthlyQuotaLimit: {
      type: Number,
      required: true,
      default: DEFAULT_MONTHLY_QUOTA,
      min: 0,
    },
    remainingQuota: {
      type: Number,
      required: true,
      default: DEFAULT_MONTHLY_QUOTA,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Remaining quota must be an integer',
      },
    },
    subscriptionStatus: {
      type: String,
      enum: Object.values(SUBSCRIPTION_STATUSES),
      required: true,
      default: SUBSCRIPTION_STATUSES.ACTIVE,
    },
    currentSubscriptionPeriod: {
      type: subscriptionPeriodSchema,
      required: true,
    },
  },
  { timestamps: true, versionKey: false }
);

providerSchema.index({ offeredServices: 1, isActive: 1, remainingQuota: 1 });
providerSchema.index({ name: 1 });

export const ProviderModel: Model<IProviderDocument> =
  models.Provider || model<IProviderDocument>('Provider', providerSchema);

/* 3. Lead */
export interface ILead {
  referenceId: string;
  customerName: string;
  normalizedMobile: string;
  city: string;
  serviceId: Types.ObjectId;
  description: string;
  allocationStatus: AllocationStatus;
  pendingReason: PendingReason | null;
  allocatedAt: Date | null;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface ILeadDocument extends ILead, Document {}

const leadSchema = new Schema<ILeadDocument>(
  {
    referenceId: { type: String, required: true, unique: true, trim: true },
    customerName: { type: String, required: true, trim: true, maxlength: 120 },
    normalizedMobile: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    allocationStatus: {
      type: String,
      enum: Object.values(ALLOCATION_STATUSES),
      required: true,
      default: ALLOCATION_STATUSES.PENDING_ALLOCATION,
    },
    pendingReason: {
      type: String,
      enum: [...Object.values(PENDING_REASONS), null],
      default: null,
    },
    allocatedAt: { type: Date, default: null },
    isDemo: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, versionKey: false }
);

// Core uniqueness invariant: same mobile number cannot enquire for the same service twice
leadSchema.index({ normalizedMobile: 1, serviceId: 1 }, { unique: true });
leadSchema.index({ allocationStatus: 1, createdAt: 1 });
leadSchema.index({ isDemo: 1, allocationStatus: 1, createdAt: 1 });
leadSchema.index({ serviceId: 1, createdAt: -1 });
leadSchema.index({ createdAt: -1 });

export const LeadModel: Model<ILeadDocument> =
  models.Lead || model<ILeadDocument>('Lead', leadSchema);

/* 4. LeadAssignment */
export interface ILeadAssignment {
  leadId: Types.ObjectId;
  providerId: Types.ObjectId;
  serviceId: Types.ObjectId;
  assignmentType: 'MANDATORY' | 'ROTATION';
  assignedAt: Date;
  subscriptionPeriodStart: Date;
  subscriptionPeriodEnd: Date;
}
export interface ILeadAssignmentDocument extends ILeadAssignment, Document {}

const leadAssignmentSchema = new Schema<ILeadAssignmentDocument>(
  {
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true },
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    assignmentType: {
      type: String,
      enum: ['MANDATORY', 'ROTATION'],
      required: true,
    },
    assignedAt: { type: Date, required: true, default: Date.now },
    subscriptionPeriodStart: { type: Date, required: true },
    subscriptionPeriodEnd: { type: Date, required: true },
  },
  { timestamps: false, versionKey: false }
);

// Core uniqueness invariant: a provider cannot be assigned the same lead twice
leadAssignmentSchema.index({ leadId: 1, providerId: 1 }, { unique: true });
leadAssignmentSchema.index({ providerId: 1, assignedAt: -1 });
leadAssignmentSchema.index({ providerId: 1, serviceId: 1, assignedAt: -1 });
leadAssignmentSchema.index({ providerId: 1, subscriptionPeriodStart: 1, assignedAt: -1 });

export const LeadAssignmentModel: Model<ILeadAssignmentDocument> =
  models.LeadAssignment ||
  model<ILeadAssignmentDocument>('LeadAssignment', leadAssignmentSchema);

/* 5. AllocationState */
export interface IAllocationState {
  serviceId: Types.ObjectId;
  rotationCursor: number;
  version: number;
  lastAssignedProviderCodes: string[];
  updatedAt: Date;
}
export interface IAllocationStateDocument extends IAllocationState, Document {}

const allocationStateSchema = new Schema<IAllocationStateDocument>(
  {
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
      unique: true,
    },
    rotationCursor: { type: Number, required: true, default: 0, min: 0 },
    version: { type: Number, required: true, default: 0, min: 0 },
    lastAssignedProviderCodes: { type: [String], default: [] },
  },
  { timestamps: { createdAt: false, updatedAt: true }, versionKey: false }
);

export const AllocationStateModel: Model<IAllocationStateDocument> =
  models.AllocationState ||
  model<IAllocationStateDocument>('AllocationState', allocationStateSchema);

/* 6. Subscription */
export interface ISubscription {
  providerId: Types.ObjectId;
  status: SubscriptionStatus;
  periodStart: Date;
  periodEnd: Date;
  paymentReference: string;
  quotaLimit: number;
  createdAt: Date;
  updatedAt: Date;
}
export interface ISubscriptionDocument extends ISubscription, Document {}

const subscriptionSchema = new Schema<ISubscriptionDocument>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true },
    status: {
      type: String,
      enum: Object.values(SUBSCRIPTION_STATUSES),
      required: true,
    },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    paymentReference: { type: String, required: true, trim: true },
    quotaLimit: { type: Number, required: true, default: DEFAULT_MONTHLY_QUOTA, min: 0 },
  },
  { timestamps: true, versionKey: false }
);

subscriptionSchema.index({ providerId: 1, createdAt: -1 });
subscriptionSchema.index({ paymentReference: 1 }, { unique: true });

export const SubscriptionModel: Model<ISubscriptionDocument> =
  models.Subscription ||
  model<ISubscriptionDocument>('Subscription', subscriptionSchema);

/* 7. Payment */
export interface IPayment {
  providerId: Types.ObjectId;
  subscriptionId: Types.ObjectId | null;
  paymentReference: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  failureReason: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface IPaymentDocument extends IPayment, Document {}

const paymentSchema = new Schema<IPaymentDocument>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true },
    subscriptionId: { type: Schema.Types.ObjectId, ref: 'Subscription', default: null },
    paymentReference: { type: String, required: true, unique: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: 'INR', uppercase: true },
    status: {
      type: String,
      enum: Object.values(PAYMENT_STATUSES),
      required: true,
      default: PAYMENT_STATUSES.PENDING,
    },
    failureReason: { type: String, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

paymentSchema.index({ providerId: 1, status: 1, createdAt: -1 });

export const PaymentModel: Model<IPaymentDocument> =
  models.Payment || model<IPaymentDocument>('Payment', paymentSchema);

/* 8. PaymentEvent */
export interface IPaymentEvent {
  eventId: string;
  paymentReference: string;
  providerId: Types.ObjectId | null;
  eventType: PaymentEventType;
  processingStatus: PaymentEventProcessingStatus;
  processingNotes: string | null;
  processedAt: Date;
  createdAt: Date;
}
export interface IPaymentEventDocument extends IPaymentEvent, Document {}

const paymentEventSchema = new Schema<IPaymentEventDocument>(
  {
    eventId: { type: String, required: true, unique: true, trim: true },
    paymentReference: { type: String, required: true, trim: true },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', default: null },
    eventType: {
      type: String,
      enum: Object.values(PAYMENT_EVENT_TYPES),
      required: true,
    },
    processingStatus: {
      type: String,
      enum: Object.values(PAYMENT_EVENT_PROCESSING_STATUSES),
      required: true,
    },
    processingNotes: { type: String, default: null },
    processedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

paymentEventSchema.index({ paymentReference: 1, createdAt: -1 });

export const PaymentEventModel: Model<IPaymentEventDocument> =
  models.PaymentEvent ||
  model<IPaymentEventDocument>('PaymentEvent', paymentEventSchema);

/* 9. Notification (Transactional Outbox) */
export interface INotification {
  leadAssignmentId: Types.ObjectId;
  leadId: Types.ObjectId;
  providerId: Types.ObjectId;
  recipientEmail: string;
  subject: string;
  status: NotificationStatus;
  attemptCount: number;
  maxAttempts: number;
  lastError: string | null;
  nextRetryAt: Date;
  lockedAt: Date | null;
  lockedBy: string | null;
  sentAt: Date | null;
  simulateFailure: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface INotificationDocument extends INotification, Document {}

const notificationSchema = new Schema<INotificationDocument>(
  {
    leadAssignmentId: {
      type: Schema.Types.ObjectId,
      ref: 'LeadAssignment',
      required: true,
      unique: true,
    },
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true },
    recipientEmail: { type: String, required: true, trim: true, lowercase: true },
    subject: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: Object.values(NOTIFICATION_STATUSES),
      required: true,
      default: NOTIFICATION_STATUSES.PENDING,
    },
    attemptCount: { type: Number, required: true, default: 0, min: 0 },
    maxAttempts: { type: Number, required: true, default: 5, min: 1 },
    lastError: { type: String, default: null },
    nextRetryAt: { type: Date, required: true, default: Date.now },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: String, default: null },
    sentAt: { type: Date, default: null },
    simulateFailure: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, versionKey: false }
);

notificationSchema.index({ status: 1, nextRetryAt: 1 });
notificationSchema.index({ status: 1, lockedAt: 1 });
notificationSchema.index({ providerId: 1, createdAt: -1 });

export const NotificationModel: Model<INotificationDocument> =
  models.Notification ||
  model<INotificationDocument>('Notification', notificationSchema);

/* 10. AdminUser */
export interface IAdminUser {
  email: string;
  name: string;
  passwordHash: string;
  role: 'ADMIN' | 'EVALUATOR';
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface IAdminUserDocument extends IAdminUser, Document {}

const adminUserSchema = new Schema<IAdminUserDocument>(
  {
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['ADMIN', 'EVALUATOR'], required: true, default: 'EVALUATOR' },
    isActive: { type: Boolean, required: true, default: true },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

export const AdminUserModel: Model<IAdminUserDocument> =
  models.AdminUser || model<IAdminUserDocument>('AdminUser', adminUserSchema);

/* 11. Migration */
export interface IMigration {
  version: string;
  name: string;
  appliedAt: Date;
}
export interface IMigrationDocument extends IMigration, Document {}

const migrationSchema = new Schema<IMigrationDocument>(
  {
    version: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    appliedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: false, versionKey: false }
);

export const MigrationModel: Model<IMigrationDocument> =
  models.Migration || model<IMigrationDocument>('Migration', migrationSchema);

/* 12. EvaluationToken (hashed, expiring, revocable shareable demo access tokens) */
export interface IEvaluationToken {
  tokenHash: string;
  label: string;
  expiresAt: Date;
  revokedAt: Date | null;
  usageCount: number;
  lastUsedAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface IEvaluationTokenDocument extends IEvaluationToken, Document {}

const evaluationTokenSchema = new Schema<IEvaluationTokenDocument>(
  {
    tokenHash: { type: String, required: true, unique: true, trim: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    usageCount: { type: Number, required: true, default: 0, min: 0 },
    lastUsedAt: { type: Date, default: null },
    createdBy: { type: String, default: null },
  },
  { timestamps: true, versionKey: false }
);

evaluationTokenSchema.index({ revokedAt: 1, expiresAt: 1 });

export const EvaluationTokenModel: Model<IEvaluationTokenDocument> =
  models.EvaluationToken ||
  model<IEvaluationTokenDocument>('EvaluationToken', evaluationTokenSchema);
