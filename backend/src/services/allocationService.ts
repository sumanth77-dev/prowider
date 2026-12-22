import {
  ALLOCATION_RULES,
  ALLOCATION_STATUSES,
  AllocationStateModel,
  AllocationStatus,
  ClientSession,
  IProviderDocument,
  LeadAssignmentModel,
  LeadModel,
  MAX_NOTIFICATION_RETRIES,
  NOTIFICATION_STATUSES,
  NotificationModel,
  PENDING_REASONS,
  PendingReason,
  ProviderModel,
  ServiceCode,
  ServiceModel,
  TransientConflictError,
  Types,
  withTransaction,
} from '@prowider/database';
import { AppError } from '../utils/errors';
import { logger } from '../config/logger';

export interface AllocationOutcome {
  leadId: string;
  referenceId: string;
  allocationStatus: AllocationStatus;
  pendingReason: PendingReason | null;
  assignedProviders: Array<{
    id: string;
    code: string;
    name: string;
    assignmentType: 'MANDATORY' | 'ROTATION';
  }>;
  alreadyAllocated?: boolean;
  rotationCursor?: number;
}

export interface AllocationOptions {
  simulateNotificationFailure?: boolean;
}

function selectOptionalProvidersRoundRobin(
  poolCodes: readonly string[],
  providerByCode: Map<string, IProviderDocument>,
  serviceIdStr: string,
  mandatorySet: Set<string>,
  neededCount: number,
  currentCursor: number
): { selected: IProviderDocument[]; nextCursor: number } {
  const poolSize = poolCodes.length;
  if (poolSize === 0 || neededCount <= 0) {
    return { selected: [], nextCursor: currentCursor };
  }

  const start = ((currentCursor % poolSize) + poolSize) % poolSize;
  const selected: IProviderDocument[] = [];
  let lastPickedIndex = -1;

  for (let offset = 0; offset < poolSize && selected.length < neededCount; offset++) {
    const idx = (start + offset) % poolSize;
    const code = poolCodes[idx];
    if (mandatorySet.has(code)) {
      continue;
    }

    const provider = providerByCode.get(code);
    if (!provider) {
      continue;
    }

    const offersService = provider.offeredServices.some(
      (sid) => String(sid) === serviceIdStr
    );
    if (!offersService || !provider.isActive || provider.remainingQuota < 1) {
      continue;
    }

    selected.push(provider);
    lastPickedIndex = idx;
  }

  const nextCursor =
    selected.length === neededCount && lastPickedIndex >= 0
      ? (lastPickedIndex + 1) % poolSize
      : currentCursor;

  return { selected, nextCursor };
}

async function markLeadPending(
  leadId: Types.ObjectId,
  reason: PendingReason,
  session: ClientSession
): Promise<void> {
  await LeadModel.updateOne(
    { _id: leadId, allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION },
    {
      $set: {
        allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
        pendingReason: reason,
      },
    },
    { session }
  );
}

/**
 * Atomically allocates a pending lead to exactly three distinct eligible providers
 * using MongoDB multi-document transactions and persistent Round Robin cursors.
 *
 * Guarantees:
 * - No partial allocations (all-or-nothing transaction)
 * - No negative remaining quotas (conditional `$gte: 1` updates inside transaction)
 * - No duplicate provider assignments (unique `(leadId, providerId)` index + guard)
 * - Lost-update protection on Rotation cursor (transactional version bump forces
 *   WiredTiger WriteConflict detection and automatic retry)
 * - Safe concurrent retries of the same pending lead
 */
