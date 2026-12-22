import bcrypt from 'bcryptjs';
import {
  DEFAULT_MONTHLY_QUOTA,
  PROVIDER_CODES,
  SERVICE_CODES,
  SUBSCRIPTION_STATUSES,
} from '../constants';
import {
  AdminUserModel,
  AllocationStateModel,
  ProviderModel,
  ServiceModel,
  SubscriptionModel,
} from '../models';

export interface SeedResult {
  servicesCreated: number;
  providersCreated: number;
  allocationStatesCreated: number;
  subscriptionsCreated: number;
  adminSeeded: boolean;
}

function addMonthsUtc(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const targetDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDayOfMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(targetDay, lastDayOfMonth));
  return result;
}

const SERVICE_SEEDS = [
  {
    code: SERVICE_CODES.SERVICE_1,
    name: 'Service 1',
    description: 'Core home relocation and packing enquiry routing (P1 mandatory + P2/P3/P4 rotation).',
  },
  {
    code: SERVICE_CODES.SERVICE_2,
    name: 'Service 2',
    description: 'Commercial and office shifting enquiry routing (P5 mandatory + P6/P7/P8 rotation).',
  },
  {
    code: SERVICE_CODES.SERVICE_3,
    name: 'Service 3',
    description: 'Intercity and specialized logistics routing (P1 & P4 mandatory + P2/P3/P5/P6/P7/P8 rotation).',
  },
] as const;

const PROVIDER_SEEDS = [
  { code: PROVIDER_CODES.P1, name: 'Provider 1', email: 'provider1@prowider.example', services: [SERVICE_CODES.SERVICE_1, SERVICE_CODES.SERVICE_3] },
  { code: PROVIDER_CODES.P2, name: 'Provider 2', email: 'provider2@prowider.example', services: [SERVICE_CODES.SERVICE_1, SERVICE_CODES.SERVICE_3] },
  { code: PROVIDER_CODES.P3, name: 'Provider 3', email: 'provider3@prowider.example', services: [SERVICE_CODES.SERVICE_1, SERVICE_CODES.SERVICE_3] },
  { code: PROVIDER_CODES.P4, name: 'Provider 4', email: 'provider4@prowider.example', services: [SERVICE_CODES.SERVICE_1, SERVICE_CODES.SERVICE_3] },
  { code: PROVIDER_CODES.P5, name: 'Provider 5', email: 'provider5@prowider.example', services: [SERVICE_CODES.SERVICE_2, SERVICE_CODES.SERVICE_3] },
  { code: PROVIDER_CODES.P6, name: 'Provider 6', email: 'provider6@prowider.example', services: [SERVICE_CODES.SERVICE_2, SERVICE_CODES.SERVICE_3] },
  { code: PROVIDER_CODES.P7, name: 'Provider 7', email: 'provider7@prowider.example', services: [SERVICE_CODES.SERVICE_2, SERVICE_CODES.SERVICE_3] },
  { code: PROVIDER_CODES.P8, name: 'Provider 8', email: 'provider8@prowider.example', services: [SERVICE_CODES.SERVICE_2, SERVICE_CODES.SERVICE_3] },
] as const;

export interface SeedOptions {
  adminEmail?: string;
  adminPassword?: string;
  adminName?: string;
}

/**
 * Idempotent seed function: never overwrites existing provider status, quotas,
 * rotation cursors, or historical subscription/payment records.
 */
export async function seedDatabase(options: SeedOptions = {}): Promise<SeedResult> {
  const result: SeedResult = {
    servicesCreated: 0,
    providersCreated: 0,
    allocationStatesCreated: 0,
    subscriptionsCreated: 0,
    adminSeeded: false,
  };

  const serviceIdByCode = new Map<string, typeof ServiceModel.prototype._id>();

  for (const seed of SERVICE_SEEDS) {
    const existing = await ServiceModel.findOne({ code: seed.code });
    if (!existing) {
      const created = await ServiceModel.create({
        code: seed.code,
        name: seed.name,
        description: seed.description,
        isActive: true,
      });
      serviceIdByCode.set(seed.code, created._id);
      result.servicesCreated++;
    } else {
      serviceIdByCode.set(seed.code, existing._id);
    }

    const serviceId = serviceIdByCode.get(seed.code)!;
    const stateRes = await AllocationStateModel.updateOne(
      { serviceId },
      {
        $setOnInsert: {
          serviceId,
          rotationCursor: 0,
          version: 0,
          lastAssignedProviderCodes: [],
        },
      },
      { upsert: true }
    );
    if (stateRes.upsertedCount > 0) {
      result.allocationStatesCreated++;
    }
  }

  const now = new Date();
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
  const periodEnd = addMonthsUtc(periodStart, 1);

  for (const seed of PROVIDER_SEEDS) {
    const existing = await ProviderModel.findOne({ code: seed.code });
    if (existing) {
      continue;
    }

    const offeredServices = seed.services.map((code) => serviceIdByCode.get(code)!);
    const provider = await ProviderModel.create({
      code: seed.code,
      name: seed.name,
      email: seed.email,
      offeredServices,
      isActive: true,
      monthlyQuotaLimit: DEFAULT_MONTHLY_QUOTA,
      remainingQuota: DEFAULT_MONTHLY_QUOTA,
      subscriptionStatus: SUBSCRIPTION_STATUSES.ACTIVE,
      currentSubscriptionPeriod: {
        start: periodStart,
        end: periodEnd,
      },
    });
    result.providersCreated++;

    const seedRef = `SEED-SUB-${seed.code}-INITIAL`;
    const subRes = await SubscriptionModel.updateOne(
      { paymentReference: seedRef },
      {
        $setOnInsert: {
          providerId: provider._id,
          status: SUBSCRIPTION_STATUSES.ACTIVE,
          periodStart,
          periodEnd,
          paymentReference: seedRef,
          quotaLimit: DEFAULT_MONTHLY_QUOTA,
        },
      },
      { upsert: true }
    );
    if (subRes.upsertedCount > 0) {
      result.subscriptionsCreated++;
    }
  }

  if (options.adminEmail && options.adminPassword) {
    const normalizedEmail = options.adminEmail.trim().toLowerCase();
    const existingAdmin = await AdminUserModel.findOne({ email: normalizedEmail });
    if (!existingAdmin) {
      const passwordHash = await bcrypt.hash(options.adminPassword, 12);
      await AdminUserModel.create({
        email: normalizedEmail,
        name: options.adminName?.trim() || 'Evaluator Admin',
        passwordHash,
        role: 'ADMIN',
        isActive: true,
      });
      result.adminSeeded = true;
    }
  }

  return result;
}
