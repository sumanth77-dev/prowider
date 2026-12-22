import {
  ALLOCATION_STATUSES,
  LeadModel,
  ServiceModel,
} from '@prowider/database';
import { AppError, isDuplicateKeyError } from '../utils/errors';
import { generateReferenceId, normalizeMobileNumber } from '../utils/format';
import { allocateLeadTransactionally, AllocationOutcome } from './allocationService';

export interface CreateLeadInput {
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceId: string;
  description: string;
  simulateNotificationFailure?: boolean;
  isDemo?: boolean;
}

export interface CreateLeadResult {
  id: string;
  referenceId: string;
  serviceId: string;
  serviceName: string;
  allocationStatus: AllocationOutcome['allocationStatus'];
  pendingReason: AllocationOutcome['pendingReason'];
  assignedProviderCount: number;
  assignedProviders: AllocationOutcome['assignedProviders'];
  createdAt: Date;
}

export async function listActiveServices() {
  return ServiceModel.find({ isActive: true })
    .select('_id code name description isActive')
    .sort({ code: 1 })
    .lean();
}

export async function createAndAllocateLead(
  input: CreateLeadInput
): Promise<CreateLeadResult> {
  let normalizedMobile: string;
  try {
    normalizedMobile = normalizeMobileNumber(input.mobileNumber);
  } catch (err) {
    throw new AppError(
      400,
      'INVALID_MOBILE_NUMBER',
      err instanceof Error ? err.message : 'Invalid mobile number'
    );
  }

  const service = await ServiceModel.findOne({ _id: input.serviceId, isActive: true })
    .select('_id code name')
    .lean();

  if (!service) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Selected service does not exist or is inactive');
  }

  // Fast pre-check for better error messaging; uniqueness is strictly enforced by MongoDB index
  const existingDuplicate = await LeadModel.findOne({
    normalizedMobile,
    serviceId: service._id,
  })
    .select('_id referenceId')
    .lean();

  if (existingDuplicate) {
    throw new AppError(
      409,
      'DUPLICATE_ENQUIRY',
      `An enquiry for ${service.name} has already been submitted with this mobile number.`,
      { existingReferenceId: existingDuplicate.referenceId }
    );
  }

  const referenceId = generateReferenceId('PW');
  let createdLead;

  try {
    createdLead = await LeadModel.create({
      referenceId,
      customerName: input.customerName.trim(),
      normalizedMobile,
      city: input.city.trim(),
      serviceId: service._id,
      description: input.description.trim(),
      allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
      pendingReason: null,
      allocatedAt: null,
      isDemo: Boolean(input.isDemo),
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(
        409,
        'DUPLICATE_ENQUIRY',
        `An enquiry for ${service.name} has already been submitted with this mobile number.`
      );
    }
    throw error;
  }

  // Allocation runs in its own atomic transaction so transient conflicts never
  // roll back the saved customer enquiry and pending leads are always preserved.
  const outcome = await allocateLeadTransactionally(String(createdLead._id), {
    simulateNotificationFailure: input.simulateNotificationFailure,
  });

  return {
    id: String(createdLead._id),
    referenceId: createdLead.referenceId,
    serviceId: String(service._id),
    serviceName: service.name,
    allocationStatus: outcome.allocationStatus,
    pendingReason: outcome.pendingReason,
    assignedProviderCount: outcome.assignedProviders.length,
    assignedProviders: outcome.assignedProviders,
    createdAt: createdLead.createdAt,
  };
}