export async function allocateLeadTransactionally(
  leadIdInput: string | Types.ObjectId,
  options: AllocationOptions = {}
): Promise<AllocationOutcome> {
  const leadObjectId =
    typeof leadIdInput === 'string' ? new Types.ObjectId(leadIdInput) : leadIdInput;

  const outcome = await withTransaction<AllocationOutcome>(
    async (session) => {
      const lead = await LeadModel.findById(leadObjectId).session(session);
      if (!lead) {
        throw new AppError(404, 'LEAD_NOT_FOUND', 'Lead not found');
      }

      if (lead.allocationStatus === ALLOCATION_STATUSES.ALLOCATED) {
        const existingAssignments = await LeadAssignmentModel.find({
          leadId: lead._id,
        })
          .populate<{ providerId: { _id: Types.ObjectId; code: string; name: string } }>(
            'providerId',
            'code name'
          )
          .session(session)
          .lean();

        return {
          leadId: String(lead._id),
          referenceId: lead.referenceId,
          allocationStatus: ALLOCATION_STATUSES.ALLOCATED,
          pendingReason: null,
          alreadyAllocated: true,
          assignedProviders: existingAssignments.map((a) => ({
            id: String(a.providerId._id),
            code: a.providerId.code,
            name: a.providerId.name,
            assignmentType: a.assignmentType,
          })),
        };
      }

      const service = await ServiceModel.findById(lead.serviceId).session(session);
      if (!service || !service.isActive) {
        await markLeadPending(
          lead._id as Types.ObjectId,
          PENDING_REASONS.INSUFFICIENT_ELIGIBLE_PROVIDERS,
          session
        );
        return {
          leadId: String(lead._id),
          referenceId: lead.referenceId,
          allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
          pendingReason: PENDING_REASONS.INSUFFICIENT_ELIGIBLE_PROVIDERS,
          assignedProviders: [],
        };
      }

      const rule = ALLOCATION_RULES[service.code as ServiceCode];
      if (!rule) {
        throw new AppError(
          500,
          'ALLOCATION_RULE_MISSING',
          `No allocation rule configured for service ${service.code}`
        );
      }

      // Ensure AllocationState exists and touch version inside the transaction
      // so concurrent allocations for the same service serialize cleanly via WriteConflict.
      const state = await AllocationStateModel.findOneAndUpdate(
        { serviceId: service._id },
        {
          $inc: { version: 1 },
          $setOnInsert: {
            serviceId: service._id,
            rotationCursor: 0,
            lastAssignedProviderCodes: [],
          },
        },
        { session, upsert: true, new: true }
      );

      if (!state) {
        throw new TransientConflictError('Failed to lock allocation state');
      }

      const relevantCodes = [
        ...rule.mandatoryProviderCodes,
        ...rule.optionalProviderCodes,
      ];
      const providers = await ProviderModel.find({
        code: { $in: relevantCodes },
      }).session(session);

      const providerByCode = new Map<string, IProviderDocument>();
      for (const provider of providers) {
        providerByCode.set(provider.code, provider);
      }

      const serviceIdStr = String(service._id);
      const mandatoryProviders: IProviderDocument[] = [];
      const mandatorySet = new Set<string>(rule.mandatoryProviderCodes);

      // Validate all mandatory providers first
      for (const mandatoryCode of rule.mandatoryProviderCodes) {
        const provider = providerByCode.get(mandatoryCode);
        const offersService = provider?.offeredServices.some(
          (sid) => String(sid) === serviceIdStr
        );

        if (!provider || !provider.isActive || !offersService) {
          await markLeadPending(
            lead._id as Types.ObjectId,
            PENDING_REASONS.MANDATORY_PROVIDER_INACTIVE,
            session
          );
          return {
            leadId: String(lead._id),
            referenceId: lead.referenceId,
            allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
            pendingReason: PENDING_REASONS.MANDATORY_PROVIDER_INACTIVE,
            assignedProviders: [],
          };
        }

        if (provider.remainingQuota < 1) {
          await markLeadPending(
            lead._id as Types.ObjectId,
            PENDING_REASONS.MANDATORY_PROVIDER_QUOTA_EXHAUSTED,
            session
          );
          return {
            leadId: String(lead._id),
            referenceId: lead.referenceId,
            allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
            pendingReason: PENDING_REASONS.MANDATORY_PROVIDER_QUOTA_EXHAUSTED,
            assignedProviders: [],
          };
        }

        mandatoryProviders.push(provider);
      }

      // Select optional providers via persistent Round Robin cursor
      const neededOptional = rule.requiredTotalProviders - mandatoryProviders.length;
      const { selected: optionalProviders, nextCursor } =
        selectOptionalProvidersRoundRobin(
          rule.optionalProviderCodes,
          providerByCode,
          serviceIdStr,
          mandatorySet,
          neededOptional,
          state.rotationCursor
        );

      const allSelected = [...mandatoryProviders, ...optionalProviders];
      const uniqueSelectedIds = new Set(allSelected.map((p) => String(p._id)));

      if (
        allSelected.length !== rule.requiredTotalProviders ||
        uniqueSelectedIds.size !== rule.requiredTotalProviders
      ) {
        await markLeadPending(
          lead._id as Types.ObjectId,
          PENDING_REASONS.INSUFFICIENT_ELIGIBLE_PROVIDERS,
          session
        );
        return {
          leadId: String(lead._id),
          referenceId: lead.referenceId,
          allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
          pendingReason: PENDING_REASONS.INSUFFICIENT_ELIGIBLE_PROVIDERS,
          assignedProviders: [],
        };
      }

      // Guard lead state transition so concurrent retries cannot double-allocate
      const now = new Date();
      const updatedLead = await LeadModel.findOneAndUpdate(
        {
          _id: lead._id,
          allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
        },
        {
          $set: {
            allocationStatus: ALLOCATION_STATUSES.ALLOCATED,
            pendingReason: null,
            allocatedAt: now,
          },
        },
        { session, new: true }
      );

      if (!updatedLead) {
        throw new TransientConflictError('Lead state changed concurrently');
      }

      // Atomically decrement quotas with conditional eligibility checks
      const decrementedProviders: Array<{
        doc: IProviderDocument;
        assignmentType: 'MANDATORY' | 'ROTATION';
      }> = [];

      for (const provider of allSelected) {
        const assignmentType: 'MANDATORY' | 'ROTATION' = mandatorySet.has(provider.code)
          ? 'MANDATORY'
          : 'ROTATION';

        const updatedProvider = await ProviderModel.findOneAndUpdate(
          {
            _id: provider._id,
            isActive: true,
            offeredServices: service._id,
            remainingQuota: { $gte: 1 },
          },
          { $inc: { remainingQuota: -1 } },
          { session, new: true }
        );

        if (!updatedProvider) {
          throw new TransientConflictError(
            `Provider ${provider.code} quota or status changed during allocation`
          );
        }

        decrementedProviders.push({ doc: updatedProvider, assignmentType });
      }

      // Create 3 unique lead assignments
      const assignmentDocs = decrementedProviders.map(({ doc, assignmentType }) => ({
        leadId: lead._id,
        providerId: doc._id,
        serviceId: service._id,
        assignmentType,
        assignedAt: now,
        subscriptionPeriodStart: doc.currentSubscriptionPeriod.start,
        subscriptionPeriodEnd: doc.currentSubscriptionPeriod.end,
      }));

      const insertedAssignments = await LeadAssignmentModel.insertMany(assignmentDocs, {
        session,
        ordered: true,
      });

      // Create 3 durable notification outbox records inside the same transaction
      const notificationDocs = insertedAssignments.map((assignment, index) => {
        const provider = decrementedProviders[index].doc;
        return {
          leadAssignmentId: assignment._id,
          leadId: lead._id,
          providerId: provider._id,
          recipientEmail: provider.email,
          subject: `New ${service.name} Lead: ${lead.referenceId}`,
          status: NOTIFICATION_STATUSES.PENDING,
          attemptCount: 0,
          maxAttempts: MAX_NOTIFICATION_RETRIES,
          lastError: null,
          nextRetryAt: now,
          lockedAt: null,
          lockedBy: null,
          sentAt: null,
          simulateFailure: Boolean(options.simulateNotificationFailure),
        };
      });

      await NotificationModel.insertMany(notificationDocs, {
        session,
        ordered: true,
      });

      // Persist updated Round Robin cursor
      await AllocationStateModel.updateOne(
        { _id: state._id },
        {
          $set: {
            rotationCursor: nextCursor,
            lastAssignedProviderCodes: decrementedProviders.map((p) => p.doc.code),
          },
        },
        { session }
      );

      return {
        leadId: String(lead._id),
        referenceId: lead.referenceId,
        allocationStatus: ALLOCATION_STATUSES.ALLOCATED,
        pendingReason: null,
        rotationCursor: nextCursor,
        assignedProviders: decrementedProviders.map(({ doc, assignmentType }) => ({
          id: String(doc._id),
          code: doc.code,
          name: doc.name,
          assignmentType,
        })),
      };
    },
    { maxRetries: 20, baseDelayMs: 15, maxDelayMs: 250 }
  );

  logger.info('lead_allocation_completed', {
    referenceId: outcome.referenceId,
    status: outcome.allocationStatus,
    pendingReason: outcome.pendingReason,
    providerCodes: outcome.assignedProviders.map((p) => p.code),
    alreadyAllocated: Boolean(outcome.alreadyAllocated),
  });

  return outcome;
}
